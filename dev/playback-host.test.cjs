'use strict';

// Run the actual loader, console bridge, rule controller and video ownership
// code. Synthetic Electron events only: no desktop, helper process or QQ data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const createHost = require('../playback-host.cjs');
const read = name => readFileSync(path.join(__dirname, '..', name), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const boot = new AsyncFunction('process', 'globalThis', 'snowlora', read('load.js'));
const renderer = ['host', 'playback-policy', 'playback', 'video-wallpaper']
  .map(name => read('renderer/' + name + '.js')).join('\n') + '\nwindow.SnowLoraLiuli = { ready: true };';
const shell = 'app://./renderer/index.html';
const main = shell + '#/main/message';
const KEY = 'liuli-video-playback';
const tick = () => new Promise(resolve => setImmediate(resolve));
const options = { active: true, id: 1, window: true, audio: false, display: true, apps: [] };

function fixture(t) {
  const globals = {}, windows = [], sensors = [], errors = [];
  const app = Object.assign(new EventEmitter(), { getVersion: () => 'test' });
  const powerMonitor = new EventEmitter();
  const screen = Object.assign(new EventEmitter(), {
    screenToDipPoint(p) {
      this.physical = p;
      return p.x < 0 ? { x: p.x / 1.5, y: p.y / 1.5 } : p;
    },
    getDisplayNearestPoint(p) { this.dip = p; return { id: p.x < 0 ? 2 : 1 }; },
    getDisplayMatching(b) { this.bounds = b; return { id: b.x + b.width / 2 < 0 ? 2 : 1 }; }
  });
  let focused = null;
  const BrowserWindow = { getAllWindows: () => windows, getFocusedWindow: () => focused };
  const modules = {
    electron: { app, powerMonitor, screen, BrowserWindow },
    'node:path': path, 'node:crypto': require('node:crypto'),
    './standalone-profile.cjs': () => ({ attach() {}, themeReady() {} }),
    './diagnostics.cjs': () => ({ log(event) { if (event.error) errors.push(event.error); } }),
    './window-state.cjs': () => {},
    './resources.cjs': async () => ({ assets: {}, wallpaper: '', source: renderer }),
    './playback-host.cjs': electron => createHost(electron, callbacks => {
      const sensor = { ...callbacks, updates: [], stops: 0,
        update(opts) { this.updates.push(opts); }, dispose() { this.stops++; } };
      sensors.push(sensor);
      return sensor;
    })
  };
  const runtime = { versions: {}, getBuiltinModule: () => ({ createRequire: () => spec => {
    assert(Object.hasOwn(modules, spec), spec);
    return modules[spec];
  } }) };
  function create(href = main, scope = 'main', visible = true) {
    const id = windows.length + 1;
    const messages = [], calls = [], values = new Map();
    const win = Object.assign(new EventEmitter(), {
      visible, minimized: false, destroyed: false, bounds: { x: 100, y: 80, width: 900, height: 700 },
      getNativeWindowHandle: () => ({ readBigUInt64LE: () => BigInt(id) }),
      isFocused: () => focused === win, isVisible: () => win.visible, isMinimized: () => win.minimized,
      isDestroyed: () => win.destroyed, getBounds: () => win.bounds
    });
    const window = new EventTarget(), reduced = Object.assign(new EventTarget(), { matches: false });
    const document = Object.assign(new EventTarget(), {
      body: { dataset: { liuliScope: scope }, removeAttribute() {} },
      hasFocus: win.isFocused, hidden: !visible, visibilityState: visible ? 'visible' : 'hidden'
    });
    const context = vm.createContext({
      window, document, AbortController, Event, setTimeout, clearTimeout,
      matchMedia: () => reduced, localStorage: { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) },
      console: { debug(message) { calls.push(message); wc.emit('console-message', { frame: wc.mainFrame, message }); },
        warn: err => errors.push(err.message) }
    });
    const wc = win.webContents = Object.assign(new EventEmitter(), {
      id, href, mainFrame: {}, getURL: () => wc.href, isLoadingMainFrame: () => false, isDestroyed: win.isDestroyed,
      async executeJavaScript(script) {
        if (script.startsWith('window.LiuliPlayback')) messages.push(script);
        return vm.runInContext(script, context);
      }
    });
    const api = {
      win, wc, window, document, reduced, messages, calls,
      get player() { return window.LiuliVideoWallpaper; },
      get model() { return window.LiuliPlayback; },
      focus(on) {
        focused = on ? win : null;
        const type = on ? 'focus' : 'blur';
        win.emit(type);
        app.emit('browser-window-' + type, {}, win);
        window.dispatchEvent(new Event(type));
      },
      navigate(url, event = 'did-navigate-in-page') {
        wc.href = url;
        wc.emit(event, {}, url, true);
      },
      close() {
        win.destroyed = true;
        wc.emit('destroyed');
      }
    };
    windows.push(win);
    app.emit('browser-window-created', {}, win);
    return api;
  }
  t.after(() => {
    app.emit('before-quit');
    assert.deepEqual(errors, []);
  });
  return { app, powerMonitor, screen, sensors, create,
    boot: () => boot(runtime, globals, { script: path.join(__dirname, '../load.js'), window: '1' }) };
}

