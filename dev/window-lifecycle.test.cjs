'use strict';
// Exercise the theme entry with synthetic windows. No real app, IPC or network.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const source = readFileSync(path.resolve(__dirname, '../load.js'), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const run = new AsyncFunction('process', 'globalThis', 'snowlora', source);
const url = 'app://./renderer/index.html';

function fixture() {
  const app = Object.assign(new EventEmitter(), {getVersion: () => 'fixture'});
  const context = {}, all = [], calls = [];
  const modules = {
    electron: {app, BrowserWindow: {getAllWindows: () => all}},
    'node:path': path, 'node:crypto': require('node:crypto'),
    './diagnostics.cjs': () => ({log() {}}),
    './window-state.cjs': () => {},
    './standalone-profile.cjs': () => ({attach() {}, themeReady() {}}),
    './resources.cjs': async () => ({assets: {}, wallpaper: '', source: '/* test-theme */'})
  };
  const host = {versions:{}, getBuiltinModule: () => ({createRequire: () => key => {
    assert(Object.hasOwn(modules, key), key);
    return modules[key];
  }})};
  function create(href, visible = true) {
    const id = all.length + 1;
    const wc = Object.assign(new EventEmitter(), {
      id, href, mainFrame: {}, isDestroyed: () => false,
      getURL: () => wc.href, isLoadingMainFrame: () => false,
      async executeJavaScript(script) {
        calls.push({id, type: script.includes('test-theme') ? 'theme' : 'route'});
      }
    });
    const win = Object.assign(new EventEmitter(), {
      webContents: wc, isVisible: () => visible, isDestroyed: () => false,
      getNativeWindowHandle: () => ({ readBigUInt64LE: () => BigInt(id) }),
      show() { visible = true; win.emit('show'); },
      navigate(next) { wc.href = next; wc.emit('did-navigate-in-page', {}, next, true); },
      ready() { return context.__snowloraLiuliWindows.get(id)?.ready; },
      themeCount() { return calls.filter(c => c.id === id && c.type === 'theme').length; }
    });
    all.push(win);
    app.emit('browser-window-created', {}, win);
    return win;
  }
  return { app, create, calls, context,
    boot: () => run(host, context, {script: path.resolve(__dirname, '../load.js'), window:'1'}) };
}

test('pool windows wait until visible, ordinary windows need no QQ title, excluded pages never start', async () => {
  const f = fixture(), main = f.create(url + '#/main/message');
  const pooled = f.create(url + '?chatPoolWin=1#/blank', false);
  const excluded = ['#/tray-menu', '#/av', '#/screenselector', '#/share', '#/blank'].map(hash => f.create(url + hash));
  for (const page of ['newLogin.html', 'screenshot.html', 'hiddenWindow.html'])
    excluded.push(f.create('app://./renderer/' + page + '#/main'));
  await f.boot();
  await f.boot();
  assert.equal(main.themeCount(), 1);
  assert.equal(f.app.listenerCount('browser-window-created'), 1);
  assert.equal(pooled.themeCount(), 0);
  pooled.navigate(url + '?chatPoolWin=1#/chat');
  await pooled.ready();
  assert.equal(pooled.themeCount(), 0);
  pooled.show();
  pooled.show();
  await pooled.ready();
  assert.equal(pooled.themeCount(), 1);
  for (const route of ['#/setting/settings/common', '#/chat?label=screen', '#/group-profile']) {
    const win = f.create(url + route);
    await win.ready();
    assert.equal(win.themeCount(), 1);
  }
  for (const win of excluded) {
    win.show();
    await win.ready();
    assert(!f.calls.some(c => c.id === win.webContents.id));
  }
  pooled.webContents.emit('destroyed');
  assert.equal(pooled.listenerCount('show'), 0);
  assert(!f.context.__snowloraLiuliWindows.has(pooled.webContents.id));
});

test('late load results cannot mark a replacement document themed', async () => {
  const f = fixture();
  const win = f.create(url + '#/blank');
  await f.boot();
  const wc = win.webContents;
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  const original = wc.executeJavaScript;
  wc.executeJavaScript = async script => { await original(script); await delayed; };
  win.navigate(url + '#/chat');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(win.themeCount(), 1);
  wc.href = url + '#/tray-menu';
  wc.emit('did-finish-load');
  release();
  await win.ready();
  const state = f.context.__snowloraLiuliWindows.get(wc.id);
  assert.equal(state.applied, false);
  assert.equal(state.token, '');
  win.navigate(url + '#/setting');
  await win.ready();
  assert.equal(win.themeCount(), 2);
});

test('a busy main frame waits for did-stop-loading and applies once', async () => {
  const f = fixture(), win = f.create(url + '#/setting');
  const wc = win.webContents;
  let loading = true;
  wc.isLoadingMainFrame = () => loading;
  await f.boot();
  wc.emit('did-finish-load');
  await win.ready();
  assert.equal(win.themeCount(), 0);
  loading = false;
  wc.emit('did-stop-loading');
  win.show();
  await win.ready();
  assert.equal(win.themeCount(), 1);
  wc.emit('destroyed');
  assert.equal(wc.listenerCount('did-stop-loading'), 0);
});
