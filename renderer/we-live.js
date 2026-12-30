// A local, video-only stream from a single authenticated Wallpaper Engine
// pop-out. No display enumeration, screen fallback or page/iframe embedding.
(() => {
  'use strict';
  window.LiuliWeLive?.dispose?.();
  const KEY = 'liuli-dsh-we-render';
  const modes = ['preview', 'auto', 'native'];
  const listeners = new AbortController();
  const { signal } = listeners;
  const host = args => window.LiuliHost.wallpaperEngine(args);
  const validKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const isMain = () => document.body?.dataset.liuliScope === 'main';
  let channel, status = 'idle';
  function mode() {
    try {
      const value = localStorage.getItem(KEY);
      if (modes.includes(value)) return value;
    } catch {}
    return 'preview';
  }
  function notify() { window.dispatchEvent(new Event('liuli-we-status')); }
  function report(value) {
    if (signal.aborted || !isMain() || status === value) return;
    status = value;
    openChannel();
    channel?.postMessage(status);
    notify();
  }
  function refresh() {
    if (mode() !== 'preview') openChannel();
    window.dispatchEvent(new Event('liuli-we-render'));
    notify();
  }
  function save(value) {
    if (!modes.includes(value)) return false;
    try { localStorage.setItem(KEY, value); } catch { return false; }
    refresh();
    return true;
  }
  function source(state) {
    if (state?.kind !== 'image' || !state.src || !['web', 'scene'].includes(state.weKind) ||
        !validKey(state.weVersion) || !/^we:[a-f0-9]{64}$/.test(state.mediaKey)) return null;
    const rendering = mode();
    return rendering === 'preview' ? null : {
      id:state.mediaKey + ':' + state.weVersion + ':' + rendering,
      projectKey:state.mediaKey.slice(3), version:state.weVersion, mode:rendering
    };
  }

  // The caller owns the DOM and playback policy. A cancelled handshake must
  // dispose even a stream returned after a switch, timeout or pagehide.
  function connect(choice, video, onReady, onFailure) {
    const id = crypto.randomUUID();
    const controller = new AbortController();
    const opts = { signal:controller.signal };
    let stream, frame, guard, pulse, lastTotal, pending = false;
    const stopped = () => controller.signal.aborted;
    function stop() {
      if (stopped()) return;
      controller.abort();
      clearTimeout(guard);
      clearInterval(pulse);
      if (frame != null) video.cancelVideoFrameCallback(frame);
      stream?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
      host({ action:'live-stop', id }).catch(() => {});
    }
    function fail(reason = 'failed') {
      if (stopped()) return;
      stop();
      onFailure(reason);
    }
    async function heartbeat() {
      if (pending || stopped()) return;
      pending = true;
      try {
        const result = await host({ action:'live-keep', id });
        if (stopped()) return;
        if (!result?.alive || stream?.getVideoTracks()[0]?.readyState === 'ended') return fail('disconnected');
        if (video.error) return fail();
        // Chromium can keep an ended capture's last frame visible.
        const total = video.getVideoPlaybackQuality().totalVideoFrames;
        if (stream && !video.paused && lastTotal != null && lastTotal === total) return fail();
        lastTotal = video.paused ? null : total;
      } catch { fail(); } finally { pending = false; }
    }
    async function start() {
      report('loading');
      guard = setTimeout(() => fail(), 14000);
      const reply = await host({ action:'live-open', id, mode:choice.mode,
        projectKey:choice.projectKey, version:choice.version });
      if (stopped()) return;
      if (!Number.isSafeInteger(reply?.handle) || reply.handle < 1 || reply.handle > 0xffffffff)
        return fail(reply?.error === 'offline' ? 'offline' : 'failed');
      const device = 'window:' + reply.handle + ':0';
      clearTimeout(guard);
      guard = setTimeout(() => fail(), 7000);
      const result = await navigator.mediaDevices.getUserMedia({
        audio:false, video:{ mandatory:{ chromeMediaSource:'desktop', chromeMediaSourceId:device,
          maxWidth:reply.width, maxHeight:reply.height, maxFrameRate:reply.fps } }
      });
      const track = result.getVideoTracks()[0];
      const settings = track?.getSettings();
      if (stopped() || result.getTracks().length !== 1 || !track ||
          settings.deviceId !== device || (settings.displaySurface && settings.displaySurface !== 'window')) {
        result.getTracks().forEach(t => t.stop());
        return fail();
      }
      stream = result;
      track.addEventListener('ended', () => fail('disconnected'), opts);
      video.addEventListener('error', () => fail(), opts);
      video.srcObject = stream;
      pulse = setInterval(heartbeat, 4000);
      // Some web projects start with black frames. Keep the saved preview
      // until the first nonblank frame. Never read pixels on the steady path.
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 9;
      const ctx = canvas.getContext('2d', { willReadFrequently:true });
      const probe = () => {
        if (stopped()) return;
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          if (!pixels.some((v, i) => i % 4 !== 3 && v > 5)) {
            frame = video.requestVideoFrameCallback(probe);
            return;
          }
          clearTimeout(guard);
          frame = null;
          report('playing');
          onReady();
        } catch { fail(); }
      };
      frame = video.requestVideoFrameCallback(probe);
      await video.play();
    }
    start().catch(() => fail());
    return { stop };
  }

  // Settings and the main window share only a playback status, no identifiers.
  function openChannel() {
    if (channel || !['main','setting'].includes(document.body?.dataset.liuliScope)) return;
    try {
      channel = new BroadcastChannel('liuli-we-playback');
      channel.onmessage = ({ data }) => {
        if (isMain()) {
          if (data === 'query') channel.postMessage(status);
        } else if (['playing','loading','paused','idle','failed','offline','disconnected'].includes(data)) {
          status = data;
          notify();
        }
      };
      if (!isMain()) channel.postMessage('query');
    } catch { /* The main window can play without a settings indicator. */ }
  }
  window.addEventListener('storage', event => {
    if (event.key === KEY || event.key === null) refresh();
  }, { signal });
  window.LiuliWeLive = Object.freeze({
    mode, save, source, connect, report, status() { openChannel(); return status; },
    dispose() { listeners.abort(); channel?.close(); }
  });
})();
