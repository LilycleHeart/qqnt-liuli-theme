'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const renderer = read('renderer/index.js');
const themeCss = [...renderer.slice(renderer.indexOf('  const FILES = ['), renderer.indexOf('  const STYLE_ID'))
  .matchAll(/'([^']+\.css)'/g)]
  .map(([, file]) => 'assets/' + file)
  .filter(file => fs.existsSync(path.join(root, file)))
  .map(read).join('\n');

// QQ's settings DOM and the native rules relevant to these controls.
const nativeCss = `
.item-container { padding: 8px }
.common-shotcut-item { border-bottom: 1px solid grey }
.item-body { display: flex; align-items: center; width: 160px; height: 26px; border: 1px solid var(--border_dark); border-radius: 4px }
.item-body-main { flex: 1; text-align: center }
.item-body-suffix { display: flex; margin-right: 5px }
.q-icon { width: 16px; height: 16px; text-align: center }
.free-themes-list { display: flex; gap: 10px }
.free-themes-list .themes-item { width: 106px; height: 74px; background-color: rgba(0,0,0,.2); border-radius: 4px; overflow: hidden; position: relative }
.free-themes-list .themes-item .preview { width: 100%; height: 100%; pointer-events: none }
.free-themes-list .themes-item.is-active { box-shadow: 0 0 0 2px var(--brand_standard) }
.free-themes-list .themes-item.is-active::after { content: ''; position: absolute; inset: 0; outline: 2px solid white }
.custom-area > .custom-theme { position: fixed; inset: 0; z-index: 20; background-color: var(--bg_bottom_standard) }
`;
const fixture = `
<main class="setting-layout">
  <aside class="setting-tab">设置</aside>
  <div class="setting-main">
    <section class="shortcut-tab">
      <div class="common-shotcut-item">
        <div class="shortcut-input-wrapper">
          <div class="item-container">
            <div class="item-body" tabindex="0">
              <div class="item-body-main"><span class="item-body-text">Win + Alt</span></div>
              <div class="item-body-suffix pointer-cursor"><i class="q-icon">×</i></div>
            </div>
          </div>
          <div class="item-container" aria-disabled="true">
            <div class="item-body"><div class="item-body-main">点击设置快捷键</div></div>
          </div>
        </div>
      </div>
    </section>
    <section class="super-palette">
      <ul class="free-themes-list">
        <li class="themes-item is-active" id="loaded" style="background-image: linear-gradient(red, blue)">
          <img class="preview" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt="">
        </li>
        <li class="themes-item" id="failed">
          <img class="preview" src="https://fixture.invalid/missing.png" alt="" onerror="this.style='display: none;'">
        </li>
      </ul>
      <div class="custom-area" hidden><div class="custom-theme">随心调</div></div>
    </section>
  </div>
</main>`;

const controlStyles = locator => locator.evaluate(element => {
  const css = getComputedStyle(element);
  return {
    sides: ['Top', 'Right', 'Bottom', 'Left'].map(side => css['border' + side + 'Width'] + ' ' + css['border' + side + 'Style']),
    bg: css.backgroundColor, radius: css.borderRadius, borderColor: css.borderTopColor,
    shadow: css.boxShadow, opacity: css.opacity,
  };
});

(async () => {
  const executablePath = process.argv[3];
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    const page = await browser.newPage();
    await page.route('https://fixture.invalid/missing.png', route => route.fulfill({ status: 404 }));
    await page.setContent(`<!doctype html><style>${nativeCss}</style><style>${themeCss}</style>${fixture}`);
    await page.waitForFunction(() => {
      const loaded = document.querySelector('#loaded img');
      const failed = document.querySelector('#failed img');
      return loaded.naturalWidth > 0 && failed.complete && failed.naturalWidth === 0 && failed.style.display === 'none';
    });
    const field = page.locator('.item-body').first();
    const disabled = page.locator('[aria-disabled] > .item-body');
    const clear = field.locator('.item-body-suffix');
    const overlay = page.locator('.custom-theme');
    const defaults = [];

    for (const mode of ['0', '1']) {
      await page.evaluate(dark => { document.body.dataset.liuliDark = dark; }, mode);
      await page.mouse.move(700, 400);
      const normal = await controlStyles(field);
      defaults.push(normal.bg);
      assert.deepEqual(normal.sides, Array(4).fill('1px solid'));
      assert.equal(normal.radius, '8px');
      assert.match(normal.bg, /^rgba\(.+, 0\.06\)$/);
      assert.equal(await page.locator('.common-shotcut-item').evaluate(e => getComputedStyle(e).borderBottomStyle), 'none');
      await field.hover();
      assert.match((await controlStyles(field)).bg, /^rgba\(.+, 0\.1\)$/);
      await clear.hover();
      assert.match(await clear.evaluate(e => getComputedStyle(e).backgroundColor), /^rgba\(.+, 0\.12\)$/);
      await page.mouse.move(700, 400);
      await field.focus();
      assert.notEqual((await controlStyles(field)).shadow, 'none');
      await field.evaluate(e => { e.blur(); e.classList.add('item-body-active'); });
      const recording = await controlStyles(field);
      assert.notEqual(recording.borderColor, normal.borderColor);
      assert.notEqual(recording.shadow, 'none');
      assert.deepEqual(recording.sides, normal.sides);
      await field.evaluate(e => { e.classList.remove('item-body-active'); });
      await disabled.hover();
      assert.deepEqual(await controlStyles(disabled), { ...normal, opacity: '0.55' });

      const palette = await page.locator('.themes-item').evaluateAll(tiles => tiles.map(tile => ({
        bg: getComputedStyle(tile).backgroundImage,
        radius: getComputedStyle(tile).borderRadius,
        mask: getComputedStyle(tile, '::before').maskImage,
        shadow: getComputedStyle(tile).boxShadow,
        after: getComputedStyle(tile, '::after').content,
        pointer: getComputedStyle(tile, '::before').pointerEvents,
      })));
      assert.match(palette[0].bg, /^linear-gradient/);
      assert.equal(palette[0].radius, '4px');
      assert.equal(palette[0].mask, 'none');
      assert.notEqual(palette[0].shadow, 'none');
      assert.equal(palette[0].after, '""');
      assert.equal(palette[1].bg, 'none');
      assert.match(palette[1].mask, /^url\("data:image\/svg\+xml/);
      assert.equal(palette[1].pointer, 'none');
      await page.locator('#failed').click({ trial: true });

      await overlay.evaluate(element => { element.parentElement.hidden = false; });
      const material = await overlay.evaluate(element => {
        const css = getComputedStyle(element);
        return { color: css.backgroundColor, image: css.backgroundImage, visibleAboveTabs: element.contains(document.elementFromPoint(10, 10)) };
      });
      assert.match(material.color, /^rgb\(/, 'The backdrop must be opaque');
      assert.match(material.image, /^url\(/, 'The acrylic texture remains visible');
      assert(material.visibleAboveTabs);
      await overlay.evaluate(element => { element.parentElement.hidden = true; });
    }
    assert.notEqual(defaults[0], defaults[1]);
    console.log('Settings CSS passed in light and dark Chromium.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
