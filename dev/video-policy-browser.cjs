'use strict';
// node dev/video-policy-browser.cjs [playwright module] [Chromium executable]
// Native video decoding and IndexedDB. Only the external app state is simulated.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const renderer = name => path.resolve(__dirname, '../renderer', name + '.js');

// ffmpeg -f lavfi -i color=c=0x3265ad:s=48x32:r=8:d=0.5 -codec:v libvpx -f webm -
const webm = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU' +
  '27i1OrhBZUrmtTrIHLTbuMU6uEElTDZ1OsggEY7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAVSalmpSrXsYMPQkBNgIxMYXZmNjMuNS4xMDFXQYxMYXZmNjMuNS4xMDEWVK5ryK4BAAAAAAAAP9eBAXPF' +
  'iFN2rgzQdrhHnIEAIrWcg3VuZIiBAIaFVl9WUDiDgQEj44OEB3NZQOCQsIEwuoEgmoECVbCEVbmBARJUw2fWc3OfY8' +
  'CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2My41LjEwMXNzsWPAi2PFiFN2rgzQdrhHZ8igRaOHRU5DT0RFUkSHk0xhdmM2' +
  'My43LjEwMCBsaWJ2cHgfQ7Z1QIjngQCjvoEAAIDwAgCdASowACAAAEcIhYWIhYSIAgICdaoD+AIHkaudCgD++jPL/5' +
  'Af8gP+QH/8gP/+5APZAPZAP37go5WBAH0AsQEABRCsABgAGFgv9AAIgACjlYEA+gCxAQAFEKwAGAAYWC/0AAiAAKOV' +
  'gQF3ALEBAAUQrAAYABhYL/QACIAA';
module.exports = { webm };