test('idle, still and auxiliary windows do not start detection; one video owns one observer lifetime', async t => {
  const f = fixture(t), p = f.create(main, 'main', false), settings = f.create(shell + '#/setting', 'setting');
  await f.boot();
  await tick();
  assert(p.model && settings.model);
  const video = { kind: 'video', videoId: 'test' };
  await p.player.apply(null);
  await p.player.apply({ kind: 'image', src: 'poster' });
  await settings.player.apply(video);
  p.model.requestStatus();
  p.model.save({ hidden: 'stop' });
  assert.equal(f.sensors.length, 0);
  assert.equal(p.calls.length, 0);
  // The hidden/stop rule avoids touching IndexedDB. A released player still
  // observes its resume condition; repeated layouts must not recreate it.
  for (let i = 0; i < 8; i++) {
    await p.player.apply(video);
    p.player.syncPlayback();
    p.document.dispatchEvent(new Event('pointerdown'));
    p.window.dispatchEvent(new Event('liuli-scope'));
  }
  assert.equal(f.sensors.length, 1);
  assert.equal(f.sensors[0].updates.length, 1);
  assert.equal(p.model.decision().action, 'stop');
  assert.equal(p.calls.length, 1);
  p.window.dispatchEvent(new Event('pagehide'));
  assert.equal(f.sensors[0].stops, 1);
  p.window.dispatchEvent(new Event('pageshow'));
  assert.equal(f.sensors.length, 2);
  p.reduced.matches = true;
  p.reduced.dispatchEvent(new Event('change'));
  assert.equal(f.sensors[1].stops, 1);
  await p.player.apply({ kind: 'image' });
  p.reduced.matches = false;
  p.reduced.dispatchEvent(new Event('change'));
  p.player.dispose();
  p.model.dispose();
  assert.equal(f.sensors.length, 2);
  assert.equal(f.app.listenerCount('before-quit'), 0);
});

test('only a QQ main document and its own top frame may start the playback host', async t => {
  const f = fixture(t), p = f.create();
  const excluded = [
    f.create('https://example.test/renderer/index.html#/main'), f.create('app://example/renderer/index.html#/main'),
    f.create('app://./renderer/newLogin.html#/main'), f.create(shell + '#/main/share'),
    f.create(shell + '#/av'), f.create(shell + '#/blank'), f.create(shell + '?chatPoolWin=1#/main', 'main', false)
  ];
  const extra = ['#/setting', '#/chat', '#/group-profile'].map(route => f.create(shell + route, 'aux'));
  await f.boot();
  await tick();
  for (const e of excluded) assert.equal(e.window.LiuliHost, undefined);
  for (const e of extra) e.window.LiuliHost.playbackWatch(options);
  for (const patch of [{ active: 'false' }, { active: 1 }, { id: -1 }, { id: 0 }, { apps: ['D:\\path.exe'] }, { apps: Array(33).fill('x.exe') }])
    p.window.LiuliHost.playbackWatch({ ...options, ...patch });
  assert.equal(f.sensors.length, 0);
  p.model.setActive(true);
  const message = p.calls.at(-1);
  assert.equal(f.sensors.length, 1);
  for (const bad of [{ frame: {}, message }, { frame: p.wc.mainFrame, message: 'incorrect' + message }])
    p.wc.emit('console-message', bad);
  assert.equal(f.sensors[0].updates.length, 1);
  p.wc.emit('did-navigate-in-page', {}, 'https://example.test', false);
  assert.equal(f.sensors[0].stops, 0);
  p.navigate(shell + '#/setting');
  p.wc.emit('console-message', { frame: p.wc.mainFrame, message });
  assert.equal(f.sensors[0].stops, 1);
  assert.equal(f.sensors.length, 1);
});

