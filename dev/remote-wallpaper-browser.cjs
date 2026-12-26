'use strict';
// Real theme + settings UI, two main windows, one panel. All images are
// generated locally and the host request is intercepted before any network I/O.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const loadResources = require('../resources.cjs');
const key = 'liuli-dsh-remote-wallpaper';
const wallpaper = 'liuli-dsh-wallpaper';
const endpoint = 'https://images.example.com/picture?key=private-test-fixture';
const read = (page, k) => page.evaluate(k => JSON.parse(localStorage.getItem(k)), k);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const { assets, source } = await loadResources(path.join(__dirname, '..'));
  const bootstrap = { assets, wallpaper: '', info: { host: 'native', versions: {} }, token: '[fixture]' };
  const boot = '(() => { const bootstrap = ' + JSON.stringify(bootstrap) + '; ' + source + '\n })()';
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 840, height: 780 }, reducedMotion: 'reduce' });
    const requests = [], errors = [], logs = [];
    const origin = 'https://liuli-fixture.test';
    await context.route('**/*', async route => {
      if (!route.request().url().startsWith(origin + '/')) {
        errors.push('Unexpected network access');
        return route.abort();
      }
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body q-platform="win32" q-theme="light"><div id="app"></div>' });
    });
    let mode = 'ok', pending, color = 'red';
    async function open(route) {
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        const text = message.text();
        logs.push(text);
        if (!text.startsWith('[fixture]')) return;
        const packet = JSON.parse(text.slice('[fixture]'.length));
        if (packet.method !== 'remoteWallpaper') return;
        const reply = result => page.evaluate(({ id, result }) => window.LiuliHost.reply(id, result, null), {
          id: packet.id, result
        });
        if (packet.argument.cancel) { reply(null); return; }
        requests.push({ route, packet });
        if (mode === 'hold') pending = reply;
        else if (mode === 'error') reply({ error: 'network' });
        else if (mode === 'bad') reply({ type: 'image/png', base64: 'AAAA' });
        else page.evaluate(c => window.makeImage(c), color).then(reply);
      });
      await page.goto(origin + '/' + route);
      await page.evaluate(() => {
        window.makeImage = color => {
          const cvs = document.createElement('canvas');
          cvs.width = 32; cvs.height = 24;
          const ctx = cvs.getContext('2d');
          ctx.fillStyle = color; ctx.fillRect(0, 0, 32, 24);
          return { type: 'image/png', base64: cvs.toDataURL().split(',')[1] };
        };
      });
      await page.evaluate(boot);
      await page.evaluate(() => window.SnowLoraLiuli.ready);
      return page;
    }

    const main = await open('#/main/message');
    const secondary = await open('#/main/contacts');
    const settings = await open('#/setting/settings/common');
    await settings.evaluate(async () => {
      const view = document.createElement('div');
      document.body.appendChild(view);
      await window.__liuliRenderSettings(view);
    });
    await settings.getByRole('tab', { name: '壁纸' }).click();
    const panel = settings.locator('.liuli-remote-wp');
    await panel.locator('summary').click();
    const url = panel.getByRole('textbox');
    const interval = panel.getByRole('spinbutton');
    const toggle = panel.getByRole('checkbox');
    const button = panel.getByRole('button', { name: '立即更换' });
    const status = panel.getByRole('status');
    const expectStatus = async text => status.filter({ hasText: text }).waitFor();
    assert.equal(await toggle.isChecked(), false);
    assert.equal(requests.length, 0);
    await url.fill('http://example.com');
    await button.click();
    await expectStatus('仅支持公网 HTTPS');
    assert.equal(requests.length, 0);
    await url.fill(endpoint);
    await interval.fill('0');
    await button.click();
    await expectStatus('请输入');
    assert.equal(requests.length, 0);
    await interval.fill('5');
    await settings.evaluate(k => localStorage.setItem(k, JSON.stringify({ fit: 'contain' })), wallpaper);
    await button.click();
    await expectStatus('已更换');
    const red = await read(settings, wallpaper);
    assert.equal(red.kind, 'image');
    assert.equal(red.name, '网络壁纸');
    assert.equal(red.fit, 'contain');
    assert(red.src.startsWith('data:image/jpeg;base64,'));
    await main.waitForFunction(src => document.getElementById('liuli-wallpaper-style').textContent.includes(src), red.src);
    assert.equal(requests.length, 1);
    assert(!JSON.stringify(requests[0]).includes('private-test-fixture'));
    assert(!await settings.evaluate(() => JSON.stringify(window.LiuliDiag.snapshot()).includes('private-test-fixture')));
    console.log('PASS manual image, fit, cross-window apply, invalid input and diagnostic redaction');

    mode = 'error';
    await button.click();
    await expectStatus('请求失败');
    assert.deepEqual(await read(settings, wallpaper), red);
    mode = 'bad';
    await button.click();
    await expectStatus('未能读取');
    assert.deepEqual(await read(settings, wallpaper), red);
    mode = 'ok'; color = 'blue';
    await toggle.check();
    await expectStatus('每 5 分钟更换');
    const blue = await read(settings, wallpaper);
    assert.notEqual(red.src, blue.src);
    assert.equal((await read(settings, key)).auto, true);
    const scheduleNow = () => settings.evaluate(k => {
      const cfg = JSON.parse(localStorage.getItem(k));
      cfg.lastAttempt -= cfg.minutes * 60000 + 1000;
      localStorage.setItem(k, JSON.stringify(cfg));
    }, key);
    const count = requests.length;
    color = 'green';
    await scheduleNow();
    await settings.waitForFunction(([k, src]) => JSON.parse(localStorage.getItem(k)).src !== src, [wallpaper, blue.src]);
    await pause(250);
    assert.equal(requests.length, count + 1, 'Expected a single automatic request');
    assert(requests.at(-1).route.startsWith('#/main'));
    const leader = requests.at(-1).route === '#/main/message' ? main : secondary;
    await leader.close();
    color = 'orange';
    const green = await read(settings, wallpaper);
    await scheduleNow();
    await settings.waitForFunction(([k, src]) => JSON.parse(localStorage.getItem(k)).src !== src, [wallpaper, green.src]);
    assert.equal(requests.length, count + 2);
    await toggle.uncheck();
    assert.equal((await read(settings, key)).auto, false);
    await scheduleNow();
    await pause(100);
    assert.equal(requests.length, count + 2);
    console.log('PASS failures keep the previous wallpaper, auto clock, main-window ownership hand-off and disable');

    mode = 'hold';
    await button.click();
    await expectStatus('正在获取');
    const local = await settings.evaluate(() => window.makeImage('yellow'));
    await settings.locator('input[type=file]').first().setInputFiles({
      name: 'local.png', mimeType: local.type, buffer: Buffer.from(local.base64, 'base64')
    });
    await settings.waitForFunction(k => JSON.parse(localStorage.getItem(k)).name === 'local.png', wallpaper);
    await pending(await settings.evaluate(() => window.makeImage('cyan')));
    await pause(120);
    assert.equal((await read(settings, wallpaper)).name, 'local.png');
    assert.equal((await read(settings, key)).auto, false);
    await panel.getByRole('button', { name: '清除地址' }).click();
    assert.equal(await read(settings, key), null);
    assert(!logs.some(text => text.includes('private-test-fixture')));
    assert.deepEqual(errors, []);
    console.log('PASS local import invalidates late replies, no data in console and clear address');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
