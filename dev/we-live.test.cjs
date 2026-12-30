'use strict';

// No real wallpaper, window or desktop capture is required for these tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { createLive } = require('../we-live.cjs');

function fixture(overrides = {}) {
  const req = { action:'live-open', id:randomUUID(), mode:'auto',
    projectKey:'a'.repeat(64), version:'b'.repeat(64) };
  const cfg = { mediaKey:'we:' + req.projectKey, kind:'scene', version:req.version, mode:'auto' };
  const wc = Object.assign(new EventEmitter(), {
    getURL:() => 'app://./renderer/index.html#/main/message',
    isDestroyed:() => false,
    async executeJavaScript(script) {
      assert.match(script, /liuli-dsh-wallpaper/);
      return { ...cfg };
    }
  });
  const win = Object.assign(new EventEmitter(), { webContents:wc, isDestroyed:() => false,
    isVisible:() => true, isMinimized:() => false });
  const item = { id:req.version, projectKey:req.projectKey, kind:'scene', type:'preview',
    native:{project:'private/project.json', manifestHash:'c'.repeat(64)} };
  const opened = [];
  const live = createLive({
    discover:async () => ({ root:'private', running:true }),
    async select(_, opts) {
      assert.equal(opts.projectKey, req.projectKey);
      assert.equal(opts.mode, 'library');
      assert.equal(opts.live, true);
      return item;
    },
    open(options) {
      const closed = Promise.withResolvers();
      const rec = { options, stops:0, beats:0, close:closed.resolve };
      opened.push(rec);
      return { ready:Promise.resolve(123), closed:closed.promise,
        keep() { rec.beats++; return !rec.stops; },
        stop() { rec.stops++; rec.close(true); return closed.promise; } };
    }, ...overrides
  });
  const run = (patch = {}) => live(wc, { ...req, ...patch }, win);
  return { cfg, req, wc, win, item, opened, run, live };
}

test('accepts only the current visible QQ main window, matching selection and live mode', async () => {
  const { run, live, req, wc, win, cfg, opened } = fixture();
  for (const patch of [{ mode:'preview' }, { id:'not-an-id' }, { projectKey:'../../outside' },
    { version:'000' }, { action:'capture' }]) assert.equal((await run(patch)).error, 'invalid');
  for (const route of ['#/setting/settings/common', '#/chat', '#/blank', '#/mainish']) {
    wc.getURL = () => 'app://./renderer/index.html' + route;
    assert.equal((await run()).error, 'invalid');
  }
  wc.getURL = () => 'https://example.org/renderer/index.html#/main/message';
  assert.equal((await run()).error, 'invalid');
  wc.getURL = () => 'app://./renderer/index.html#/main/message';
  win.isVisible = () => false;
  assert.equal((await run()).error, 'invalid');
  win.isVisible = () => true;
  assert.equal((await live(wc, req)).error, 'invalid');
  cfg.mode = 'preview';
  assert.equal((await run()).error, 'stale');
  cfg.mode = 'auto';
  cfg.mediaKey = 'we:' + 'e'.repeat(64);
  assert.equal((await run()).error, 'stale');
  assert.equal(opened.length, 0);
});

test('uses a host-resolved project, fixed quality and a single lease per process', async () => {
  const { run, req, cfg, wc, win, live, item, opened } = fixture();
  const answer = await run({ handle:999, width:9000, fps:240, project:'outside', root:'other' });
  assert.deepEqual(answer, { handle:123, width:960, height:540, fps:24 });
  assert.deepEqual(opened[0].options, { ...item.native, root:'private', width:960, height:540, fps:24 });
  assert.equal((await run({id:randomUUID()})).error, 'busy');
  assert.equal((await live({}, { ...req, action:'live-stop' }, win)).error, 'stale');
  assert.equal((await run({action:'live-stop', id:randomUUID()})).error, 'stale');
  assert.equal((await run({action:'live-keep'})).alive, true);
  assert.equal(opened[0].beats, 2);
  assert.equal((await run({action:'live-stop'})).closed, true);
  assert.equal(opened[0].stops, 1);
  assert.deepEqual(wc.eventNames(), []);
  assert.deepEqual(win.eventNames(), []);
  cfg.mode = 'native';
  cfg.kind = item.kind = 'web';
  assert.deepEqual(await run({mode:'native'}), { handle:123, width:1280, height:720, fps:30 });
  win.emit('hide');
  assert.equal(opened[1].stops, 1);
});

test('offline, missing, stale or non-native files do not reach the player', async () => {
  const offline = fixture({ discover:async () => ({running:false}) });
  assert.equal((await offline.run()).error, 'offline');
  assert.equal(offline.opened.length, 0);
  for (const patch of [{kind:'preset'}, {kind:'application'}, {type:'video'}, {native:null},
    {id:'c'.repeat(64)}, {projectKey:'d'.repeat(64)}]) {
    const t = fixture();
    Object.assign(t.item, patch);
    assert.equal((await t.run()).error, 'stale');
    assert.equal(t.opened.length, 0);
  }
  const missing = fixture({ select:async () => { throw Error('private filename'); } });
  assert.deepEqual(await missing.run(), { error:'unavailable' });
});

test('cancellation and a changed selection during discovery cannot start a late pop-out', async () => {
  for (const cancel of [true,false]) {
    const enter = Promise.withResolvers(), result = Promise.withResolvers();
    const t = fixture({ discover:() => { enter.resolve(); return result.promise; } });
    const pending = t.run();
    await enter.promise;
    if (cancel) await t.run({action:'live-stop'}); else t.cfg.version = 'e'.repeat(64);
    result.resolve({root:'private', running:true});
    assert.equal((await pending).error, 'stale');
    assert.equal(t.opened.length, 0);
  }
});

test('navigation, minimize, crashes and missing heartbeats all release the player', async () => {
  for (const reason of ['minimize','destroyed','did-navigate','did-navigate-in-page','render-process-gone','expiry','exit']) {
    const t = fixture({leaseMs:50});
    assert.equal((await t.run()).handle, 123);
    if (reason === 'expiry') await delay(85);
    else if (reason === 'exit') { t.opened[0].close(false); await Promise.resolve(); }
    else if (reason === 'minimize') t.win.emit(reason);
    else {
      if (reason === 'did-navigate-in-page') t.wc.getURL = () => 'app://./renderer/index.html#/chat';
      t.wc.emit(reason);
    }
    assert.equal(t.opened[0].stops, 1, reason);
    assert.equal((await t.run({action:'live-keep'})).error, 'stale');
    assert.deepEqual(t.wc.eventNames(), []);
    assert.deepEqual(t.win.eventNames(), []);
  }
});