test('new documents stop monitoring at commit, before load, and cannot replay the old subscription', async t => {
  const f = fixture(t), p = f.create();
  await f.boot();
  p.model.setActive(true);
  const old = p.calls.at(-1), delivered = p.messages.length;
  p.navigate('https://outside.test/#/main', 'did-navigate');
  assert.equal(f.sensors[0].stops, 1);
  f.sensors[0].onSample({ external: true, fullscreen: true });
  assert.equal(p.messages.length, delivered);
  p.navigate(main, 'did-navigate');
  p.wc.emit('console-message', { frame: p.wc.mainFrame, message: old });
  assert.equal(f.sensors.length, 1);
  p.wc.emit('did-finish-load');
  await tick();
  p.wc.emit('console-message', { frame: p.wc.mainFrame, message: old });
  assert.equal(f.sensors.length, 1);
  p.model.setActive(true);
  assert.equal(f.sensors.length, 2);
  p.wc.emit('render-process-gone', {}, { reason: 'crashed' });
  assert.equal(f.sensors[1].stops, 1);
  assert.equal(f.screen.listenerCount('display-metrics-changed'), 0);
  p.close();
});

test('physical foreground monitor converts to DIP and tracks window moves, DPI changes and fullscreen priority', async t => {
  const f = fixture(t), p = f.create();
  await f.boot();
  p.model.setActive(true);
  const sensor = f.sensors[0];
  const sample = { external: true, maximized: true, monitor: { x: -3840, y: -300, width: 3840, height: 2160 } };
  sensor.onSample(sample);
  assert.deepEqual(f.screen.physical, { x: -1920, y: 780 });
  assert.deepEqual(f.screen.dip, { x: -1280, y: 520 });
  assert.deepEqual(f.screen.bounds, p.win.bounds);
  assert.equal(p.model.decision().action, 'play');
  const sent = p.messages.length;
  p.win.emit('resize');
  sensor.onSample(sample);
  assert.equal(p.messages.length, sent, 'identical decisions should not be pushed repeatedly');
  p.win.bounds.x = -1600;
  p.win.emit('move');
  assert.equal(p.model.decision().reason, 'maximized');
  assert.equal(p.model.decision().action, 'pause');
  p.win.bounds.x = 100;
  f.screen.emit('display-metrics-changed', {}, {}, ['scaleFactor']);
  assert.equal(p.model.decision().action, 'play');
  sensor.onSample({ ...sample, fullscreen: true });
  assert.equal(p.model.decision().reason, 'fullscreen');
  assert.equal(p.model.decision().action, 'pause');
  p.focus(true);
  assert.equal(p.model.decision().action, 'play');
  p.focus(false);
  assert.equal(p.model.decision().reason, 'fullscreen');
  sensor.onError(new Error('not available'));
  assert.equal(p.model.status().degraded, true);
  assert.equal(p.model.decision().action, 'play');
  sensor.onSample(sample);
  assert.equal(p.model.status().degraded, false);
});

test('uniform foreground rules work with only the display sensor and across QQ child focus changes', async t => {
  const f = fixture(t), p = f.create(), child = f.create(shell + '#/setting', 'setting');
  await f.boot();
  p.model.save({ focus: 'pause', maximized: 'pause', fullscreen: 'pause' });
  p.model.setActive(true);
  const s = f.sensors[0];
  assert.equal(s.updates[0].window, false);
  assert.equal(s.updates[0].display, true);
  s.onSample({ external: false, sleeping: false });
  assert.equal(p.model.decision().action, 'pause');
  child.focus(true);
  await tick();
  assert.equal(p.model.decision().action, 'play');
  child.focus(false);
  await tick();
  assert.equal(p.model.decision().action, 'pause');
  p.model.save({ focus: 'play', maximized: 'play', fullscreen: 'play', sleep: 'play' });
  assert.equal(s.stops, 1);
  assert.equal(f.sensors.length, 1);
  assert.equal(p.model.decision().action, 'play');
  p.win.minimized = true;
  p.win.emit('minimize');
  assert.equal(p.model.decision().reason, 'hidden');
  p.win.minimized = false;
  p.win.emit('restore');
  assert.equal(p.model.decision().action, 'play');
});

