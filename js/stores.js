/**
 * Where data lives. Two stores with the same methods, so the app doesn't care which:
 *   LocalStore   this browser only (localStorage)
 *   GitHubStore  a GitHub repo, one JSON file per record, one commit per save
 *
 * load()                  -> { data: { identities, subscriptions, events }, warnings: string[] }
 * saveEntity(kind, rec)   -> rec        (kind: 'identities' | 'subscriptions')
 * addEvent(event)         -> event      (readings are only ever added)
 */
import {
  validateIdentity, validateSubscription, validateEvent, entityPath, eventPath, ENTITY_KINDS,
} from './model.js';

const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const LOCAL_KEY = 'aiut:data:v1';
const BLOB_CACHE_PREFIX = 'aiut:blob:';
const BLOB_FETCH_BATCH = 8;
const NAME = /^(?!\.)[A-Za-z0-9_.-]{1,100}$/;
const BRANCH = /^[A-Za-z0-9_.\/-]{1,100}$/;
const VALIDATORS = Object.freeze({ identities: validateIdentity, subscriptions: validateSubscription, events: validateEvent });
const KINDS = Object.freeze([...ENTITY_KINDS, 'events']);

export const emptyData = () => ({ identities: [], subscriptions: [], events: [] });

export class StoreError extends Error {
  /** @param {string} message @param {number} [status] @param {unknown} [cause] */
  constructor(message, status, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = 'StoreError';
    this.status = status;
  }
}

/** Someone else saved the same record first. Reload and redo the change. */
export class ConflictError extends StoreError {
  constructor() {
    super('Someone else changed this since it was loaded. It has been reloaded: make your change again.', 409);
    this.name = 'ConflictError';
  }
}

