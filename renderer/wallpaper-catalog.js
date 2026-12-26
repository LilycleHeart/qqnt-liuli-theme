// One instance per open wallpaper browser. The host owns the file index
// and image decoding; the panel holds only display metadata and small JPEGs.
(() => {
  'use strict';

  const validKey = key => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key);
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const text = value => typeof value === 'string' ? value.slice(0, 192).trim() : '';
  const kinds = ['video', 'image', 'scene', 'web', 'preset'];
  const messages = {
    busy: '正在读取其他壁纸，请稍后重试',
    invalid: '壁纸来源或显示器无效，请重新检测',
    'no-library': '未找到本地壁纸，请检查创意工坊下载',
    'no-playlist': '找不到此播放列表，请重新选择',
    timeout: '读取壁纸列表超时，请重试'
  };
  const readError = code => new Error(Object.hasOwn(messages, code) ? messages[code] : '读取壁纸列表失败，请重试');
  const aborted = () => Object.assign(new Error('已取消读取壁纸列表'), { name: 'AbortError' });
  const host = args => window.LiuliHost.wallpaperEngine(args);

  function create() {
    const prefix = 'catalog-' + crypto.getRandomValues(new Uint32Array(3)).join('-') + '-';
    const requests = new Map(), queue = [], pending = new Map(), cache = new Map();
    const records = new Map();
    let serial = 0, generation = 0, slots = 0, cacheSize = 0, disposed = false;

    // Settle locally even if the host is still finishing a filesystem read.
    function send(args) {
      const id = prefix + ++serial;
      return new Promise((resolve, reject) => {
        requests.set(id, reject);
        try { Promise.resolve(host({ ...args, id })).then(resolve, reject); }
        catch { reject(readError()); }
      }).finally(() => requests.delete(id));
    }

    function cancel() {
      generation++;
      for (const [id, reject] of requests) {
        reject(aborted());
        try { Promise.resolve(host({ action: 'cancel', id })).catch(() => {}); } catch {}
      }
      requests.clear();
      for (const job of pending.values()) job.resolve('');
      pending.clear();
      slots = queue.length = 0;
    }
    function dispose() {
      disposed = true;
      cancel();
      records.clear();
      cache.clear();
      cacheSize = 0;
    }

    async function list({ mode, monitor = 0, playlistId = '', refresh = false } = {}) {
      if (disposed) throw aborted();
      cancel();
      const current = generation;
      records.clear();
      if (!['library', 'playlist'].includes(mode) || !Number.isInteger(monitor) || monitor < 0 || monitor >= 32 ||
          (playlistId !== '' && (mode !== 'playlist' || !validKey(playlistId)))) throw readError('invalid');
      let result;
      try { result = await send({ action: 'list', mode, monitor, playlistId, refresh: refresh === true }); }
      catch {
        if (current !== generation) throw aborted();
        throw readError();
      }
      if (current !== generation || result?.error === 'stale') throw aborted();
      if (result?.error || !Array.isArray(result?.items)) throw readError(result?.error);
      if (refresh) { cache.clear(); cacheSize = 0; }
      for (const row of result.items.slice(0, 5000)) {
        if (!validKey(row?.key) || !kinds.includes(row.kind) || !['preview', 'video', 'image'].includes(row.type) ||
            records.has(row.key)) continue;
        records.set(row.key, {
          key: row.key, title: text(row.title) || '未命名壁纸', kind: row.kind, type: row.type,
          hasPreview: row.hasPreview === true, updated: count(row.updated), size: count(row.size)
        });
      }
      const playlists = [];
      if (Array.isArray(result.playlists)) for (const row of result.playlists.slice(0, 256)) {
        if (validKey(row?.id))
          playlists.push({ id: row.id, title: text(row.title) || '未命名列表', count: count(row.count) });
      }
      return { items: [...records.values()], playlists, count: records.size,
        monitorCount: Math.min(32, count(result.monitorCount)) };
    }

    async function load(job) {
      let url = '';
      try {
        const reply = await send({ action: 'thumbnail', key: job.key });
        const value = reply?.dataUrl;
        if (job.generation !== generation || typeof value !== 'string' || value.length > 256 * 1024 ||
            !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return;
        url = value;
        cache.set(job.version, url);
        cacheSize += url.length;
        while (cache.size > 96 || cacheSize > 4 * 1024 * 1024) {
          const oldest = cache.keys().next().value;
          cacheSize -= cache.get(oldest).length;
          cache.delete(oldest);
        }
      } catch { /* A missing or cancelled thumbnail keeps its placeholder. */ }
      finally {
        job.resolve(url);
        if (job.generation === generation) {
          pending.delete(job.key);
          slots--;
          drain();
        }
      }
    }

    function drain() {
      while (slots < 3 && queue.length) { slots++; void load(queue.shift()); }
    }
    function thumbnail(key) {
      const row = records.get(key);
      if (disposed || !validKey(key) || !row?.hasPreview) return Promise.resolve('');
      if (pending.has(key)) return pending.get(key).promise;
      const version = key + ':' + row.updated + ':' + row.size;
      if (cache.has(version)) {
        const url = cache.get(version);
        cache.delete(version);
        cache.set(version, url);
        return Promise.resolve(url);
      }
      const job = { key, version, generation };
      job.promise = new Promise(resolve => { job.resolve = resolve; });
      pending.set(key, job);
      queue.push(job);
      drain();
      return job.promise;
    }
    return { list, thumbnail, cancel, dispose };
  }
  window.LiuliWallpaperCatalog = { create };
})();
