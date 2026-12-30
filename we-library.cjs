'use strict';

// Wallpaper Engine projects and their metadata are untrusted. Only the host
// receives these filenames. Never evaluate Web projects or unpack scene files.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const MAX_META_BYTES = 1024 * 1024;
const IMAGE = new Set(['.jpg', '.jpeg', '.gif', '.png', '.webp']);
const VIDEO = new Set(['.mp4', '.webm']);
const CACHE_MS = 60 * 1000;
const MAX_PROJECTS = 5000;
const THUMBNAIL_LIMIT = 8 * 1024 * 1024;
const cache = new Map();
const key = p => process.platform === 'win32' ? p.toLowerCase() : p;
const ext = p => path.extname(p).toLowerCase();

// Never substitute a private folder name when a project has no display title.
function displayTitle(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const text = value.slice(0, 512).replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\s]+/g, ' ').trim();
  if (!text || /[\\<>]|(?:^|\s)\.{0,2}\/\S|:\/|\/\S+\.(?:jpg|png|gif|webp|jpeg|mp4|webm|json|pkg)\b|(?:file|https?):/i.test(text)) return fallback;
  return Array.from(text).slice(0, 96).join('');
}

function validPart(s) {
  return !!s && !/[<>:"|?*\x00-\x1f\\/]/.test(s) && !/[. ]$/.test(s) &&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s);
}

function localPath(value) {
  if (typeof value !== 'string' || !value || value.length > 32767 ||
      /^[\\/]{2}/.test(value) || !path.isAbsolute(value)) return '';
  const root = path.parse(value).root;
  if (process.platform === 'win32' && !/^[a-z]:[\\/]$/i.test(root)) return '';
  const parts = value.slice(root.length).split(/[\\/]/).filter(Boolean);
  return parts.length && parts.every(validPart) ? path.join(root, ...parts) : '';
}

function relativeFile(folder, name) {
  if (typeof name !== 'string' || name.length > 2048 || /^[\\/]/.test(name)) return '';
  const parts = name.split(/[\\/]/).filter(s => s !== '.');
  return parts.length && parts.every(validPart) ? path.join(folder, ...parts) : '';
}

async function directory(dir) {
  const root = path.parse(dir).root;
  let parent = root, stat;
  for (const part of dir.slice(root.length).split(path.sep)) {
    parent = path.join(parent, part);
    stat = await fs.lstat(parent);
    // Checking every component also rejects Windows directory junctions.
    if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
  }
  if (key(await fs.realpath(dir)) !== key(dir)) return null;
  return stat;
}

async function fileStat(folder, file) {
  if (!file) return null;
  const rel = path.relative(folder, file);
  if (!rel || path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) return null;
  let cursor = folder;
  for (const part of rel.split(path.sep).slice(0, -1)) {
    cursor = path.join(cursor, part);
    const st = await fs.lstat(cursor);
    if (st.isSymbolicLink() || !st.isDirectory()) return null;
  }
  const st = await fs.lstat(file);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || !st.size) return null;
  return key(await fs.realpath(file)) === key(file) ? st : null;
}

// Use a bounded read even if the file is being replaced by a Workshop update.
async function readPart(file, stat, limit) {
  const handle = await fs.open(file, 'r');
  try {
    const now = await handle.stat();
    if (stat.dev !== now.dev || stat.ino !== now.ino || stat.size !== now.size ||
        stat.mtimeMs !== now.mtimeMs || !now.isFile() || now.nlink !== 1) return null;
    const data = Buffer.alloc(Math.min(limit, now.size));
    const { bytesRead } = await handle.read(data, 0, data.length, 0);
    return bytesRead === data.length ? data : null;
  } finally { await handle.close(); }
}

