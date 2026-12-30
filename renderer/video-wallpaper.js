/* 本地视频壁纸：Blob 放 IndexedDB，localStorage 只放 id 和首帧。
 * 不把大视频编码进 localStorage，也不向页面开放任意文件路径能力。 */
(() => {
  'use strict';
  window.LiuliVideoWallpaper?.dispose?.();
  const DB_NAME = 'liuli-wallpaper-media';
  const STORE = 'videos';
  const LIMIT = 100 * 1024 * 1024;
  const SCROLL_IDLE_MS = 220;
  const DECODER_RECHECK_MS = 1200;
  const CONTENT_SCROLLERS = '.recent-contact, .recent-contact .q-scroll-view, ' +
    '.chat-msg-area, .chat-msg-area :is(#ml-root, .ml-root, .chat-msg-area__vlist, .ml-list, .q-scroll-view)';
  const listeners = new AbortController();
  const { signal } = listeners;
  const policy = window.LiuliPlayback;
  const engine = window.LiuliWeLive;
  let live = null;
  let watching = false;
  let layer = null;
  let objectUrl = '';
  let source = null;
  let current = null;
  let pageSuspended = false;
  let scrollPausedUntil = 0;
  let scrollTimer = 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  function database() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onerror = () => reject(req.error || new Error('无法打开视频存储'));
      req.onsuccess = () => resolve(req.result);
    });
  }
  async function transact(mode, action) {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        let result;
        const req = action(tx.objectStore(STORE));
        req.onsuccess = () => { result = req.result; };
        tx.oncomplete = () => resolve(result);
        tx.onabort = tx.onerror = () => reject(tx.error || req.error || new Error('视频存储失败'));
      });
    } finally { db.close(); }
  }

  function firstFrame(file) {
    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      const url = URL.createObjectURL(file);
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      let finished = false;
      const timer = setTimeout(() => finish(new Error('视频解码超时，请换一个较短的视频')), 20000);
      function finish(error, value) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        video.onloadeddata = video.onseeked = video.onerror = null;
        video.pause();
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(url);
        error ? reject(error) : resolve(value);
      }
      function capture() {
        try {
          if (!video.videoWidth || !video.videoHeight) throw new Error('视频没有有效画面');
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 1280 / video.videoWidth);
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const context = canvas.getContext('2d');
          if (!context) throw new Error('无法创建视频首帧画布');
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const width = video.videoWidth;
          const height = video.videoHeight;
          finish(null, { poster: canvas.toDataURL('image/jpeg', 0.82), width, height });
        } catch (error) { finish(error); }
      }
      video.onerror = () => finish(new Error('无法解码视频，请使用 H.264 MP4 或 WebM'));
      video.onloadeddata = () => {
        // 跳过容器的全黑起始帧，短视频则直接取已解码的帧。
        if (Number.isFinite(video.duration) && video.duration > 0.2) {
          video.onseeked = capture;
          video.currentTime = Math.min(0.1, video.duration / 2);
        } else capture();
      };
      video.src = url;
    });
  }
  async function importFile(file) {
    if (!(file instanceof Blob) || !file.size) throw new Error('请选择有效的视频文件');
    if (file.size > LIMIT) throw new Error('视频不能超过 100 MB');
    if (!/^video\/(mp4|webm)$/i.test(file.type) && !/\.(mp4|webm)$/i.test(file.name || '')) {
      throw new Error('仅支持 MP4 和 WebM 视频');
    }
    const frame = await firstFrame(file);
    const id = crypto.randomUUID();
    await transact('readwrite', store => store.put(file, id));
    return { id, ...frame, name: String(file.name || '本地视频') };
  }
  async function remove(id) {
    if (typeof id !== 'string' || !id) return;
    await transact('readwrite', store => store.delete(id));
  }
  async function readBlob(id) {
    if (typeof id !== 'string' || !id) return null;
    const blob = await transact('readonly', store => store.get(id));
    return blob instanceof Blob ? blob : null;
  }
  async function clearAll() {
    clear();
    await transact('readwrite', store => store.clear());
  }
  function watch(enabled) {
    if (watching === enabled) return;
    watching = enabled;
    policy?.setActive(enabled);
  }
  function clear() {
    current = null;
    live = null;
    watch(false);
    unload();
    engine?.report('idle');
  }
  function unload() {
    cancelDecoderCheck();
    source?.connection?.stop();
    source = null;
    clearScrollPause();
    if (layer) {
      document.removeEventListener('scroll', onContentScroll, true);
      layer.pause();
      layer.removeAttribute('src');
      layer.load();
      const host = layer.parentElement;
      layer.remove();
      if (host && host.id === 'liuli-video-layer') host.remove();
      layer = null;
      document.body.removeAttribute('data-liuli-video-wallpaper');
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = '';
  }
  function clearScrollPause() {
    clearTimeout(scrollTimer);
    scrollTimer = 0;
    scrollPausedUntil = 0;
  }
  function eligible() {
    return !signal.aborted && !pageSuspended && !reduced.matches &&
      document.body.dataset.liuliScope === 'main' && document.body.dataset.liuliSuspended !== '1' &&
      ((current?.kind === 'video' && !!current.videoId) || !!live);
  }
  function decision() {
    return policy?.decision() ?? {
      action: document.hidden || window.__liuliBackgroundPerformance?.suspended ? 'pause' : 'play',
      scroll: true
    };
  }
  function cancelDecoderCheck() {
    if (!source?.timer) return;
    clearTimeout(source.timer);
    source.timer = 0;
  }
  function bufferedAt(video, time) {
    const ranges = video.buffered;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= time && time < ranges.end(i)) return true;
    }
    return false;
  }
  // A local Blob can get stuck at HAVE_CURRENT_DATA after a scroll pause.
  // Only inspect a reported interruption, never poll healthy playback.
  function checkDecoder(video) {
    const request = source;
    if (layer !== video || !request?.played || request.timer || video.ended) return;
    const failed = video.error?.code === MediaError.MEDIA_ERR_DECODE;
    if (failed ? request.reloaded : video.error || video.paused || video.seeking ||
        video.readyState !== HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const time = video.currentTime;
    if (!failed && (request.lastSeek === time || !bufferedAt(video, time))) return;
    request.timer = setTimeout(() => {
      request.timer = 0;
      if (source !== request || layer !== video || !eligible() || decision().action !== 'play' ||
          scrollPausedUntil > performance.now() || video.ended) return;
      if (failed) {
        // A GPU process restart invalidates an existing decoder. Retry the
        // same Blob once, after which the poster remains the fallback.
        if (video.error?.code !== MediaError.MEDIA_ERR_DECODE) return;
        request.reloaded = true;
        video.load();
        updateFit();
      } else {
        if (video.paused || video.error || video.seeking || video.currentTime !== time ||
            video.readyState !== HTMLMediaElement.HAVE_CURRENT_DATA || !bufferedAt(video, time)) return;
        request.lastSeek = time;
      }
      if (Number.isFinite(time)) video.currentTime = time;
      if (failed) syncPlayback();
    }, DECODER_RECHECK_MS);
  }
  function playback(rule) {
    if (!rule.scroll && scrollPausedUntil) clearScrollPause();
    if (rule.action !== 'play') {
      cancelDecoderCheck();
      if (!layer.paused) layer.pause();
      return;
    }
    if (scrollPausedUntil > performance.now()) return;
    if (scrollPausedUntil) clearScrollPause();
    if (!layer.error && layer.paused) {
      layer.play().catch(() => { /* 自动播放被拒绝时保留首帧，用户操作后重试。 */ });
    }
    if (!live && (layer.error || layer.readyState === HTMLMediaElement.HAVE_CURRENT_DATA)) checkDecoder(layer);
  }
  function onContentScroll(event) {
    if (!event.isTrusted || !event.target.matches?.(CONTENT_SCROLLERS) || !eligible()) return;
    const rule = decision();
    if (!rule.scroll || rule.action !== 'play') return;
    if (!scrollPausedUntil && layer.paused) return;
    scrollPausedUntil = performance.now() + SCROLL_IDLE_MS;
    cancelDecoderCheck();
    if (!layer.paused) layer.pause();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      clearScrollPause();
      syncPlayback();
    }, SCROLL_IDLE_MS);
  }
  function updateFit() {
    const fit = current.fit === 'stretch' ? 'fill' : current.fit === 'contain' ? 'contain' : 'cover';
    if (layer.style.objectFit !== fit) layer.style.objectFit = fit;
    if (live) return; // The native player owns the source clock.
    const speed = Number.isFinite(current.speed) && current.speed >= 0.5 && current.speed <= 2 ? current.speed : 1;
    if (layer.defaultPlaybackRate !== speed) layer.defaultPlaybackRate = speed;
    if (layer.playbackRate !== speed) layer.playbackRate = speed;
  }
  async function reconcile(explicit = false) {
    const enabled = eligible();
    const id = live?.id || current?.videoId;
    if (source && source.id !== id) unload();
    if (!live) engine?.report('idle');
    if (!enabled || (live && document.hidden)) {
      watch(false);
      if (live) engine.report('paused');
      return unload();
    }
    if (source?.failed && !explicit) return;
    watch(true);
    const rule = decision();
    if (live && rule.action !== 'play') {
      // Release the external renderer as well as the stream while hidden,
      // sleeping, or paused by a desktop application rule.
      engine.report('paused');
      return unload();
    }
    if (rule.action === 'stop') {
      // Keep listening for the resume condition. An in-flight read checks
      // the latest rule on completion, so a quick resume can share it.
      if (layer || (source && !source.pending)) unload();
      return;
    }
    if (layer) {
      updateFit();
      playback(rule);
      return;
    }
    // No first-frame decode while paused. Only a new apply may retry a failed
    // read, never each pointer event or background-policy notification.
    if (policy && rule.action === 'pause') return;
    if (source?.pending) return explicit ? source.pending : undefined;
    if (source?.connection || (source && !explicit)) return;
    if (source?.failed) unload();
    const request = source = { id };
    request.pending = mount(request);
    try { await request.pending; } finally { request.pending = null; }
  }
  async function mount(request) {
    const blob = live ? null : await readBlob(request.id);
    if (request !== source) return;
    const rule = decision();
    if (!eligible() || rule.action === 'stop') return unload();
    if (!live && !blob) throw new Error('视频文件已丢失，请重新选择壁纸');
    const app = document.getElementById('app');
    if (!app) return;
    const host = document.createElement('div');
    host.id = 'liuli-video-layer';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:absolute;inset:0;z-index:0;pointer-events:none;overflow:hidden;';
    const video = document.createElement('video');
    video.id = 'liuli-video-wallpaper';
    video.setAttribute('aria-hidden', 'true');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    function attach() {
      layer = video;
      updateFit();
      host.appendChild(video);
      app.prepend(host);
      document.addEventListener('scroll', onContentScroll, { capture: true, passive: true, signal });
      playback(decision());
    }
    if (live) {
      request.connection = engine.connect(live, video, () => {
        if (source !== request) return;
        if (!eligible() || document.hidden || decision().action !== 'play') return unload();
        attach();
        document.body.setAttribute('data-liuli-video-wallpaper', '');
      }, reason => {
        if (source !== request) return;
        unload();
        watch(false);
        engine.report(reason);
        const failed = source = { id:request.id, failed:true };
        if (live.mode === 'auto' && (reason === 'offline' || reason === 'disconnected')) {
          failed.timer = setTimeout(() => {
            if (source === failed) reconcile(true).catch(console.warn);
          }, 60000);
        }
      });
      return;
    }
    video.loop = true;
    video.preload = 'auto';
    video.poster = current.src || '';
    objectUrl = URL.createObjectURL(blob);
    video.src = objectUrl;
    // 播放失败仍用现有的图片壁纸层作为首帧兜底，不留下空白。
    video.addEventListener('playing', () => {
      if (layer !== video) return;
      request.played = true;
      cancelDecoderCheck();
      document.body.setAttribute('data-liuli-video-wallpaper', '');
    });
    video.addEventListener('waiting', () => checkDecoder(video));
    video.addEventListener('error', () => {
      if (layer !== video) return;
      document.body.removeAttribute('data-liuli-video-wallpaper');
      cancelDecoderCheck();
      checkDecoder(video);
    });
    attach();
  }
  function apply(state) {
    if (signal.aborted) return Promise.resolve();
    current = state;
    live = engine?.source(state);
    return reconcile(true);
  }
  function syncPlayback() {
    if ((current?.kind === 'video' || live) && !signal.aborted) reconcile().catch(console.warn);
  }
  const release = policy?.subscribe(syncPlayback);
  document.addEventListener('visibilitychange', syncPlayback, { signal });
  document.addEventListener('pointerdown', syncPlayback, { passive: true, signal });
  reduced.addEventListener('change', syncPlayback, { signal });
  window.addEventListener('liuli-scope', syncPlayback, { signal });
  window.addEventListener('liuli-we-render', () => apply(current).catch(console.warn), { signal });
  window.addEventListener('pagehide', () => {
    pageSuspended = true;
    syncPlayback();
  }, { signal });
  // BFCache 会保留 JS 和当前配置，但 pagehide 已释放 Blob URL；恢复时要重建媒体层。
  window.addEventListener('pageshow', () => {
    pageSuspended = false;
    syncPlayback();
  }, { signal });
  const api = {
    importFile, readBlob, remove, clearAll, apply,
    ownsVideo: video => layer === video,
    syncPlayback, clear,
    dispose() {
      if (signal.aborted) return;
      listeners.abort();
      release?.();
      clear();
      if (window.LiuliVideoWallpaper === api) delete window.LiuliVideoWallpaper;
    }
  };
  window.LiuliVideoWallpaper = api;
})();
