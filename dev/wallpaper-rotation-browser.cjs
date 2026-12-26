'use strict';
// node dev/wallpaper-rotation-browser.cjs [playwright module] [Chromium executable]
// The host is replaced by a controllable apply function. Storage, locks and
// cross-window events use Chromium's real implementation on one origin.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const modulePath = name => path.resolve(__dirname, '../renderer/wallpaper-' + name + '.js');
const item = (c, source = 'local') => source + ':' + c.repeat(64);
const keys = [item('a'), item('b'), item('c', 'we'), item('d'), item('e')];
const [a, b, c, d, e] = keys;
const wait = ms => new Promise(r => setTimeout(r, ms));

async function verify(browser) {
  const context = await browser.newContext();
  context.setDefaultTimeout(5200);
  const errors = [];
  await context.route('https://liuli.test/**', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  async function open(scope) {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://liuli.test/' + scope);
    await page.evaluate(([scope, keys]) => {
      document.body.dataset.liuliScope = scope;
      window.setHidden = hidden => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      setHidden(false);
      window.calls = [];
      window.before = 0;
      window.local = keys.slice(0, 2);
      window.LiuliWallpaperStore = { list: async () => local.map(k => ({ id: k.slice(6) })) };
      window.options = {
        beforeChoose() { before++; },
        revision: () => localStorage.getItem('revision'),
        async apply(key, valid) {
          calls.push(key);
          if (window.hold === key) {
            window.hold = '';
            await new Promise(resolve => { window.release = resolve; });
          }
          if (!valid()) return false;
          if (key === keys[3]) return false;
          if (key === keys[4]) throw Error('unavailable');
          localStorage.setItem('applied', key);
          localStorage.setItem('revision', crypto.randomUUID());
          return true;
        }
      };
    }, [scope, keys]);
    for (const name of ['lists', 'rotation']) await page.addScriptTag({ path: modulePath(name) });
    await page.evaluate(() => {
      window.lists = LiuliWallpaperLists;
      window.rot = LiuliWallpaperRotation.create(options);
      window.updates = [];
      window.off = rot.subscribe(v => updates.push(v.status));
    });
    return page;
  }

  const settings = await open('setting'), one = await open('main'), two = await open('main');
  const read = (page = settings) => page.evaluate(() => rot.read());
  const choose = key => settings.evaluate(k => rot.choose(k), key);
  const step = direction => settings.evaluate(d => rot.step(d), direction);
  const set = patch => settings.evaluate(p => rot.set(p), patch);
  const pause = () => settings.evaluate(() => rot.pause());
  const applied = () => settings.evaluate(() => localStorage.getItem('applied'));
  const mainCalls = async () => (await Promise.all([one, two].map(p => p.evaluate(() => calls)))).flat();
  const expire = () => settings.evaluate(() => {
    localStorage.setItem('liuli-wallpaper-rotation', JSON.stringify({ ...rot.read(), lastAttempt: Date.now() - 70000 }));
  });
  const ready = selected => settings.waitForFunction(key => rot.read().current === key && rot.read().status === 'ok', selected);

  assert.equal((await read()).auto, false);
  assert.equal(await set({ minutes: 0 }), false);
  assert.equal(await set({ minutes: 10081 }), false);
  assert.equal(await set({ minutes: 1 }), true);
  assert(await step());
  assert.equal(await applied(), a);
  assert(await step());
  assert.equal(await applied(), b);
  assert(await step(-1));
  assert.equal(await applied(), a);
  assert.equal((await read(one)).current, a);
  assert.equal(await choose('https://example.invalid/'), false);
  assert(await set({ source: 'favorites' }) === false);
  assert.equal((await read()).status, 'empty');
  assert.equal(await applied(), a);
  await settings.evaluate(c => lists.favorite(c, true), c);
  assert(await step());
  assert.equal(await applied(), c);

  const source = await settings.evaluate(keys => {
    const id = lists.create('混合列表');
    lists.add(id, keys);
    return id;
  }, [a, d, e, c]);
  assert(await set({ source, auto: true }));
  assert.equal(await applied(), a);
  await expire();
  await ready(c);
  await wait(200);
  assert.deepEqual(await mainCalls(), [d, e, c], 'one main clock, bounded skipping');
  assert.equal((await read()).history.at(-1), a);
  assert(await choose(b));
  assert.equal((await read()).auto, false, 'choosing an external item must not let the list take over');
  assert.equal(await applied(), b);
  assert.equal(await choose(d), false);
  assert.equal((await read()).current, b, 'failed choice must not advance history');
  assert.equal(await applied(), b);

  const healthy = await settings.evaluate(keys => {
    const id = lists.create('随机测试');
    lists.add(id, keys);
    return id;
  }, [a, b, c]);
  assert(await set({ source: healthy, order: 'shuffle' }));
  const cycle = [await applied()];
  for (let i = 0; i < 2; i++) { assert(await step()); cycle.push(await applied()); }
  assert.equal(new Set(cycle).size, 3);
  assert(await step(-1));
  assert.equal(await applied(), cycle[1]);

  const pending = async key => {
    await settings.evaluate(k => { window.hold = k; window.release = null; window.pending = rot.choose(k); }, key);
    await settings.waitForFunction(() => typeof window.release === 'function');
  };
  const release = () => settings.evaluate(() => { window.release(); return window.pending; });
  const last = await applied();
  await pending(a);
  await pause();
  assert.equal(await release(), false);
  assert.equal(await applied(), last);
  await pending(a);
  await one.evaluate(() => localStorage.setItem('revision', 'user-replaced-the-wallpaper'));
  assert.equal(await release(), false);
  assert.equal(await applied(), last);
  await pending(a);
  await one.evaluate(key => rot.choose(key), c);
  assert.equal(await release(), false);
  assert.equal(await applied(), c);
  assert.equal((await read()).current, c);
  await pending(a);
  await two.evaluate(id => lists.remove(id), healthy);
  await settings.waitForFunction(() => rot.read().source === 'local');
  assert.equal(await release(), false);
  assert.equal((await read()).auto, false);
  assert.equal(await applied(), c);

  await set({ order: 'sequence', auto: true });
  await ready(a);
  await Promise.all([one, two].map(p => p.evaluate(() => setHidden(true))));
  await expire();
  const count = (await mainCalls()).length;
  await wait(250);
  assert.equal((await mainCalls()).length, count, 'hidden windows must not run overdue timers');
  await two.evaluate(() => setHidden(false));
  await ready(b);
  assert.equal((await mainCalls()).length, count + 1);
  await two.evaluate(() => rot.dispose());
  await one.evaluate(() => setHidden(false));
  await expire();
  await ready(a);
  assert.equal((await mainCalls()).length, count + 2);
  await pause();
  await pending(b);
  await settings.addScriptTag({ path: modulePath('rotation') });
  assert.equal(await release(), false);
  assert.equal(await applied(), a);
  assert.equal((await read()).status, '');
  assert(await settings.evaluate(() => before > 0 && updates.includes('busy') && updates.includes('ok')));
  await one.evaluate(() => rot.dispose());
  assert.deepEqual(errors, []);
  console.log('PASS rotation: sequence, shuffle, errors, custom lists, cancellation, cross-window owner and teardown');
  await context.close();
}
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.argv[3] || undefined });
  try { await verify(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