function matchesHeader(extension, bytes) {
  if (!bytes || bytes.length < 12) return false;
  switch (extension) {
    case '.jpeg':
    case '.jpg': return bytes.readUIntBE(0, 3) === 0xffd8ff;
    case '.png': return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
    case '.gif': return ['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6));
    case '.webp': return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';
    case '.mp4': return bytes.toString('latin1', 4, 8) === 'ftyp' && bytes.readUInt32BE(0) >= 12;
    case '.webm': return bytes.readUInt32BE(0) === 0x1a45dfa3;
    default: return false;
  }
}

async function media(folder, file, allowed) {
  if (!file || !allowed.has(ext(file))) return null;
  try {
    const stat = await fileStat(folder, file);
    if (stat && matchesHeader(ext(file), await readPart(file, stat, 16))) return { file, stat };
  } catch { /* A file may not have finished downloading. */ }
  return null;
}

async function project(folder, requested, allowPreset = true, live = false) {
  try {
    if (!await directory(folder)) return null;
    const manifest = path.join(folder, 'project.json');
    const stat = await fileStat(folder, manifest);
    if (!stat || stat.size > MAX_META_BYTES) return null;
    const json = await readPart(manifest, stat, MAX_META_BYTES);
    const meta = JSON.parse(json.toString('utf8').replace(/^\uFEFF/, ''));
    const main = relativeFile(folder, meta.file);
    // A Workshop preset has no executable project of its own. Require an
    // installed parent in the same library and use only the preset's preview.
    const preset = allowPreset && !meta.file && !meta.type &&
      meta.preset && typeof meta.preset === 'object' && !Array.isArray(meta.preset) &&
      Object.keys(meta.preset).length > 0 && typeof meta.dependency === 'string' &&
      /^[1-9][0-9]{0,19}$/.test(meta.dependency);
    if ((!main && !preset) || key(main) === key(manifest)) return null;
    const suffix = ext(main);
    const kind = String(meta.type || (suffix === '.json' ? 'scene' : '')).toLowerCase();
    // A packaged scene commonly declares scene.json while only scene.pkg
    // exists on disk. Some authors choose a different basename.
    const packed = kind === 'scene' && suffix === '.json' ? main.slice(0, -5) + '.pkg' : '';
    if (requested && ![main, packed, manifest, folder].some(p => p && key(p) === key(requested))) return null;
    let type, asset, present;
    if (preset) {
      const parent = path.join(path.dirname(folder), meta.dependency);
      if (!await project(parent, '', false)) return null;
      type = 'preview';
    } else if (kind === 'video' || kind === 'image') {
      type = kind;
      asset = await media(folder, main, kind === 'video' ? VIDEO : IMAGE);
      if (!asset) return null;
    } else if ((kind === 'web' && ['.htm', '.html'].includes(suffix)) ||
               (kind === 'scene' && ['.pkg', '.json'].includes(suffix))) {
      try { present = await fileStat(folder, main); }
      catch (e) {
        if (e.code !== 'ENOENT' || !packed) return null;
        present = await fileStat(folder, packed);
      }
      if (!present) return null;
      type = 'preview';
    } else return null;
    const thumbnail = await media(folder, relativeFile(folder, meta.preview), IMAGE);
    if (!asset) asset = thumbnail;
    if (!asset) return null;
    const { file, stat: version } = asset;
    // Scene/web previews can stay byte-identical after the project changes.
    // Bind native playback to the same manifest and entry selected by the user.
    const signature = [key(file), version.size, version.mtimeMs, version.ctimeMs,
      thumbnail?.stat.size, thumbnail?.stat.mtimeMs];
    const manifestHash = present && createHash('sha256').update(json).digest('hex');
    if (present) signature.push(manifestHash, present.size, present.mtimeMs, present.ctimeMs);
    const id = createHash('sha256').update(JSON.stringify(signature)).digest('hex');
    const projectKey = createHash('sha256').update(key(folder)).digest('hex');
    const preview = thumbnail && key(thumbnail.file) !== key(file) ? thumbnail.file : '';
    const poster = thumbnail || (type === 'image' ? asset : null);
    const details = {
      key: projectKey, title: displayTitle(meta.title, '未命名壁纸 ' + projectKey.slice(0, 6)),
      kind: preset ? 'preset' : kind, type,
      hasPreview: !!poster && poster.stat.size <= THUMBNAIL_LIMIT,
      updated: Math.max(0, Math.trunc(Math.max(stat.mtimeMs, version.mtimeMs, present?.mtimeMs || 0))),
      size: present?.size ?? version.size
    };
    const item = { id, type, file, preview, details };
    // Only an exact, revalidated key may expose a manifest to the native
    // helper. Never pass an inferred, preset or application type to the CLI.
    if (live && present && typeof meta.type === 'string' && meta.type.toLowerCase() === kind)
      item.native = { project: manifest, manifestHash };
    return item;
  } catch { return null; }
}

function roots(info, libraryOnly) {
  const roots = new Map();
  const add = p => { if (p) roots.set(key(p), p); };
  if (Array.isArray(info.workshopRoots)) for (const root of info.workshopRoots) add(localPath(root));
  const engine = localPath(info.root);
  if (engine) {
    add(path.join(engine, 'projects', 'myprojects'));
    if (!libraryOnly) add(path.join(engine, 'projects', 'defaultprojects'));
  }
  return [...roots.values()];
}

function requestedProjects(info, list) {
  const directories = roots(info, false);
  const found = new Map();
  for (const value of list) {
    const requested = localPath(value);
    if (!requested) continue;
    for (const dir of directories) {
      const relative = path.relative(dir, requested);
      if (!relative || path.isAbsolute(relative)) continue;
      const first = relative.split(path.sep)[0];
      if (!validPart(first)) continue;
      found.set(key(requested), { folder: path.join(dir, first), requested });
      break;
    }
  }
  return [...found.values()];
}

async function collect(entries, check) {
  const available = new Map();
  // Bound file descriptors and I/O even for libraries of several thousand items.
  for (let i = 0; i < entries.length && available.size < MAX_PROJECTS; i += 8) {
    check?.();
    const batch = entries.slice(i, i + 8);
    const results = await Promise.all(batch.map(item => project(item.folder, item.requested)));
    results.forEach((item, j) => {
      if (item && available.size < MAX_PROJECTS)
        available.set(key(batch[j].folder), { ...batch[j], item });
    });
  }
  return [...available.values()];
}

async function library(dir, refresh, check) {
  const name = key(dir);
  try {
    const st = await directory(dir);
    if (!st) return [];
    const cached = cache.get(name);
    if (!refresh && cached && cached.mtime === st.mtimeMs && Date.now() - cached.at < CACHE_MS)
      return cached.projects;
    const items = await fs.readdir(dir, { withFileTypes: true });
    const projects = await collect(items
      .filter(e => e.isDirectory() && !e.isSymbolicLink() && validPart(e.name))
      .map(e => ({ folder: path.join(dir, e.name) })), check);
    check?.();
    if (cache.size >= 8 && !cache.has(name)) cache.delete(cache.keys().next().value);
    cache.set(name, { at: Date.now(), mtime: st.mtimeMs, projects });
    return projects;
  } catch {
    check?.();
    cache.delete(name);
    return [];
  }
}

async function availableProjects(info, { mode, playlistId, refresh, check }) {
  if (mode === 'playlist') {
    const named = playlistId && info.playlists?.find(p => p.id === playlistId);
    if (playlistId && !named) throw new Error('no-playlist');
    const list = named ? named.files : info.playlist;
    return collect(requestedProjects(info, Array.isArray(list) ? list : []), check);
  }
  if (mode !== 'library') throw new Error('unsupported');
  const available = [];
  for (const dir of roots(info, true)) {
    check?.();
    available.push(...await library(dir, refresh, check));
    if (available.length >= MAX_PROJECTS) break;
  }
  return available.slice(0, MAX_PROJECTS);
}

async function readThumbnail(entry) {
  const { folder, requested, item } = entry;
  // Never trust a cached filename after a folder has been edited or replaced.
  const fresh = await project(folder, requested);
  if (!fresh?.details.hasPreview || fresh.details.key !== item.details.key) return null;
  const file = fresh.preview || fresh.file;
  const stat = await fileStat(folder, file);
  if (!stat || stat.size > THUMBNAIL_LIMIT || !IMAGE.has(ext(file))) return null;
  const bytes = await readPart(file, stat, THUMBNAIL_LIMIT);
  if (!matchesHeader(ext(file), bytes)) return null;
  return { file, bytes, async unchanged() {
    const now = await fileStat(folder, file);
    return now && now.dev === stat.dev && now.ino === stat.ino && now.ctimeMs === stat.ctimeMs &&
      now.mtimeMs === stat.mtimeMs && now.size === stat.size;
  } };
}

async function selectWallpaper(info = {}, options = {}) {
  const { mode = 'current', previous = '', random = Math.random, projectKey, check } = options;
  const selected = (item, count) => {
    const { details, ...result } = item;
    if (options.includeMetadata || projectKey)
      Object.assign(result, { projectKey: details.key, title: details.title, kind: details.kind });
    return { ...result, count };
  };
  if (mode === 'current') {
    if (!info.current) throw new Error('no-current');
    const [item] = requestedProjects(info, [info.current]);
    const value = item && await project(item.folder, item.requested);
    if (!value) throw new Error('unsupported');
    return selected(value, 1);
  }
  const available = await availableProjects(info, options);
  const count = available.length;
  if (projectKey) {
    let candidate = available.find(entry => entry.item.details.key === projectKey);
    // A user mix may include an installed default project from a WE playlist.
    // Keep defaults out of random library picks while resolving that exact key.
    if (!candidate && mode === 'library' && localPath(info.root)) {
      const defaults = path.join(localPath(info.root), 'projects', 'defaultprojects');
      const items = await library(defaults, options.refresh, check);
      candidate = items.find(entry => entry.item.details.key === projectKey);
    }
    const item = candidate && await project(candidate.folder, candidate.requested, true, options.live === true);
    if (!item || item.details.key !== projectKey) throw new Error('no-project');
    return selected(item, Math.max(1, count));
  }
  // Always recheck selected files after a cache hit. A recently removed
  // project should not prevent another available wallpaper from being used.
  let invalid = 0, fallback;
  while (available.length) {
    check?.();
    const index = Math.min(available.length - 1, Math.floor(random() * available.length));
    const candidate = available.splice(index, 1)[0];
    const result = await project(candidate.folder, candidate.requested);
    if (!result) { invalid++; continue; }
    if (result.id !== previous) return selected(result, count - invalid);
    fallback = result; // Use the previous item only if it is the sole valid one.
  }
  if (fallback) return selected(fallback, count - invalid);
  throw new Error(mode === 'playlist' ? 'no-playlist' : 'no-library');
}

module.exports = { selectWallpaper, availableProjects, readThumbnail, displayTitle };
