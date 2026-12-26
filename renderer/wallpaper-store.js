// Keep the library independent of the current wallpaper. Listing an album
// reads only metadata and thumbnails, never the full-resolution media.
(() => {
  'use strict';
  const DB = 'liuli-wallpaper-library';
  const MiB = 1024 * 1024;
  const maxEntries = 500, maxBytes = 2048 * MiB, maxTitle = 80;
  const formats = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', bmp: 'image/bmp',
    webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm'
  };
  const validId = id => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id);
  class StoreError extends Error {}
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('items', { keyPath: 'id' });
        req.result.createObjectStore('files');
        req.result.createObjectStore('stats');
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
  }
  function request(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function transact(stores, mode, operation) {
    let db;
    try {
      db = await open();
      const tx = db.transaction(stores, mode);
      return await new Promise((resolve, reject) => {
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
        operation(...stores.map(name => tx.objectStore(name))).then(value => { result = value; }, error => {
          try { tx.abort(); } catch (_) {}
          reject(error);
        });
      });
    } catch (e) {
      if (e instanceof StoreError) throw e;
      if (e?.name === 'QuotaExceededError') throw new StoreError('存储空间不足，请清理后再试');
      throw new StoreError('无法读写壁纸库，请检查可用存储空间');
    } finally { db?.close(); }
  }

  // Fixed-size chunks bound renderer memory even for 100 MiB videos. A file's
  // identity depends on its content, not the original path, title or timestamp.
  async function fingerprint(file) {
    const chunk = 4 * MiB;
    const parts = new Uint8Array(Math.ceil(file.size / chunk) * 32);
    for (let start = 0; start < file.size; start += chunk) {
      const bytes = await file.slice(start, start + chunk).arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      parts.set(new Uint8Array(digest), start / chunk * 32);
    }
    const id = parts.length === 32 ? parts : new Uint8Array(await crypto.subtle.digest('SHA-256', parts));
    return Array.from(id, n => n.toString(16).padStart(2, '0')).join('');
  }

  async function identify(file) {
    const bytes = new Uint8Array(await file.slice(0, 512).arrayBuffer());
    const header = String.fromCharCode(...bytes);
    if (header.startsWith('\xff\xd8\xff')) return 'image/jpeg';
    if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
    if (/^GIF8[79]a/.test(header)) return 'image/gif';
    if (header.startsWith('BM')) return 'image/bmp';
    if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp';
    if (header.startsWith('\x1a\x45\xdf\xa3') && header.includes('\x42\x82\x84webm')) return 'video/webm';
    if (header.slice(4, 8) === 'ftyp') {
      const length = Math.min(new DataView(bytes.buffer).getUint32(0), bytes.length);
      for (let n = 8; n + 4 <= length; n += 4) {
        if (n !== 12 && /^avi[fs]$/.test(header.slice(n, n + 4))) return 'image/avif';
      }
      if (/^(?:isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV|cmf[cs])$/.test(header.slice(8, 12))) return 'video/mp4';
    }
    throw new StoreError('不支持此文件，请选择图片、MP4 或 WebM 视频');
  }

  function thumbnail(blob, video) {
    return new Promise((resolve, reject) => {
      const media = document.createElement(video ? 'video' : 'img');
      const url = URL.createObjectURL(blob);
      const timeout = setTimeout(() => finish('壁纸解码超时，请换一个文件'), 20000);
      function finish(message, thumb) {
        clearTimeout(timeout);
        media.onload = media.onerror = media.onloadeddata = media.onseeked = null;
        media.removeAttribute('src');
        if (video) media.load();
        URL.revokeObjectURL(url);
        if (message) reject(new StoreError(message));
        else resolve(thumb);
      }
      function draw() {
        const w = video ? media.videoWidth : media.naturalWidth;
        const h = video ? media.videoHeight : media.naturalHeight;
        if (!w || !h || Math.max(w, h) > 16384 || w * h > 48000000) return finish('壁纸尺寸无效或过大');
        try {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 256 / w, 160 / h);
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          canvas.getContext('2d').drawImage(media, 0, 0, canvas.width, canvas.height);
          const thumb = canvas.toDataURL('image/webp', 0.75);
          if (!thumb.startsWith('data:image/')) return finish('无法生成壁纸缩略图');
          finish(null, thumb);
        } catch (_) { finish('无法生成壁纸缩略图'); }
      }
      media.onerror = () => finish(video ? '无法解码视频，请选择 H.264 MP4 或 WebM' : '无法解码图片');
      if (video) {
        media.muted = true;
        media.playsInline = true;
        media.preload = 'auto';
        media.onloadeddata = () => {
          if (!Number.isFinite(media.duration) || media.duration <= 0.2) return draw();
          media.onseeked = draw;
          media.currentTime = 0.1;
        };
      } else media.onload = draw;
      media.src = url;
    });
  }

  function clean(text) {
    return String(text || '').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  }
  function titleOf(name, video) {
    const base = clean(name).split(/[\\/]/).pop().replace(/\.(?:jpe?g|png|webp|gif|bmp|avif|mp4|webm)$/i, '');
    return Array.from(base).slice(0, maxTitle).join('').trim() || (video ? '视频壁纸' : '图片壁纸');
  }
  async function list() {
    const items = await transact(['items'], 'readonly', async rows => request(rows.getAll()));
    return items.sort((a, b) => b.added - a.added);
  }
  const metadata = id => transact(['items'], 'readonly', async items => request(items.get(id)));
  async function get(id) {
    if (!validId(id)) return null;
    return transact(['items', 'files'], 'readonly', async (items, files) => {
      const item = await request(items.get(id));
      if (!item) return null;
      const file = await request(files.get(id));
      if (!(file instanceof Blob)) throw new StoreError('壁纸原件已丢失，请重新添加');
      return { ...item, file };
    });
  }
  async function rename(id, title) {
    const value = typeof title === 'string' && clean(title);
    if (!value || Array.from(value).length > maxTitle) throw new StoreError('请输入 1 到 80 个字符的壁纸名称');
    if (!validId(id)) throw new StoreError('壁纸不存在');
    return transact(['items'], 'readwrite', async items => {
      const item = await request(items.get(id));
      if (!item) throw new StoreError('壁纸不存在');
      item.title = value;
      items.put(item);
      return item;
    });
  }
  const stores = ['items', 'files', 'stats'];
  async function remove(id) {
    if (!validId(id)) return false;
    return transact(stores, 'readwrite', async (items, files, stats) => {
      const item = await request(items.get(id));
      if (!item) return false;
      const usage = await request(stats.get('usage'));
      items.delete(id);
      files.delete(id);
      usage.count--;
      usage.size -= item.size;
      stats.put(usage, 'usage');
      return true;
    });
  }
  async function save(file, name, expected) {
    if (!(file instanceof Blob) || !file.size) throw new StoreError('请选择有内容的壁纸文件');
    if (file.size > 100 * MiB) throw new StoreError('视频不能超过 100 MiB，图片不能超过 32 MiB');
    const mime = await identify(file);
    if (expected && expected !== mime) throw new StoreError('文件后缀与实际格式不符');
    const video = mime.startsWith('video/');
    if (!video && file.size > 32 * MiB) throw new StoreError('图片不能超过 32 MiB');
    const id = await fingerprint(file);
    const existing = await metadata(id);
    if (existing) return { ...existing, duplicate: true };
    const blob = file.slice(0, file.size, mime);
    const thumb = await thumbnail(blob, video);
    return transact(stores, 'readwrite', async (items, files, stats) => {
      // A second QQ window might have imported the file during decoding.
      const other = await request(items.get(id));
      if (other) return { ...other, duplicate: true };
      const usage = await request(stats.get('usage')) || { count: 0, size: 0, last: 0 };
      if (usage.count >= maxEntries || usage.size + file.size > maxBytes)
        throw new StoreError('壁纸库最多保存 500 项，共 2 GiB，请先移除部分壁纸');
      const added = Math.max(Date.now(), usage.last + 1);
      const item = { id, title: titleOf(name, video), type: video ? 'video' : 'image', added, size: file.size, thumb };
      items.add(item);
      files.add(blob, id);
      stats.put({ count: usage.count + 1, size: usage.size + file.size, last: added }, 'usage');
      return { ...item, duplicate: false };
    });
  }

  // Keep multi-select imports sequential. A failed file must not block the rest.
  let queue = Promise.resolve();
  function enqueue(work) {
    const task = queue.then(work).catch(e => {
      if (e instanceof StoreError) throw e;
      throw new StoreError('读取壁纸失败，请确认文件可用');
    });
    queue = task.catch(() => {});
    return task;
  }
  function add(file) {
    return enqueue(() => {
      const extension = file?.name?.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
      if (!(file instanceof File) || !Object.hasOwn(formats, extension))
        throw new StoreError('请选择 JPG、PNG、WebP、BMP、AVIF、GIF、MP4 或 WebM 文件');
      return save(file, file.name, formats[extension]);
    });
  }
  function captureCurrent(state) {
    return enqueue(async () => {
      // The active image may be a resized JPEG copy of a library original.
      // Keep the original's identity when saving it back to the same library.
      if (typeof state?.mediaKey === 'string' && state.mediaKey.startsWith('local:')) {
        const id = state.mediaKey.slice(6);
        const existing = validId(id) && await metadata(id);
        if (existing) return { ...existing, duplicate: true };
      }
      if (state?.kind === 'video') {
        const video = await window.LiuliVideoWallpaper?.readBlob(state.videoId);
        if (!video) throw new StoreError('当前视频不可用，请重新选择');
        const mime = await identify(video);
        if (!mime.startsWith('video/')) throw new StoreError('当前视频格式无效');
        return save(video, state.name, mime);
      }
      const src = state?.src;
      const prefix = typeof src === 'string' && /^data:(image\/(?:jpe?g|png|webp|bmp|avif|gif));base64,/i.exec(src);
      if (!prefix) throw new StoreError('当前没有可收藏的本地壁纸');
      if (src.length - prefix[0].length > 4 * Math.ceil(32 * MiB / 3)) throw new StoreError('图片不能超过 32 MiB');
      const data = src.slice(prefix[0].length);
      const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(data) : Uint8Array.from(atob(data), c => c.charCodeAt(0));
      return save(new Blob([bytes]), state.name, prefix[1].toLowerCase().replace('image/jpg', 'image/jpeg'));
    });
  }
  window.LiuliWallpaperStore = Object.freeze({ list, get, add, remove, rename, captureCurrent });
})();
