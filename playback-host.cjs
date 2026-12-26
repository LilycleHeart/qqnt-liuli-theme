'use strict';

// Share a single read-only sensor across actual main windows. Only a main
// window that has an active video can subscribe. Nothing runs for still images.
module.exports = function createHost({ app, screen, powerMonitor, BrowserWindow }, createSensor = require('./playback-sensor.cjs')) {
  const clients = new Map();
  let sensor, latest, locked = false, suspended = false, failed = false;
  const removers = [];
  function listen(list, emitter, event, callback) {
    if (!emitter?.on) return;
    emitter.on(event, callback);
    list.push(() => emitter.removeListener(event, callback));
  }
  function sameDisplay(win, rect) {
    if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return false;
    try {
      const center = { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
      const physical = screen.screenToDipPoint(center);
      return screen.getDisplayNearestPoint(physical).id === screen.getDisplayMatching(win.getBounds()).id;
    } catch { return false; }
  }
  function push(client) {
    const { state, options, token } = client;
    const { window: win, wc } = state;
    if (clients.get(state) !== client || token !== state.token || wc.isDestroyed() || win.isDestroyed()) return;
    const localFocus = win.isFocused() || !!BrowserWindow.getFocusedWindow?.();
    const external = !localFocus && (!options.window || (latest?.external ?? true));
    const appNames = options.apps;
    const sample = {
      external, hidden: win.isMinimized() || !win.isVisible(),
      maximized: external && options.window && latest?.maximized === true,
      fullscreen: external && options.window && latest?.fullscreen === true,
      sameMonitor: external && options.window && sameDisplay(win, latest?.monitor),
      app: external && options.window && appNames.includes(latest?.app) ? latest.app : '',
      sleeping: locked || suspended || latest?.sleeping === true,
      audio: options.audio && latest?.audio === true,
      audioApps: options.audio ? (latest?.audioApps || []).filter(name => appNames.includes(name)) : [],
      otherAudio: options.audio && (latest?.otherAudio === true ||
        !!latest?.audioApps?.some(name => !appNames.includes(name))),
      available: !failed && latest?.available !== false,
      audioAvailable: latest?.audioAvailable !== false,
      displayAvailable: latest?.displayAvailable !== false
    };
    const message = JSON.stringify([client.id, sample]);
    if (client.last === message) return;
    client.last = message;
    wc.executeJavaScript('window.LiuliPlayback?.accept(...' + message + ')').catch(() => {
      if (client.last === message) client.last = '';
    });
  }
  function broadcast() { for (const client of clients.values()) push(client); }
  function configure() {
    const active = [...clients.values()].map(c => c.options);
    const options = {
      audio: active.some(o => o.audio),
      window: active.some(o => o.window),
      display: active.some(o => o.display),
      apps: [...new Set(active.flatMap(o => o.apps))].slice(0, 32)
    };
    if (!options.audio && !options.window && !options.display) {
      sensor?.dispose();
      sensor = latest = null;
      failed = false;
      broadcast();
      return;
    }
    try {
      sensor ??= createSensor({
        onSample(value) { latest = value; failed = false; broadcast(); },
        onError() { latest = null; failed = true; broadcast(); }
      });
      sensor.update(options);
    } catch {
      sensor?.dispose();
      sensor = latest = null;
      failed = true;
    }
    broadcast();
  }
  function forget(state) {
    const client = clients.get(state);
    if (!client) return;
    clients.delete(state);
    for (const off of client.off) off();
    if (!clients.size) {
      for (const off of removers.splice(0)) off();
      locked = suspended = false;
    }
    configure();
  }
  function close() {
    for (const state of [...clients.keys()]) forget(state);
  }
  function watch(state, args) {
    if (!state?.window || !state.token || !Number.isSafeInteger(args?.id) || args.id < 1 ||
        !Array.isArray(args.apps) || args.apps.length > 32 || args.apps.some(name =>
          typeof name !== 'string' || name.length > 255 || !/^([^<>:"/\\|?*\x00-\x1f]+)\.exe$/i.test(name))) return;
    let client = clients.get(state);
    if (!client) {
      if (!clients.size) {
        listen(removers, app, 'before-quit', close);
        // The main window can remain blurred while QQ settings hands focus
        // to a different program. Re-evaluate after Electron commits focus.
        const focusChanged = () => queueMicrotask(broadcast);
        listen(removers, app, 'browser-window-focus', focusChanged);
        listen(removers, app, 'browser-window-blur', focusChanged);
        listen(removers, powerMonitor, 'lock-screen', () => { locked = true; broadcast(); });
        listen(removers, powerMonitor, 'unlock-screen', () => { locked = false; broadcast(); });
        listen(removers, powerMonitor, 'suspend', () => { suspended = true; broadcast(); });
        listen(removers, powerMonitor, 'resume', () => { suspended = false; broadcast(); });
        for (const type of ['display-added','display-removed','display-metrics-changed'])
          listen(removers, screen, type, broadcast);
      }
      client = { state, off: [] };
      clients.set(state, client);
      const refresh = () => push(client);
      for (const type of ['move','resize','focus','blur','show','hide','minimize','restore'])
        listen(client.off, state.window, type, refresh);
      listen(client.off, state.wc, 'render-process-gone', () => forget(state));
    }
    client.token = state.token;
    client.id = args.id;
    client.last = '';
    client.options = {
      window: args.window === true, audio: args.audio === true,
      display: args.display === true, apps: args.apps.map(a => a.toLowerCase())
    };
    configure();
  }
  return { watch, forget, close };
};
