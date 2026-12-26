// The video owns its own pause decisions. QQ's message media/animations
// keep their independent background performance settings.
(() => {
  'use strict';
  window.LiuliPlayback?.dispose();
  const KEY = 'liuli-video-playback';
  const policy = window.LiuliPlaybackPolicy;
  const listeners = new AbortController();
  const signal = listeners.signal;
  const subscribers = new Set();
  let config = read(), active = false, sample = null, sequence = 0;
  let channel, pending, latest = null;
  function read() {
    try { return policy.normalize(JSON.parse(localStorage.getItem(KEY))); }
    catch { return policy.normalize(); }
  }
  function decision() {
    const foreground = document.hasFocus() && document.visibilityState !== 'hidden';
    return policy.decide(config, {
      ...sample,
      hidden: sample?.hidden ?? document.hidden,
      external: !foreground && (sample?.external ?? true)
    });
  }
  function status() {
    return { active, ...decision(), degraded: sample?.available === false,
      audioUnavailable: sample?.audioAvailable === false,
      displayUnavailable: sample?.displayAvailable === false };
  }
  function watch() {
    sample = null;
    const id = ++sequence;
    clearTimeout(pending);
    if (!active) {
      window.LiuliHost?.playbackWatch?.({active:false});
      return;
    }
    const rules = config.rules;
    const anyMonitor = [config.focus, config.maximized, config.fullscreen].includes('monitor');
    const audio = config.audio !== 'play' || rules.some(rule => rule.when === 'audio');
    const checkWindow = anyMonitor || config.maximized !== config.focus || config.fullscreen !== config.focus ||
      rules.some(rule => rule.when !== 'audio');
    const opts = { active:true, id, audio, window:checkWindow, display:config.sleep !== 'play',
      apps:[...new Set(rules.map(rule => rule.app))] };
    pending = setTimeout(() => {
      if (active && id === sequence && !sample) {
        sample = { available:false };
        notify();
      }
    }, 4500);
    window.LiuliHost?.playbackWatch?.(opts);
  }
  function accept(id, state) {
    if (!active || id !== sequence || !state || typeof state !== 'object') return;
    clearTimeout(pending);
    sample = state;
    notify();
  }
  function setActive(value) {
    value = value === true;
    if (value === active || signal.aborted) return;
    active = value;
    watch();
    publish();
  }
  function openChannel() {
    if (typeof BroadcastChannel !== 'function' || channel) return;
    try {
      channel = new BroadcastChannel('liuli-video-state');
      channel.onmessage = ({ data }) => {
        if (data === 'request') {
          if (active) publish();
        } else if (!active && data?.type === 'status' && data.value) {
          latest = data.value;
          for (const listener of subscribers) listener();
        }
      };
    } catch { /* Cross-window status is optional. */ }
  }
  function publish() {
    if (active) openChannel();
    channel?.postMessage({ type:'status', value:status() });
  }
  function notify() {
    for (const listener of subscribers) listener();
    if (active) publish();
  }
  function reload() {
    config = read();
    if (active) watch();
    notify();
  }
  function save(next) {
    try { localStorage.setItem(KEY, JSON.stringify(policy.normalize(next))); }
    catch { throw new Error('播放设置保存失败，请检查本地存储空间'); }
    reload();
  }
  function focusChanged() { if (active) notify(); }
  window.addEventListener('storage', e => {
    if (e.key === KEY || e.key === null) reload();
  }, {signal});
  window.addEventListener('focus', focusChanged, {signal});
  window.addEventListener('blur', focusChanged, {signal});
  document.addEventListener('visibilitychange', focusChanged, {signal});
  const api = {
    read, save, decision, setActive, accept,
    subscribe(callback) {
      subscribers.add(callback);
      return () => subscribers.delete(callback);
    },
    requestStatus() {
      openChannel();
      channel?.postMessage('request');
    },
    status: () => active ? status() : latest,
    dispose() {
      setActive(false);
      listeners.abort();
      clearTimeout(pending);
      subscribers.clear();
      channel?.close();
      if (window.LiuliPlayback === api) delete window.LiuliPlayback;
    }
  };
  window.LiuliPlayback = api;
})();
