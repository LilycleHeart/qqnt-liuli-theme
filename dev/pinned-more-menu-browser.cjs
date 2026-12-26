'use strict';
// Run with: node dev/pinned-more-menu-browser.cjs [playwright] [browser]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[3] });
  try {
    for (const deviceScaleFactor of [1, 1.25, 1.5, 1.75]) {
      const page = await browser.newPage({ deviceScaleFactor });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.setContent(`<!doctype html><style>
        body { margin: 0; overflow: hidden }
        .container-content { display: flex; height: 600px }
        .container-sidebar { width: 52px }
        .icon-item { position: absolute; left: 7px; top: 420px; width: 36px; height: 36px }
        .more-menu { position: fixed; width: 178px; height: 230px }
        ${read('assets/layout.css')}
        ${read('assets/layout-custom.css')}
      </style><body data-liuli-scope="main" data-liuli-wide data-liuli-nav-pin>
        <div class="global-container container--wide"><div class="container-content">
          <div class="container-sidebar"><div class="sidebar__menu">
            <div class="func-menu-more-component"><button class="icon-item"></button></div>
          </div></div>
        </div></div>`);
      await page.addScriptTag({ content: read('renderer/qq.js') });
      await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', `
          <div class="q-context-menu more-menu q-context-menu__mixed-type" style="left:57.3px;top:300px">
            <button class="q-context-sub-menu__container" style="position:fixed;left:246px;top:320px"></button>
          </div>`);
      });
      const menu = page.locator('.more-menu');
      const rect = async selector => page.locator(selector).boundingBox();
      const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
      await settle();
      const sidebar = await rect('.container-sidebar');
      const edge = sidebar.x + sidebar.width;
      assert.equal(edge, 60);
      assert.equal((await menu.boundingBox()).x - edge, 8, 'gap from pinned sidebar');
      assert.equal((await rect('.q-context-sub-menu__container')).x, 246, 'fixed submenu stays viewport-relative');
      await page.evaluate(() => document.body.style.setProperty('--ll-dock-gap', 'calc(10px + 2.5px)'));
      await settle();
      const moved = await rect('.container-sidebar');
      assert.equal((await menu.boundingBox()).x - moved.x - moved.width, 12.5);
      await page.evaluate(() => document.body.style.removeProperty('--ll-dock-gap'));

      // Prefer fitting the menu, but keep the trigger clickable on very narrow screens.
      for (const [width, x] of [[246, 68], [245, 67], [220, 51], [1179, 68]]) {
        await page.setViewportSize({ width, height: 727 });
        await settle();
        assert.deepEqual(await menu.boundingBox(), { x, y: 300, width: 178, height: 230 });
        await page.locator('.icon-item').click({ trial: true, timeout: 2000 });
      }
      const nativeLeft = async () => {
        await settle();
        assert(Math.abs((await menu.boundingBox()).x - 57.3) < 0.02, 'native left restored');
        assert.equal(await menu.evaluate(el => el.style.left), '57.3px');
      };
      await menu.evaluate(el => el.classList.add('bar-more-menu'));
      await nativeLeft();
      await menu.evaluate(el => el.classList.remove('bar-more-menu'));
      await settle();
      assert.equal((await menu.boundingBox()).x, 68);
      await page.evaluate(() => document.body.removeAttribute('data-liuli-nav-pin'));
      await nativeLeft();
      await page.evaluate(() => document.body.toggleAttribute('data-liuli-nav-pin', true));
      await settle();
      assert.equal((await menu.boundingBox()).x, 68);
      await page.evaluate(() => window.__liuliSidebarShortcuts.dispose());
      await nativeLeft();
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('Pinned More menu positioning passed at four device scale factors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