async function run(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://liuli.test/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><body data-liuli-scope="main"><div id="app"><div class="chat-msg-area">' +
      '<div id="ml-root" style="height:100px;overflow:auto"><div style="height:1600px"></div></div></div></div>'
  }));
  await page.goto('https://liuli.test/main');
  await page.evaluate(() => {
    const subscribers = new Set(), rule = { action: 'pause', scroll: true };
    const emit = () => subscribers.forEach(fn => fn());
    window.setRule = (action, scroll = true) => { Object.assign(rule, { action, scroll }); emit(); };
    window.scope = name => {
      document.body.dataset.liuliScope = name;
      window.dispatchEvent(new Event('liuli-scope'));
    };
    const log = window.testState = { active: false, gets: 0, urls: 0, released: 0, watching: 0 };
    window.LiuliPlayback = {
      decision: () => rule,
      subscribe(fn) {
        subscribers.add(fn); log.watching = subscribers.size;
        return () => { subscribers.delete(fn); log.watching = subscribers.size; };
      },
      setActive(value) { log.active = value; emit(); } // May synchronously deliver initial conditions.
    };
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (...args) { log.gets++; return get.apply(this, args); };
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    URL.createObjectURL = blob => { log.urls++; return create(blob); };
    URL.revokeObjectURL = url => { log.released++; revoke(url); };
  });
  const inject = name => page.addScriptTag({ path: renderer(name) });
  await inject('video-wallpaper');
  await inject('background-performance');
  await page.evaluate(async encoded => {
    const data = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const clip = new File([data], 'fixture.webm', { type: 'video/webm' });
    const store = window.LiuliVideoWallpaper;
    for (const key of ['one', 'two']) {
      const { poster, id } = await store.importFile(clip);
      window[key] = { kind: 'video', src: poster, videoId: id };
    }
  }, webm);
  const action = (value, scroll = true) => page.evaluate(([v, s]) => setRule(v, s), [value, scroll]);
  const video = page.locator('#liuli-video-wallpaper');
  const playing = () => page.waitForFunction(() => {
    const v = document.querySelector('#liuli-video-wallpaper');
    return v && !v.paused && v.readyState >= 2 && document.body.hasAttribute('data-liuli-video-wallpaper');
  });
  const scroll = () => page.locator('#ml-root').evaluate(el => new Promise(resolve => {
    el.addEventListener('scroll', () => resolve(document.querySelector('video').paused), { once: true });
    el.scrollTop += 50;
  }));
  const idle = async (gets, active) => {
    const state = await page.evaluate(() => testState);
    assert.equal(state.active, active);
    assert.equal(state.gets, gets);
    assert.equal(state.urls, state.released, 'all object URLs revoked');
    assert.equal(await page.locator('#liuli-video-layer,body[data-liuli-video-wallpaper]').count(), 0);
  };
  await page.evaluate(async () => {
    await LiuliVideoWallpaper.apply(one);
    for (let i = 0; i < 5; i++) LiuliVideoWallpaper.syncPlayback();
  });
  await idle(0, true); // Pause before first load displays the poster.
  await page.evaluate(() => {
    setRule('play');
    window.dispatchEvent(new Event('blur'));
    for (let i = 0; i < 20; i++) setRule('play');
  });
  await playing();
  assert(await page.evaluate(() => __liuliBackgroundPerformance.suspended));
  const first = await video.evaluate(v => v.src);
  // Exercise the two decoder failures without crashing the test GPU. Only
  // this element's media state and the pending watchdog timer are simulated.
  const repair = await video.evaluate(v => {
    const schedule = window.setTimeout, cancel = window.clearTimeout;
    const pending = new Map(), writes = [];
    let serial = -1, clock = .12, failure = null, state = 2, stopped = false, loads = 0;
    let buffered = true;
    const fields = {
      readyState: { get: () => state },
      paused: { get: () => stopped },
      error: { get: () => failure },
      seeking: { get: () => false },
      buffered: { get: () => ({length: Number(buffered), start: () => 0, end: () => .5}) },
      currentTime: { get: () => clock, set: t => writes.push(t) },
      load: { value: () => { loads++; failure = null; state = 4; stopped = true; } },
      pause: { value: () => { stopped = true; } },
      play: { value: () => { stopped = false; return Promise.resolve(); } }
    };
    const emit = kind => v.dispatchEvent(new Event(kind));
    const flush = () => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const fn of callbacks) fn();
    };
    try {
      for (const [key, descriptor] of Object.entries(fields)) Object.defineProperty(v, key, { ...descriptor, configurable:true });
      window.setTimeout = (fn, ms, ...args) => {
        if (ms !== 1200) return schedule(fn, ms, ...args);
        pending.set(serial, fn);
        return serial--;
      };
      window.clearTimeout = id => { if (!pending.delete(id)) cancel(id); };
      emit('waiting');
      clock = .14;
      flush(); // Progressed by itself.
      buffered = false;
      emit('waiting');
      flush();
      buffered = true;
      emit('waiting');
      setRule('pause');
      flush();
      const ignored = writes.length;
      setRule('play');
      emit('waiting');
      emit('waiting');
      const coalesced = pending.size;
      flush();
      emit('waiting');
      flush(); // A stalled seek must not turn into an infinite loop.
      const seek = writes.slice();
      const fail = code => { failure = { code }; emit('error'); };
      fail(MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED);
      flush();
      const badFormat = loads;
      fail(MediaError.MEDIA_ERR_DECODE);
      setRule('pause');
      flush();
      const paused = loads;
      setRule('play');
      flush();
      const resumed = !stopped;
      fail(MediaError.MEDIA_ERR_DECODE);
      flush();
      return { ignored, coalesced, seek, badFormat, paused, loads, resumed, writes };
    } finally {
      window.setTimeout = schedule;
      window.clearTimeout = cancel;
      for (const key of Object.keys(fields)) delete v[key];
      emit('playing');
    }
  });
  assert.deepEqual(repair, { ignored:0, coalesced:1, seek:[.14], badFormat:0, paused:0,
    loads:1, resumed:true, writes:[.14,.14] });
  assert.equal(await video.evaluate(v => v.src), first, 'repair reuses the local Blob');
  await action('pause');
  const paused = await video.evaluate(v => v.currentTime);
  for (const [speed, expected] of [[0.5, 0.5], [2, 2], [2.5, 1], [0.4, 1], ['1.5', 1], [1.25, 1.25]]) {
    await page.evaluate(speed => LiuliVideoWallpaper.apply({ ...one, speed }), speed);
    assert.equal(await video.evaluate(v => v.playbackRate), expected);
  }
  await page.waitForTimeout(265);
  assert.equal(await video.evaluate(v => v.currentTime), paused);
  assert(await page.evaluate(() => document.body.hasAttribute('data-liuli-video-wallpaper')));
  await action('play');
  await playing();
  assert.equal(await video.evaluate(v => v.src), first);
  assert(await scroll(), 'scroll pauses a playing wallpaper');
  await action('play', false);
  await playing();
  assert.equal(await scroll(), false, 'disabled scroll option does not pause');
  await action('play');
  await scroll();
  await action('stop');
  await page.waitForTimeout(285);
  await idle(1, true);
  await page.evaluate(async () => {
    for (let i = 0; i < 10; i++) {
      setRule('stop');
      await LiuliVideoWallpaper.apply(one);
    }
    setRule('pause');
  });
  await idle(1, true);
  await page.evaluate(async () => {
    setRule('play');
    setRule('stop');
    setRule('play');
    await LiuliVideoWallpaper.apply({ ...one, fit: 'stretch', speed: 1.5 });
  });
  await playing();
  assert.equal(await video.evaluate(v => v.style.objectFit), 'fill');
  assert.equal(await video.evaluate(v => v.playbackRate), 1.5);
  assert.equal(await page.evaluate(() => testState.gets), 2, 'concurrent replay reused the same read');
  await page.evaluate(async () => {
    const mount = LiuliVideoWallpaper.apply(two);
    setRule('stop');
    await mount;
  });
  await idle(3, true);
  await page.evaluate(async () => {
    setRule('play');
    await LiuliVideoWallpaper.apply(one);
  });
  await playing();
  assert.equal(await video.count(), 1);
  assert.equal(await page.evaluate(() => testState.gets), 5);
  await page.evaluate(() => scope('aux'));
  await idle(5, false);
  await page.evaluate(() => scope('main'));
  await playing();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await video.waitFor({ state: 'detached' });
  await idle(6, false);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await playing();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await idle(7, false);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
  await playing();
  await inject('video-wallpaper');
  await idle(8, false);
  assert.equal(await page.evaluate(() => testState.watching), 1);
  await page.evaluate(async () => {
    const old = LiuliVideoWallpaper;
    const loading = old.apply(one);
    old.dispose();
    setRule('play');
    await Promise.all([loading, old.apply(two)]);
  });
  await idle(9, false);
  assert.equal(await page.evaluate(() => testState.watching), 0);
  // End-to-end with production settings and rules. The test turns a browser
  // tab into the foreground/background window independently of the OS desktop.
  await page.evaluate(() => {
    delete window.LiuliPlayback;
    Object.defineProperty(document, 'hasFocus', { value: () => false });
    window.LiuliHost = { playbackWatch(value) { window.watch = value; } };
    window.sample = state => LiuliPlayback.accept(watch.id, { external: true, hidden: false, ...state });
  });
  await inject('playback-policy');
  await inject('playback');
  await inject('video-wallpaper');
  await page.evaluate(() => LiuliVideoWallpaper.apply(one));
  await playing();
  const sample = state => page.evaluate(state => window.sample(state), state);
  await sample({ maximized: true, sameMonitor: false });
  assert.equal(await video.evaluate(v => v.paused), false);
  await sample({ maximized: true, sameMonitor: true });
  assert.equal(await video.evaluate(v => v.paused), true);
  await sample({ fullscreen: true });
  assert.equal(await video.evaluate(v => v.paused), true);
  await sample({ sleeping: true });
  await idle(10, false); // The test double is unsubscribed.
  assert.equal(await page.evaluate(() => watch.active), true, 'stop must still watch for wake-up');
  await sample({ sleeping: false });
  await playing();
  await page.evaluate(() => LiuliPlayback.save({
    focus: 'pause', rules: [{ app: 'editor.exe', when: 'focus', action: 'play' }]
  }));
  assert.equal(await video.evaluate(v => v.paused), true);
  await sample({ app: 'editor.exe' });
  await playing();
  await page.evaluate(() => LiuliVideoWallpaper.clear());
  await idle(11, false);
  assert.equal(await page.evaluate(() => watch.active), false);
  assert.deepEqual(errors, []);
  console.log('PASS video policy, pause, release, resume, scroll, stale reads, route changes and disposal');
}
if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] || undefined });
  try { await run(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
