'use strict';

// Only the library resolver selects files. The UI receives a short-lived
// capability for a single sequential stream, never a path or directory listing.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { constants } = require('node:fs');
const { createCatalog, isKey } = require('./we-catalog.cjs');
const CHUNK = 768 * 1024; // divisible by 3, so base64 chunks can be joined
const IMAGE_LIMIT = 16 * 1024 * 1024;
const VIDEO_LIMIT = 100 * 1024 * 1024;
const STORAGE_QUERY = "localStorage.getItem('liuli-dsh-wallpaper-engine')";
const knownErrors = new Set([
  'no-current', 'no-playlist', 'no-library', 'no-project', 'unsupported', 'size', 'format', 'stale', 'timeout'
]);
const isId = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
const isMonitor = value => Number.isInteger(value) && value >= 0 && value <= 31;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const source = info => ['api', 'config'].includes(info.source) ? info.source : 'none';

function mediaType(file, head, video) {
  const ext = path.extname(file).toLowerCase();
  if (video) {
    if (ext === '.mp4' && head.toString('latin1', 4, 8) === 'ftyp') return 'video/mp4';
    if (ext === '.webm' && head.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  } else {
    if (['.jpg', '.jpeg'].includes(ext) && head.readUIntBE(0, 3) === 0xffd8ff) return 'image/jpeg';
    if (ext === '.png' && head.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'image/png';
    if (ext === '.gif' && /^GIF8[79]a$/.test(head.toString('latin1', 0, 6))) return 'image/gif';
    if (ext === '.webp' && head.toString('latin1', 0, 4) === 'RIFF' &&
        head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  }
  throw new Error('format');
}

function check(job) {
  if (job.reason || job.wc.isDestroyed()) throw new Error(job.reason || 'stale');
}

async function release(job) {
  const stream = job.stream;
  job.stream = null;
  if (stream) await stream.close().catch(() => {});
}

async function begin(job, type, file) {
  check(job);
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file) ||
      file.slice(2).includes(':') || file.split(/[\\/]/).includes('..')) throw new Error('unsupported');
  // The project may have been changed or removed since library enumeration.
  const original = await fs.lstat(file, { bigint: true });
  if (!original.isFile() || original.nlink !== 1n || path.relative(file, await fs.realpath(file))) throw new Error('unsupported');
  const stream = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await stream.stat({ bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || original.dev !== stat.dev || original.ino !== stat.ino) throw new Error('unsupported');
    const video = type === 'video';
    if (stat.size > (video ? VIDEO_LIMIT : IMAGE_LIMIT)) throw new Error('size');
    const head = Buffer.alloc(12);
    if ((await stream.read(head, 0, head.length, 0)).bytesRead !== head.length) throw new Error('format');
    const mime = mediaType(file, head, video);
    check(job);
    job.stream = stream;
    job.offset = 0;
    job.size = Number(stat.size);
    return { ...job.meta, ticket: job.ticket, type, mime, size: job.size, hasPreview: !!job.preview };
  } finally {
    if (job.stream !== stream) await stream.close().catch(() => {});
  }
}

async function preview(job) {
  const file = job.preview;
  if (!file) throw new Error('unsupported');
  job.preview = null;
  await release(job);
  return begin(job, 'preview', file);
}

async function next(job) {
  if (!job.stream) throw new Error('stale');
  const length = Math.min(CHUNK, job.size - job.offset);
  const buffer = Buffer.allocUnsafe(length);
  let bytesRead = 0;
  while (bytesRead < length) {
    const part = await job.stream.read(buffer, bytesRead, length - bytesRead, job.offset + bytesRead);
    check(job);
    if (!part.bytesRead) throw new Error('read');
    bytesRead += part.bytesRead;
  }
  job.offset += bytesRead;
  const done = job.offset === job.size;
  if (done) await release(job);
  return { base64: buffer.toString('base64'), done };
}

module.exports = function createEngine({
  discover = require('./we-discovery.cjs').createDiscovery(),
  select = require('./we-library.cjs').selectWallpaper,
  nativeImage,
  timeout = 45000
} = {}) {
  const transfers = new Map();
  const probes = new Map();
  const catalog = createCatalog({ discover, nativeImage, timeout });
  let live;

  function finish(job, reason = 'stale') {
    if (job.reason) return;
    job.reason = reason;
    clearTimeout(job.timer);
    job.pool.delete(job.wc);
    job.wc.removeListener('destroyed', job.destroy);
    job.cancel?.({ error: reason });
    void release(job);
  }

  function start(wc, pool, id) {
    const job = { wc, pool, id, ticket: randomUUID() };
    job.destroy = () => finish(job);
    pool.set(wc, job);
    wc.once('destroyed', job.destroy);
    return job;
  }

  async function probe(monitor) {
    const info = await discover({ monitor, needCurrent: true });
    return {
      running: !!info.running, source: source(info), available: !!info.current,
      monitorCount: count(info.monitorCount), playlistCount: count(info.playlist?.length)
    };
  }

  async function open(job, { id, mode, monitor, previous, projectKey, playlistId }) {
    async function verify() {
      check(job);
      const raw = await job.wc.executeJavaScript(STORAGE_QUERY);
      let cfg;
      try { cfg = JSON.parse(raw); } catch (_) {}
      if (cfg?.id !== id || cfg.mode !== mode || cfg.monitor !== monitor ||
          (cfg.projectKey || '') !== (projectKey || '') ||
          (cfg.playlistId || '') !== (playlistId || '')) throw new Error('stale');
      check(job);
    }
    await verify();
    const info = await discover({ monitor, needCurrent: mode === 'current' });
    check(job);
    const item = await select(info, { mode, previous, projectKey, playlistId,
      includeMetadata: true, check: () => check(job) });
    if (projectKey && item?.projectKey !== projectKey) throw new Error('no-project');
    if (!isId(item?.id) || !['image', 'video', 'preview'].includes(item.type)) throw new Error('unsupported');
    await verify();
    job.meta = { selected: item.id, source: source(info),
      monitorCount: count(info.monitorCount), count: count(item.count) };
    if (isKey(item.projectKey)) {
      job.meta.projectKey = item.projectKey;
      job.meta.title = item.title;
      job.meta.kind = item.kind;
    }
    if ((mode === 'current' || projectKey) && item.id === previous) return { ...job.meta, unchanged: true };
    job.preview = item.preview && item.preview !== item.file ? item.preview : null;
    try {
      return await begin(job, item.type, item.file);
    } catch (error) {
      if (!job.preview || job.reason) throw error;
      return preview(job);
    }
  }

  return async function handle(wc, args, owner) {
    const { action, id, mode, monitor, previous, ticket, projectKey, playlistId } = args || {};
    if (!wc || wc.isDestroyed()) return { error: 'stale' };
    if (['live-open', 'live-keep', 'live-stop'].includes(action)) {
      live ??= require('./we-live.cjs').createLive({ discover, select });
      return live(wc, args, owner);
    }
    if (action === 'list' || action === 'thumbnail' || action === 'cancel') return catalog(wc, args);
    let job;
    if (action === 'detect' || action === 'open') {
      if (!isMonitor(monitor)) return { error: 'invalid' };
      if (action === 'open' && (!isId(id) || !['current', 'playlist', 'library'].includes(mode) ||
          (previous != null && previous !== '' && !isId(previous)) ||
          (projectKey != null && projectKey !== '' && (mode === 'current' || !isKey(projectKey))) ||
          (playlistId != null && playlistId !== '' && (mode !== 'playlist' || !isKey(playlistId)))))
        return { error: 'invalid' };
      const pool = action === 'detect' ? probes : transfers;
      if (pool.has(wc) || pool.size >= 4) return { error: 'busy' };
      job = start(wc, pool, id);
    } else {
      if (!['read', 'preview', 'close'].includes(action) || !isId(id)) return { error: 'invalid' };
      job = transfers.get(wc);
      if (!job || id !== job.id || (ticket !== job.ticket && !(action === 'close' && ticket == null)))
        return { error: 'stale' };
      if (action === 'close') {
        finish(job);
        return { closed: true };
      }
      if (job.cancel) return { error: 'busy' };
    }
    clearTimeout(job.timer);
    job.timer = setTimeout(() => finish(job, 'timeout'), timeout);
    try {
      const cancelled = new Promise(resolve => { job.cancel = resolve; });
      const operation = action === 'detect' ? probe(monitor) : action === 'open' ? open(job, args) :
        action === 'preview' ? preview(job) : next(job);
      const result = await Promise.race([operation, cancelled]);
      if (action === 'detect' || result.unchanged) finish(job);
      else if (!job.reason) {
        clearTimeout(job.timer);
        job.timer = setTimeout(() => finish(job), timeout);
        job.timer.unref?.();
      }
      return result;
    } catch (error) {
      finish(job);
      return { error: knownErrors.has(error?.message) ? error.message : 'read' };
    } finally { job.cancel = null; }
  };
};
