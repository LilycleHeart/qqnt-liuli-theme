'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const loadResources = require('../resources.cjs');

(async () => {
  const { assets, source } = await loadResources(path.join(__dirname, '..'));
  const bootstrap = { assets, info: {host:'native', versions:{}}, wallpaper:'', token:'[fixture]' };
  const browser = await chromium.launch({headless:true, executablePath:process.argv[3] || undefined});
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.fulfill({
      contentType:'text/html', body:'<!doctype html><body q-platform="win32"><div id="app"></div></body>'
    }));
    await page.goto('https://fixture.test/renderer/index.html#/main/message');
    await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 20;
      canvas.height = 16;
      localStorage.setItem('liuli-dsh-wallpaper', JSON.stringify({kind:'image', src:canvas.toDataURL(), fit:'cover'}));
    });
    await page.evaluate('(() => { const bootstrap = ' + JSON.stringify(bootstrap) + '; ' + source + '\n})()');
    await page.evaluate(() => window.SnowLoraLiuli.ready);
    const route = hash => page.evaluate(hash => {
      history.replaceState({}, '', hash);
      dispatchEvent(new Event('liuli-route'));
      const css = document.getElementById('liuli-dsh-theme').textContent;
      return {
        scope: document.body.dataset.liuliScope,
        styled: css.length > 5000,
        paper: document.getElementById('liuli-wallpaper-style').textContent.includes('data:image/'),
        auxMotion: !!document.getElementById('liuli-aux-motion-style'),
        sheets: document.querySelectorAll('#liuli-dsh-theme').length
      };
    }, hash);
    for (const hash of ['#/blank?chatPoolWin=1', '#/tray-menu', '#/av/call', '#/screenselector', '#/screenshareclosewindow']) {
      assert.deepEqual(await route(hash), {scope:'boot',styled:false,paper:false,auxMotion:false,sheets:1}, hash);
      assert.deepEqual(await route('#/chat?name=screen&title=share'),
        {scope:'aux',styled:true,paper:true,auxMotion:true,sheets:1});
    }
    assert.deepEqual(await route('#/main/message'), {scope:'main',styled:true,paper:true,auxMotion:false,sheets:1});
    const hasPanel = () => page.evaluate(() =>
      document.getElementById('liuli-dsh-theme').textContent.includes('.liuli-remote-wp'));
    assert.equal(await hasPanel(), false);
    await route('#/setting/settings/common');
    assert.equal(await hasPanel(), true);
    await route('#/chat');
    assert.equal(await hasPanel(), false);
    assert.deepEqual(errors, []);
    console.log('PASS reused window: native-only routes suspend styles, returning to chat restores one theme sheet');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