/** @param {string} text @returns {string} */
export function encodeBase64Utf8(text) {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** @param {string} base64 GitHub wraps long base64 in line breaks; they're ignored. @returns {string} */
export function decodeBase64Utf8(base64) {
  const binary = atob(base64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

function assertSavable(kind, record) {
  if (!KINDS.includes(kind)) throw new StoreError(`Unknown record kind: ${kind}.`);
  const errors = VALIDATORS[kind](record);
  if (errors.length > 0) throw new StoreError(`Not saved: ${errors.join(' ')}`);
}

const upsertById = (list, item) => (list.some((x) => x.id === item.id)
  ? list.map((x) => (x.id === item.id ? item : x))
  : [...list, item]);

/** Keep valid records; count the rest so the user hears about them. */
function keepValid(raw) {
  const warnings = [];
  const data = Object.fromEntries(KINDS.map((kind) => {
    const list = Array.isArray(raw?.[kind]) ? raw[kind] : [];
    const valid = list.filter((record) => VALIDATORS[kind](record).length === 0);
    if (valid.length < list.length) warnings.push(`Skipped ${list.length - valid.length} unreadable ${kind} record(s).`);
    return [kind, valid];
  }));
  return { data, warnings };
}

export class LocalStore {
  /** @param {Pick<Storage, 'getItem'|'setItem'|'removeItem'>} storage @param {string} [key] */
  constructor(storage, key = LOCAL_KEY) {
    this.storage = storage;
    this.key = key;
  }

  describe() { return 'This device'; }

  /** Saved data as stored, invalid records included, so a save never drops them. */
  readRaw() {
    const text = this.storage.getItem(this.key);
    if (text === null) return { raw: emptyData(), warning: null };
    try {
      return { raw: JSON.parse(text), warning: null };
    } catch {
      const backupKey = `${this.key}:unreadable:${Date.now()}`;
      this.storage.setItem(backupKey, text);
      this.storage.removeItem(this.key);
      return { raw: emptyData(), warning: `Saved data on this device could not be read. A copy was kept as "${backupKey}".` };
    }
  }

  write(raw) {
    try {
      this.storage.setItem(this.key, JSON.stringify(raw));
    } catch (err) {
      throw new StoreError('Could not save on this device: storage is full or blocked.', undefined, err);
    }
  }

  async load() {
    const { raw, warning } = this.readRaw();
    const { data, warnings } = keepValid(raw);
    return { data, warnings: warning ? [warning, ...warnings] : warnings };
  }

  async saveEntity(kind, record) {
    assertSavable(kind, record);
    const { raw } = this.readRaw();
    this.write({ ...raw, [kind]: upsertById(Array.isArray(raw[kind]) ? raw[kind] : [], record) });
    return record;
  }

  async addEvent(event) {
    assertSavable('events', event);
    const { raw } = this.readRaw();
    this.write({ ...raw, events: [...(Array.isArray(raw.events) ? raw.events : []), event] });
    return event;
  }
}

/** Which record kind a repo path holds, or null for files the app ignores. */
function kindOfPath(path, root) {
  const rest = path.slice(root.length + 1);
  if (/^identities\/[^/]+\.json$/.test(rest)) return 'identities';
  if (/^subscriptions\/[^/]+\.json$/.test(rest)) return 'subscriptions';
  if (/^events\/.+\.json$/.test(rest)) return 'events';
  return null;
}

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

function httpError(status, githubMessage, method) {
  if (status === 401) return new StoreError('GitHub did not accept the token. It may have expired or been pasted wrong.', status);
  if (status === 403 && /rate limit/i.test(githubMessage)) return new StoreError('GitHub rate limit reached. Try again in a few minutes.', status);
  if (status === 403) return new StoreError('The token is not allowed to do this. It needs "Contents: Read and write" on this repo.', status);
  if (status === 404) return new StoreError('Repo or branch not found, or the token cannot see this repo.', status);
  if (method === 'PUT' && (status === 409 || status === 422)) return new ConflictError();
  return new StoreError(`GitHub returned an error (${status}).`, status);
}

export class GitHubStore {
  /**
   * @param {{ owner: string, repo: string, branch?: string, token: string, root?: string,
   *   fetchFn?: typeof fetch, cache?: Pick<Storage, 'getItem'|'setItem'> }} options
   */
  constructor({ owner, repo, branch = 'main', token, root = 'data', fetchFn = globalThis.fetch?.bind(globalThis), cache = null }) {
    if (!NAME.test(owner ?? '') || !NAME.test(repo ?? '')) throw new StoreError('Owner and repo may only use letters, digits, - _ and .');
    if (!BRANCH.test(branch) || branch.split('/').some((part) => part === '' || part === '.' || part === '..')) throw new StoreError('Branch name has characters that are not allowed.');
    if (typeof token !== 'string' || token.trim() === '') throw new StoreError('A GitHub token is required.');
    Object.assign(this, { owner, repo, branch, token: token.trim(), root, fetchFn, cache });
    this.shas = new Map();
    this.repoEmpty = false;
  }

  describe() { return `GitHub: ${this.owner}/${this.repo}`; }

  repoPath() { return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`; }

  async request(method, path, body) {
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.token}`,
      'X-GitHub-Api-Version': API_VERSION,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    };
    let res;
    try {
      res = await this.fetchFn(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (err) {
      throw new StoreError('Could not reach GitHub. Check your connection.', undefined, err);
    }
    if (res.ok) return res.json();
    const githubMessage = await res.json().then((b) => String(b?.message ?? ''), () => '');
    throw httpError(res.status, githubMessage, method);
  }

  cacheGet(sha) { return this.cache?.getItem(BLOB_CACHE_PREFIX + sha) ?? null; }

  cacheSet(sha, text) {
    try {
      this.cache?.setItem(BLOB_CACHE_PREFIX + sha, text);
    } catch {
      // Cache full: everything still works, the next load just downloads this file again.
    }
  }

  /** File contents by blob id. Blob ids never change meaning, so cached copies stay correct forever. */
  async fetchBlobs(files) {
    const texts = new Map(files.map((f) => [f.sha, this.cacheGet(f.sha)]).filter(([, text]) => text !== null));
    const missing = files.filter((f) => !texts.has(f.sha));
    for (let i = 0; i < missing.length; i += BLOB_FETCH_BATCH) {
      const batch = missing.slice(i, i + BLOB_FETCH_BATCH);
      const blobs = await Promise.all(batch.map((f) => this.request('GET', `${this.repoPath()}/git/blobs/${f.sha}`)));
      batch.forEach((f, idx) => {
        const text = decodeBase64Utf8(blobs[idx]?.content ?? '');
        texts.set(f.sha, text);
        this.cacheSet(f.sha, text);
      });
    }
    return texts;
  }

  /** @param {string[]} [kinds] which record kinds to download; the browser extension skips events */
  async load(kinds = KINDS) {
    if (!Array.isArray(kinds) || kinds.some((kind) => !KINDS.includes(kind))) throw new StoreError('Unknown record kind requested.');
    let tree;
    try {
      tree = await this.request('GET', `${this.repoPath()}/git/trees/${encodePath(this.branch)}?recursive=1`);
    } catch (err) {
      if (err instanceof StoreError && err.status === 409) {
        this.repoEmpty = true;
        this.shas = new Map();
        return { data: emptyData(), warnings: [] };
      }
      throw err;
    }
    this.repoEmpty = false;
    const files = (tree.tree ?? [])
      .filter((entry) => entry.type === 'blob' && entry.path.startsWith(`${this.root}/`))
      .map((entry) => ({ ...entry, kind: kindOfPath(entry.path, this.root) }))
      .filter((entry) => entry.kind !== null && kinds.includes(entry.kind));
    const texts = await this.fetchBlobs(files);
    const warnings = tree.truncated ? ['The repo is too big to list in one go, so some items may be missing.'] : [];
    const data = emptyData();
    for (const file of files) {
      const problem = this.parseInto(data, file, texts.get(file.sha));
      if (problem) warnings.push(`Skipped ${file.path}: ${problem}`);
    }
    this.shas = new Map(files.map((f) => [f.path, f.sha]));
    return { data, warnings };
  }

  /** Adds the file's record to `data` (a fresh object built in load), or returns what's wrong with it. */
  parseInto(data, file, text) {
    let record;
    try {
      record = JSON.parse(text);
    } catch {
      return 'not valid JSON.';
    }
    const errors = VALIDATORS[file.kind](record);
    if (errors.length > 0) return errors[0];
    data[file.kind].push(record);
    return null;
  }

  async putFile(path, record, message, sha) {
    const text = `${JSON.stringify(record, null, 2)}\n`;
    const body = {
      message,
      content: encodeBase64Utf8(text),
      ...(this.repoEmpty ? {} : { branch: this.branch }),
      ...(sha ? { sha } : {}),
    };
    const res = await this.request('PUT', `${this.repoPath()}/contents/${encodePath(path)}`, body);
    this.repoEmpty = false;
    const newSha = res?.content?.sha;
    if (newSha) {
      this.cacheSet(newSha, text);
      this.shas = new Map(this.shas).set(path, newSha);
    }
    return record;
  }

  async saveEntity(kind, record) {
    assertSavable(kind, record);
    const path = entityPath(kind, record, this.root);
    return this.putFile(path, record, `${kind}: save ${record.id}`, this.shas.get(path));
  }

  async addEvent(event) {
    assertSavable('events', event);
    return this.putFile(eventPath(event, this.root), event, `reading: ${event.quota_id}`);
  }
}
