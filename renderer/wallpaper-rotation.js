// One timer per origin. Only an active QQ main window may own it. A settings
// window may still perform a one-off selection or start automatic rotation.
(() => {
  'use strict';
  window.LiuliWallpaperRotation?.dispose?.();
  const KEY = 'liuli-wallpaper-rotation';
  const isKey = key => typeof key === 'string' && /^(?:local|we):[a-f0-9]{64}$/.test(key);
  const validPeriod = n => Number.isInteger(n) && n >= 1 && n <= 10080;
  const validOrder = value => value === 'sequence' || value === 'shuffle';
  const keys = rows => Array.isArray(rows) ? rows.filter(isKey) : [];
  const defaults = () => ({
    id: '', source: 'local', order: 'sequence', minutes: 30, auto: false,
    current: '', history: [], remaining: [], lastAttempt: 0, status: ''
  });
  function read() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY));
      if (!data || typeof data.id !== 'string' || typeof data.source !== 'string' ||
          !validOrder(data.order) || !validPeriod(data.minutes) || !Number.isFinite(data.lastAttempt))
        return defaults();
      let status = ['ok', 'error', 'empty', 'busy'].includes(data.status) ? data.status : '';
      if (status === 'busy' && Date.now() - data.lastAttempt > 120000) status = 'error';
      return {
        id: data.id, source: data.source, order: data.order, minutes: data.minutes, auto: data.auto === true,
        current: isKey(data.current) ? data.current : '', history: keys(data.history).slice(-256),
        remaining: keys(data.remaining), lastAttempt: data.lastAttempt, status
      };
    } catch { return defaults(); }
  }
  let previous;
  function create({ apply, beforeChoose, revision }) {
    previous?.dispose();
    const lists = window.LiuliWallpaperLists;
    const events = new AbortController(), { signal } = events;
    const listeners = new Set();
    let active = null, timer, clock, owner = false, asleep = false;
    const scope = () => document.body?.dataset.liuliScope;
    const canApply = () => !signal.aborted && !asleep && ['main', 'setting'].includes(scope());
    const canRun = () => canApply() && scope() === 'main' && !document.hidden;
    const items = (id, data = lists.read()) => id === 'favorites' ? data.favorites : data.lists.find(row => row.id === id)?.items;
    function notify(cfg) {
      for (const fn of listeners) {
        try { fn(cfg); } catch { /* Rendering must not interfere with the scheduler. */ }
      }
    }
    function save(cfg) {
      try { localStorage.setItem(KEY, JSON.stringify(cfg)); }
      catch {
        active = null;
        stopClock();
        notify({ ...read(), status: 'error' });
        return false;
      }
      sync();
      return true;
    }
    function stopClock() {
      clearTimeout(timer);
      clock?.abort();
      clock = null;
      owner = false;
    }
    function arm() {
      clearTimeout(timer);
      const cfg = read();
      if (!owner || !canRun() || !cfg.auto || active) return;
      const period = cfg.minutes * 60000;
      // A transfer started elsewhere may be waiting on a large video.
      const interval = cfg.status === 'busy' ? Math.max(period, 120000) : period;
      const delay = Math.max(0, Math.min(interval, cfg.lastAttempt + interval - Date.now()));
      timer = setTimeout(() => {
        if (!owner || !canRun() || active) return;
        const latest = read();
        if (!latest.auto || latest.id !== cfg.id) return sync();
        play(latest, { automatic: true });
      }, delay);
    }
    function startClock() {
      if (clock) return arm();
      const controller = clock = new AbortController();
      const start = () => {
        if (controller.signal.aborted) return;
        owner = true;
        arm();
        return new Promise(resolve => controller.signal.addEventListener('abort', resolve, { once: true }));
      };
      if (navigator.locks) {
        navigator.locks.request(KEY, { signal: controller.signal }, start)
          .catch(() => { if (!controller.signal.aborted) start(); });
      } else start();
    }
    function sync() {
      const cfg = read();
      if (active && active.id !== cfg.id) active = null;
      if (active && (!canApply() || (active.automatic && !canRun()))) {
        active = null;
        return save({ ...cfg, id: crypto.randomUUID(), status: '' });
      }
      if (!cfg.auto || !canRun()) stopClock();
      else startClock();
      notify(cfg);
    }

    function pause() {
      if (signal.aborted) return;
      const cfg = read();
      active = null;
      if (cfg.auto || cfg.status || clock) save({ ...cfg, auto: false, status: '', id: crypto.randomUUID() });
    }
    function onLists(data) {
      if (signal.aborted) return;
      const cfg = read();
      if (cfg.source === 'local') return;
      const line = items(cfg.source, data);
      if (!line || (!line.length && (cfg.auto || cfg.status === 'busy'))) {
        active = null;
        save({ ...cfg, id: crypto.randomUUID(), source: line ? cfg.source : 'local',
          auto: false, current: '', history: [], remaining: [], status: 'empty' });
      } else if (active?.key && active.member && !line.includes(active.key)) pause();
      else notify(cfg);
    }
    async function play(cfg, { direction = 1, key = '', automatic = false } = {}) {
      if (!canApply() || (automatic && (!canRun() || active || read().id !== cfg.id))) return false;
      const op = { id: crypto.randomUUID(), rev: revision(), automatic };
      active = op;
      cfg = { ...cfg, id: op.id, lastAttempt: Date.now(), status: 'busy' };
      const owned = () => active === op && !signal.aborted && read().id === op.id;
      const valid = () => owned() && canApply() && (!automatic || canRun()) && revision() === op.rev;
      const finish = (status, patch) => {
        if (!owned()) return false;
        active = null;
        return save({ ...cfg, ...patch, status }) && status === 'ok';
      };
      if (!save(cfg)) return false;
      try {
        if (!automatic) beforeChoose?.();
        const line = cfg.source === 'local'
          ? (await window.LiuliWallpaperStore.list()).map(row => 'local:' + row.id).filter(isKey)
          : items(cfg.source) || [];
        if (!valid()) return finish('', { auto: false });
        if (!line.length && !key) return finish('empty', { auto: false, history: [], remaining: [] });
        if (key && !line.includes(key)) {
          cfg = { ...cfg, auto: false, history: [], remaining: [] };
          if (!save(cfg)) return false;
        }
        const candidates = new Set(line);
        const attempts = key || !automatic ? 1 : Math.min(3, candidates.size);
        for (let i = 0; i < attempts && valid(); i++) {
          const next = key ? {
            key, history: line.includes(cfg.current) && line.includes(key) && key !== cfg.current
              ? [...cfg.history, cfg.current].slice(-256) : cfg.history,
            remaining: cfg.remaining.filter(item => item !== key)
          } : lists.choose([...candidates], { ...cfg, direction });
          if (!next.key || (i && next.key === cfg.current)) break;
          op.key = next.key;
          op.member = candidates.has(next.key);
          let ok = false;
          // A timer or random draw must not run a Workshop project.
          try { ok = await apply(next.key, valid, !!key && !automatic); }
          catch { /* Automatic rotation may skip missing or unsupported files. */ }
          // A successful apply itself increments the wallpaper revision.
          if (ok) return finish('ok', { current: next.key, history: next.history, remaining: next.remaining });
          if (!valid()) return finish('', { auto: false });
          candidates.delete(next.key);
        }
        return finish('error');
      } catch { return finish('error'); }
    }
    async function set(patch) {
      if (!canApply() || !patch || typeof patch !== 'object') return false;
      const old = read();
      const { source = old.source, minutes = old.minutes, order = old.order, auto = old.auto } = patch;
      if (typeof source !== 'string' || (source !== 'local' && !items(source)) ||
          !validPeriod(minutes) || !validOrder(order) || typeof auto !== 'boolean') return false;
      const cfg = { ...old, source, minutes, order, auto };
      const changed = old.source !== source;
      if (changed) cfg.current = '';
      if (changed || old.order !== order) { cfg.history = []; cfg.remaining = []; }
      if (changed || (auto && !old.auto)) return play(cfg);
      if (old.minutes === minutes && old.order === order && old.auto === auto) return true;
      active = null;
      return save({ ...cfg, lastAttempt: Date.now(), status: '', id: crypto.randomUUID() });
    }
    function subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
    const off = lists.subscribe(onLists);
    window.addEventListener('storage', event => {
      if (event.key === KEY || event.key === null) sync();
    }, { signal });
    window.addEventListener('liuli-scope', sync, { signal });
    document.addEventListener('visibilitychange', sync, { signal });
    window.addEventListener('pagehide', () => { asleep = true; sync(); }, { signal });
    window.addEventListener('pageshow', () => { asleep = false; sync(); }, { signal });
    function dispose() {
      if (signal.aborted) return;
      events.abort();
      stopClock();
      off();
      listeners.clear();
      if (active && active.id === read().id) save({ ...read(), id: crypto.randomUUID(), status: '' });
      active = null;
    }
    previous = {
      read, set, pause, subscribe, dispose,
      step: (direction = 1) => play(read(), { direction }),
      choose: key => isKey(key) ? play(read(), { key }) : Promise.resolve(false)
    };
    onLists(lists.read());
    sync();
    return previous;
  }
  window.LiuliWallpaperRotation = Object.freeze({ create, dispose: () => previous?.dispose() });
})();