test('sharing, power events and shutdown are scoped to active video windows', async t => {
  const f = fixture(t), a = f.create(), b = f.create();
  await f.boot();
  await tick();
  a.model.save({ rules: [{ when: 'fullscreen', app: 'Movie.EXE', action: 'play' }] });
  b.model.save({ audio: 'pause' });
  a.model.setActive(true);
  b.model.setActive(true);
  assert.equal(f.sensors.length, 1);
  const s = f.sensors[0];
  assert.equal(s.updates.at(-1).audio, true);
  s.onSample({ external: true, fullscreen: true, app: 'movie.exe' });
  assert.equal(a.model.decision().action, 'play');
  assert.equal(b.model.decision().action, 'pause');
  assert(!b.messages.at(-1).includes('movie.exe'));
  assert.equal(f.powerMonitor.listenerCount('suspend'), 1);
  f.powerMonitor.emit('lock-screen');
  f.powerMonitor.emit('suspend');
  f.powerMonitor.emit('unlock-screen');
  assert.equal(a.model.decision().action, 'stop');
  f.powerMonitor.emit('resume');
  assert.equal(a.model.decision().action, 'play');
  a.close();
  assert.equal(s.stops, 0);
  assert.equal(a.win.listenerCount('resize'), 0);
  f.app.emit('before-quit');
  assert.equal(s.stops, 1);
  assert.equal(f.powerMonitor.listenerCount('suspend'), 0);
  for (const name of ['browser-window-blur', 'browser-window-focus', 'before-quit'])
    assert.equal(f.app.listenerCount(name), 0);
  assert.equal(f.screen.listenerCount('display-added'), 0);
  assert.equal(b.win.listenerCount('blur'), 0);
  assert.equal(b.wc.listenerCount('render-process-gone'), 0);
});

test('separate application exceptions never leak names or silence unlisted audio sessions', async t => {
  const f = fixture(t), a = f.create(), b = f.create();
  await f.boot();
  await tick();
  for (const [client, app] of [[a, 'music.exe'], [b, 'game.exe']]) {
    client.model.save({ focus: 'play', maximized: 'play', fullscreen: 'play', sleep: 'play',
      audio: 'pause', rules: [{ when: 'audio', app, action: 'play' }] });
    client.model.setActive(true);
  }
  const s = f.sensors[0];
  assert.equal(s.updates.at(-1).window, false);
  assert.equal(s.updates.at(-1).audio, true);
  assert.equal(s.updates.at(-1).display, false);
  assert.deepEqual(s.updates.at(-1).apps, ['music.exe', 'game.exe']);
  s.onSample({ audio: true, audioApps: ['music.exe'], otherAudio: false });
  assert.equal(a.model.decision().action, 'play');
  assert.equal(b.model.decision().action, 'pause');
  s.onSample({ audio: true, audioApps: ['music.exe', 'game.exe'], otherAudio: false });
  for (const client of [a, b]) {
    assert.equal(client.model.decision().action, 'pause');
    assert.equal(client.model.decision().reason, 'audio');
  }
  assert(!a.messages.at(-1).includes('game.exe'));
  assert(!b.messages.at(-1).includes('music.exe'));
  s.onSample({ audio: true, audioApps: ['music.exe'], otherAudio: true });
  assert.equal(a.model.decision().action, 'pause');
  s.onSample({ audio: false, audioAvailable: false });
  assert.equal(a.model.status().audioUnavailable, true);
  assert.equal(a.model.decision().action, 'play');
});

test('local focus-only playback does not launch sensors and drops obsolete responses', async t => {
  const f = fixture(t), p = f.create(), child = f.create(shell + '#/setting', 'setting');
  await f.boot();
  p.model.save({ focus: 'stop', maximized: 'stop', fullscreen: 'stop', sleep: 'play' });
  p.model.setActive(true);
  assert.equal(p.model.decision().action, 'stop');
  assert.equal(f.sensors.length, 0);
  for (let i = 0; i < 3; i++) {
    child.focus(true);
    await tick();
    assert.equal(p.model.decision().action, 'play');
    child.focus(false);
    await tick();
    assert.equal(p.model.decision().action, 'stop');
  }
  p.model.save({ focus: 'play', maximized: 'play', fullscreen: 'play', sleep: 'play' });
  p.model.accept(1, { hidden: true, sleeping: true, external: true });
  assert.equal(p.model.decision().action, 'play');
  assert.equal(f.sensors.length, 0);
  p.model.setActive(false);
  const sent = p.messages.length;
  f.powerMonitor.emit('suspend');
  p.win.emit('minimize');
  child.focus(true);
  await tick();
  assert.equal(p.messages.length, sent);
});
