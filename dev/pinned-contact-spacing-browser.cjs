'use strict';
// Run with: node dev/pinned-contact-spacing-browser.cjs [playwright] [browser]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[3] });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1.25 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<!doctype html><style>
      body { margin: 0 }
      .container-content, .contact-layout { display: flex; height: 500px }
      .container-sidebar { width: 52px }
      .contact-layout { flex: 1 }
      .contact-layout__left-area { width: 256px }
      .contact-layout__right-area { flex: 1 }
      .contact { width: 100%; height: 100% }
      ${read('assets/layout.css')}
      ${read('assets/layout-custom.css')}
    </style><body data-liuli-scope="main" data-liuli-wide>
      <div class="global-container container--wide"><div class="container-content">
        <div class="container-sidebar"></div>
        <div class="contact-layout">
          <div class="contact-layout__left-area"><div class="contact"></div></div>
          <div class="contact-layout__right-area"></div>
        </div>
      </div></div>`);
    const source = read('renderer/index.js');
    const start = source.indexOf('  function installRevealTracker() {');
    const end = source.indexOf('  function syncCtlShield() {', start);
    assert(start >= 0 && end > start);
    await page.addScriptTag({ content: source.slice(start, end) + '\ninstallRevealTracker();' });

    // layout-custom.js uses toggleAttribute: the pinned value is an empty string.
    for (const [pinned, custom] of [[false], [true], [true, 12.5], [false, 12.5]]) {
      const dockGap = custom ?? 8;
      const gap = pinned ? dockGap : 0;
      await page.evaluate(({ pinned, custom }) => {
        document.body.toggleAttribute('data-liuli-nav-pin', pinned);
        if (custom) document.body.style.setProperty('--ll-dock-gap', `${custom}px`);
      }, { pinned, custom });
      await page.mouse.move(2, 150 + gap);
      const geometry = await page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const column = rect('.contact-layout__left-area');
        const card = rect('.contact');
        return {
          offset: card.left - column.left, width: card.width,
          rightInset: column.right - card.right,
          rightDelta: rect('.contact-layout__right-area').left - card.right,
          navGap: card.left - rect('.container-sidebar').right,
          revealed: document.body.hasAttribute('data-liuli-r-nav')
        };
      });
      assert.equal(geometry.offset, gap, 'contact inset');
      assert.equal(geometry.width, 256 - gap, 'width compensation');
      assert.equal(geometry.rightInset, 0, 'card aligned to column right edge');
      assert.equal(geometry.rightDelta, dockGap, 'profile gap unchanged');
      if (pinned) assert.equal(geometry.navGap, gap, 'sidebar gap');
      assert.equal(geometry.revealed, !pinned, 'edge reveal only when unpinned');
    }
    assert.deepEqual(errors, []);
    console.log('Pinned contact spacing and edge reveal passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
