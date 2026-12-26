'use strict';

const { availableProjects, readThumbnail, displayTitle } = require('./we-library.cjs');
const isKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const empty = () => ({ dataUrl: '' });

// Bound decoded size *before* handing a compressed image to the UI process.
function dimensions(b) {
  if (b[0] === 0x89 && b.toString('ascii', 12, 16) === 'IHDR')
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b[0] === 0x47) return [b.readUInt16LE(6), b.readUInt16LE(8)]; // GIF logical screen
  if (b[0] === 0x52) {
    switch (b.toString('ascii', 12, 16)) {
      case 'VP8X': return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
      case 'VP8L': {
        const wh = b.readUInt32LE(21);
        return [1 + (wh & 0x3fff), 1 + ((wh >>> 14) & 0x3fff)];
      }
      case 'VP8 ': return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    }
  }
  if (b[0] === 0xff) {
    // Skip JPEG metadata segments to the first Start Of Frame.
    for (let i = 2; i + 8 < b.length && i < 512 * 1024 && b[i] === 0xff;) {
      while (b[i] === 0xff) i++;
      const code = b[i++], len = b.readUInt16BE(i);
      if (len < 2 || i + len > b.length || code === 0xda || code === 0xd9) break;
      if (len >= 8 && code >= 0xc0 && code <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(code))
        return [b.readUInt16BE(i + 5), b.readUInt16BE(i + 3)];
      i += len;
    }
  }
  return [0, 0];
}

async function thumbnail(entry, nativeImage, check) {
  if (!entry.item.details.hasPreview) return empty();
  try {
    const src = await readThumbnail(entry);
    if (!src) return empty();
    const [w, h] = dimensions(src.bytes);
    if (!w || !h || w > 8192 || h > 8192 || w * h > 16000000) return empty();
    check();
    const images = nativeImage || require('electron').nativeImage;
    // Windows decodes GIF previews via the thumbnail provider. Electron's
    // createFromBuffer accepts PNG/JPEG but returns an empty image for GIF.
    let image;
    if (/\.(gif|webp)$/i.test(src.file) && images.createThumbnailFromPath) {
      image = await images.createThumbnailFromPath(src.file, { width: 360, height: 220 });
      if (!await src.unchanged()) return empty();
    } else image = images.createFromBuffer(src.bytes);
    check();
    if (!image || image.isEmpty()) return empty();
    const { width, height } = image.getSize();
    if (!width || !height) return empty();
    const scale = Math.min(1, 360 / width, 220 / height);
    if (scale < 1) image = image.resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)), quality: 'good'
    });
    const bytes = image.toJPEG(78);
    return bytes?.length && bytes.length <= 180 * 1024
      ? { dataUrl: 'data:image/jpeg;base64,' + bytes.toString('base64') } : empty();
  } catch { return empty(); }
}

function createCatalog({ discover, nativeImage, timeout }) {
  const windows = new WeakMap(), queue = [];
  let running = 0, pending = 0;
  function drain() {
    while (running < 3 && queue.length) {
      running++;
      queue.shift().run().finally(() => { running--; drain(); });
    }
  }
  function windowState(wc) {
    let state = windows.get(wc);
    if (!state) {
      state = { tasks: new Set(), records: new Map(), clear() {
        for (const task of state.tasks) task.finish({ error: 'stale' });
        state.records.clear();
      } };
      windows.set(wc, state);
    }
    return state;
  }
  async function list(state, { mode, monitor, playlistId, refresh = false }, check) {
    const info = await discover({ monitor, needCurrent: false, refresh });
    check();
    const entries = await availableProjects(info, { mode, playlistId, refresh, check });
    check();
    const items = entries.map(entry => entry.item.details);
    const playlists = (info.playlists || []).map((row, index) => ({
      id: row.id, title: displayTitle(row.name, '播放列表 ' + (index + 1)),
      count: row.id === playlistId ? items.length : row.files.length
    }));
    state.records = new Map(entries.map(entry => [entry.item.details.key, entry]));
    return { items, count: items.length, playlists,
      monitorCount: Number.isInteger(info.monitorCount) && info.monitorCount >= 0 ? info.monitorCount : 0 };
  }

  return function handleCatalog(wc, args) {
    const { action, id, key, mode, monitor, playlistId, refresh } = args;
    const state = windowState(wc);
    if (id != null && (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id))) return { error: 'invalid' };
    if (action === 'cancel') {
      const task = id && [...state.tasks].find(t => t.id === id);
      if (!task) return { error: 'stale' };
      task.finish({ error: 'stale' });
      return { closed: true };
    }
    const listing = action === 'list';
    if (listing) {
      if (!['library', 'playlist'].includes(mode) || !Number.isInteger(monitor) || monitor < 0 || monitor > 31 ||
          (refresh !== undefined && typeof refresh !== 'boolean') ||
          (playlistId != null && playlistId !== '' && (mode !== 'playlist' || !isKey(playlistId))))
        return { error: 'invalid' };
      // Switching source or screen invalidates every pending tile from the old view.
      state.clear();
    } else if (!isKey(key)) return { error: 'invalid' };
    const entry = !listing && state.records.get(key);
    if (!listing && !entry) return empty();
    if (pending >= 96 || (id && [...state.tasks].some(t => t.id === id))) return { error: 'busy' };
    return new Promise(resolve => {
      function check() {
        if (!state.tasks.has(task) || wc.isDestroyed()) throw new Error('stale');
      }
      const task = {
        id,
        finish(value) {
          if (!state.tasks.delete(task)) return;
          pending--;
          clearTimeout(timer);
          const idx = queue.indexOf(task);
          if (idx >= 0) queue.splice(idx, 1);
          if (!state.tasks.size) wc.removeListener('destroyed', state.clear);
          resolve(value);
        },
        async run() {
          try {
            check();
            const value = listing ? await list(state, args, check) : await thumbnail(entry, nativeImage, check);
            check();
            task.finish(value);
          } catch (error) {
            const message = ['no-playlist', 'stale'].includes(error?.message) ? error.message : 'read';
            task.finish({ error: message });
          }
        }
      };
      const timer = setTimeout(() => task.finish({ error: 'timeout' }), timeout);
      if (!state.tasks.size) wc.once('destroyed', state.clear);
      state.tasks.add(task);
      pending++;
      if (listing) void task.run();
      else { queue.push(task); drain(); }
    });
  };
}

module.exports = { createCatalog, isKey };
