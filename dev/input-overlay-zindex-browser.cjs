'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const output = process.argv[4];
const samples = [];
const renderer = read('renderer/index.js');
const first = renderer.indexOf('  const ICON_EMOJI =');
const last = renderer.indexOf('  function isImageOnlyContent(', first);
assert(first >= 0 && last > first, 'Missing production input overlay code');

const input = `<div class="chat-input-area">
  <div class="chat-func-bar"><div class="func-bar-native"><div class="bar-icon">
    <button class="icon-item" aria-label="表情">表情</button>
  </div><div class="bar-icon">
    <button class="icon-item" aria-label="图片"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor">
      <rect x="1" y="2" width="14" height="12" rx="2"/><circle cx="5" cy="6" r="1"/><path d="M2 13L6 9L8 11L11 7L15 11"/>
    </svg></button>
  </div></div></div>
  <div class="msg-input"><div class="qq-msg-editor"><div class="ExEditor-qq-msg-editor">
    <div class="ProseMirror" contenteditable="true">Editor</div>
  </div></div></div>
  <div class="operation"><div class="send-btn-wrap"><div class="send"><div class="send-msg"></div></div></div></div>
  <div class="forward-ops" hidden>Forward</div>
</div>`;

// QQ 9.9.36-53644 native rules and stacking values, with a compact chat layout.
const nativeCss = `
  :root {
    --z-index-ctx: 4000;
    --z-index-ctx-lower: 3999;
    --z-index-ctx-higher: 4010;
    --z-index-dialog: 5000;
    --z-index-max: 9999;
    --ll-radius: 14px;
    --ll-noise: none;
    --ll-acrylic: 247, 225, 241;
    --ll-material-opacity: 0.9;
    --ll-brand-rgb: 178, 15, 109;
    --ll-brand: #b20f6d;
    --ll-on-brand: white;
    --ll-on-glass-rgb: 48, 34, 44;
    --ll-on-glass-2: #30222c;
  }
  body { margin: 0; }
  #app { height: 100vh; overflow: hidden; }
  .aio { position: relative; height: 100vh; overflow: clip; }
  .group-chat { position: relative; display: flex; flex-direction: column; justify-content: flex-end; height: 100%; }
  .chat-msg-area { position: absolute; inset: 0; }
  .chat-input-area { position: absolute; bottom: 0; width: 100%; }
  .msg-input { position: relative; }
  .ProseMirror { white-space: pre-wrap; font: 16px/20px sans-serif; padding-block: 2px; }
  .q-context-menu__overlay { position: fixed; inset: 0; z-index: 9999; pointer-events: none; }
  .q-context-menu, .q-context-sub-menu__container { position: fixed; pointer-events: auto; }
  .q-pulldown-menu { position: relative; z-index: inherit; }
  .q-pulldown-menu .q-pulldown-menu-wrapper { position: absolute; z-index: 6; }
  .bar-more-menu-inner { z-index: calc(var(--z-index-ctx) + 2); }
  .expression-panel { position: absolute; }
  .expression-panel-inner { position: absolute; z-index: var(--z-index-ctx-lower); }
  .q-menu { position: fixed; z-index: var(--z-index-max); }
  .q-popup { position: fixed; z-index: 5000; }
`;

const surfaces = [
  { name: 'group-avatar context menu', host: '#app', outer: 'q-context-menu__overlay', surface: 'q-context-menu aio-right-click-menu', level: 'var(--z-index-ctx)' },
  { name: 'nested context submenu', host: '#app', outer: 'q-context-menu is-pure', outerLevel: 'var(--z-index-ctx)', surface: 'q-context-sub-menu__container', level: 'var(--z-index-ctx-higher)' },
  { name: 'body-teleported context menu', host: 'body', surface: 'q-context-menu', level: 'var(--z-index-ctx)' },
  { name: 'q-menu', host: '#app', surface: 'q-menu' },
  { name: 'q-popup', host: '#app', surface: 'q-popup' },
  { name: 'q-dialog', host: '#app', surface: 'q-dialog', level: 'var(--z-index-dialog)' },
  { name: 'input pulldown', host: '.chat-input-area', outer: 'q-pulldown-menu', surface: 'q-pulldown-menu-wrapper' },
  { name: 'expression panel', host: '.chat-input-area', outer: 'expression-panel', surface: 'expression-panel-inner' },
  { name: 'expanded toolbar dropdown', host: '.chat-func-bar', outer: 'bar-more-menu q-float-card', surface: 'bar-more-menu-inner q-context-menu', expanded: true }
];

async function center(locator) {
  const box = await locator.boundingBox();
  assert(box && box.width && box.height, 'Expected a visible input button');
  return [box.x + box.width / 2, box.y + box.height / 2];
}

async function verifySurface(page, surface, points) {
  const popup = await page.evaluateHandle(({ spec, points }) => {
    const host = document.querySelector(spec.host);
    // Insert first so a later overlay wins ties in the same stacking context.
    const container = document.createElement('div');
    host.prepend(container);
    if (spec.outer) container.className = spec.outer;
    if (spec.outerLevel) container.style.zIndex = spec.outerLevel;
    const element = spec.outer ? container.appendChild(document.createElement('div')) : container;
    element.className = spec.surface;
    if (spec.level) element.style.zIndex = spec.level;
    if (getComputedStyle(element).position === 'static') element.style.position = 'fixed';
    element.style.width = (points.at(-1)[0] - points[0][0] + 24) + 'px';
    element.style.height = '24px';
    // Shift the positioned surface to overlap all real input buttons.
    element.style.left = element.style.top = '0px';
    const rect = element.getBoundingClientRect();
    element.style.left = (points[0][0] - rect.left - 12) + 'px';
    element.style.top = (points[0][1] - rect.top - 12) + 'px';
    return element;
  }, { spec: surface, points });
  try {
    for (const [index, point] of points.entries()) {
      const result = await popup.evaluate((el, point) => {
        const hits = document.elementsFromPoint(...point);
        return {
          overlaps: hits.includes(el) && hits.some(hit => hit.closest('#liuli-input-overlay')),
          above: el.contains(hits[0]),
          top: hits[0]?.closest('button')?.id || hits[0]?.className
        };
      }, point);
      assert(result.overlaps, `${surface.name} must overlap input button ${index + 1}`);
      assert(result.above, `${surface.name} must receive hits over input button ${index + 1}, got ${result.top}`);
    }
  } finally {
    await popup.evaluate((el, hasOuter) => (hasOuter ? el.parentElement : el).remove(), !!surface.outer);
    await popup.dispose();
  }
}

async function measureRow(page, phase, lines = 1) {
  const row = await page.evaluate(lines => {
    const editor = document.querySelector('.ProseMirror');
    editor.textContent = Array(lines).fill('Editor').join('\n');
    window.mountInputBar();
    const caret = document.createRange();
    caret.setStart(editor.firstChild, 0);
    caret.collapse(true);
    const box = document.querySelector('.msg-input').getBoundingClientRect();
    const overlay = document.getElementById('liuli-input-overlay');
    const button = el => {
      const r = el.getBoundingClientRect();
      const y = r.top + r.height / 2;
      const hit = el.contains(document.elementFromPoint(r.left + r.width / 2, y));
      return { left: r.left, right: r.right, height: r.height, y, hit };
    };
    const send = button(document.querySelector('.send-btn-wrap'));
    const buttons = Array.from(overlay.querySelectorAll('button'), button);
    return {
      route: location.hash, video: document.body.hasAttribute('data-liuli-video-wallpaper'),
      dpr: devicePixelRatio, scale: visualViewport.scale, position: getComputedStyle(overlay).position,
      height: box.height, bottom: box.bottom, left: box.left, caret: caret.getBoundingClientRect().left,
      send, buttons, delta: buttons.map(b => b.y - send.y)
    };
  }, lines);
  samples.push({ phase, ...row });
  assert.equal(row.position, 'fixed');
  assert.equal(row.height, 44 + (lines - 1) * 20);
  assert.equal(row.bottom - row.send.y, 22, 'Send button stays centered on the bottom 44px row');
  assert.equal(row.send.height, 30);
  assert.equal(row.buttons.length, phase.startsWith('default') ? 2 : 3);
  assert.equal(row.buttons[0].left, Math.round(row.left + 6), 'Preserve viewport-relative horizontal position');
  assert(row.send.hit && row.buttons.every(b => b.hit && b.height === 28), 'All button centers receive hits');
  for (const [i, b] of row.buttons.entries()) {
    if (i) assert.equal(b.left - row.buttons[i - 1].right, 4, 'Preserve button spacing');
  }
  assert.equal(row.caret - row.buttons.at(-1).right, 10, 'Leave room for the caret after the last button');
  if (phase === 'fractional') assert(!Number.isInteger(row.bottom));
  if (phase === 'pinch') assert.equal(row.scale, 1.25);
  if (output && row.dpr === 1.25 && !row.video && row.route === '#/main/message' &&
      ['default', 'default-expanded', 'expanded', 'multiline'].includes(phase)) {
    await page.locator('.chat-input-area').screenshot({ path: path.join(output, `${phase}.png`), animations: 'disabled' });
  }
}

async function verifyChat(context, hash, attrs) {
  const page = await context.newPage();
  try {
    await page.goto('http://liuli.test/' + hash);
    await page.setContent(`<!doctype html><style>${nativeCss}</style><body ${attrs} data-liuli-input-layout="float">
      <div id="app"><div class="global-container"><div class="aio"><div class="group-chat">
        <main class="chat-msg-area">Messages</main>${input}
      </div></div></div></div><div id="liuli-nav-handle"></div>
    </body>`);
    for (const file of ['input-bar.css', 'layout.css', 'layout-custom.css', 'integration.css']) {
      await page.addStyleTag({ content: read('assets/' + file) });
    }
    await page.addScriptTag({ content: read('renderer/layout-custom.js') });
    await page.addScriptTag({ content: `(() => {
      const { applyBar, nativeBarItem } = window.LiuliLayout;
      ${renderer.slice(first, last)}
      window.mountInputBar = mountInputBar;
    })();` });
    await page.evaluate(() => {
      localStorage.removeItem('liuli-layout');
      window.mountInputBar();
    });

    const more = page.locator('#liuli-func-toggle');
    const emoji = page.locator('#liuli-emoji-btn');
    const overlay = page.locator('#liuli-input-overlay');
    const custom = overlay.locator('[aria-label="图片"]');
    await page.locator('.bar-icon .icon-item').evaluateAll(items => {
      window.clicks = [];
      for (const item of items) item.onclick = () => window.clicks.push(item.getAttribute('aria-label'));
    });
    await measureRow(page, 'default');
    await more.click();
    assert.equal(await more.getAttribute('data-open'), '1');
    await measureRow(page, 'default-expanded');
    await page.mouse.click(300, 250);
    await emoji.click();
    await page.evaluate(() => localStorage.setItem('liuli-layout', JSON.stringify({ barPinned: 2 })));
    await measureRow(page, 'pinned');
    await custom.click();
    assert.deepEqual(await page.evaluate(() => window.clicks), ['表情', '图片'], 'Proxy clicks reach native buttons');
    await measureRow(page, 'two-lines', 2);
    await measureRow(page, 'multiline', 4);
    await measureRow(page, 'collapsed');
    for (const [offset, lines] of [[-0.625, 1], [-0.375, 2]]) {
      await page.locator('.group-chat').evaluate((el, y) => el.style.top = `${y}px`, offset);
      await measureRow(page, 'fractional', lines);
    }
    await page.locator('.group-chat').evaluate(el => el.style.removeProperty('top'));
    await measureRow(page, 'restored');
    const points = await Promise.all([center(more), center(emoji), center(custom)]);
    for (const surface of surfaces.filter(spec => !spec.expanded)) await verifySurface(page, surface, points);

    await more.click();
    assert.equal(await more.getAttribute('data-open'), '1');
    await measureRow(page, 'expanded');
    assert.equal(await page.locator('.chat-input-area').evaluate(el => getComputedStyle(el).zIndex), '40');
    await verifySurface(page, surfaces.find(spec => spec.expanded), points);
    await verifySurface(page, surfaces[0], points);
    await page.mouse.click(300, 250);
    assert.equal(await more.getAttribute('data-open'), '0');

    await page.evaluate(() => document.body.setAttribute('data-liuli-forward-visible', ''));
    assert.equal(await overlay.isVisible(), false, 'Forward mode hides the overlay');
    await page.evaluate(() => document.body.removeAttribute('data-liuli-forward-visible'));
    assert.equal(await overlay.isVisible(), true);
    await page.evaluate(markup => {
      window.previousOverlay = document.getElementById('liuli-input-overlay');
      document.querySelector('.chat-input-area').outerHTML = markup;
      window.mountInputBar();
    }, input);
    assert.equal(await overlay.evaluate(el => el === window.previousOverlay), true, 'Reuse the overlay on composer replacement');
    assert.equal(await overlay.isVisible(), true);
    await measureRow(page, 'replaced');
    // Visual viewport zoom is separate from device scale. Keep the composer in view.
    if (await page.evaluate(() => devicePixelRatio === 1.25)) {
      await page.locator('.group-chat').evaluate(el => el.style.cssText = 'width:70%;height:70%');
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.25 });
      await measureRow(page, 'pinch', 2);
      await cdp.detach();
    }
    await page.evaluate(() => {
      document.body.dataset.liuliInputLayout = 'native';
      window.mountInputBar();
    });
    assert.equal(await overlay.isVisible(), false, 'Native input mode hides the overlay');
    await page.evaluate(() => {
      document.body.dataset.liuliInputLayout = 'float';
      window.mountInputBar();
    });
    assert.equal(await overlay.isVisible(), true, 'Floating input restores the overlay');
    await page.evaluate(() => {
      document.body.dataset.liuliScope = 'aux';
      document.body.dataset.hash = location.hash = '#/mini-fishing';
      window.mountInputBar();
    });
    assert.equal(await overlay.evaluate(el => el.style.display), 'none', 'Mini windows retain native input');
    console.log(`PASS ${hash} (${attrs}): native surfaces and hit testing, composer replacement, forward/native/mini hiding`);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    for (const deviceScaleFactor of [1, 1.25, 1.5, 1.75, 2]) {
      const context = await browser.newContext({ deviceScaleFactor, viewport: { width: 960, height: 600 } });
      console.log(`DPR ${deviceScaleFactor}`);
      await context.route('http://liuli.test/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
      await verifyChat(context, '#/main/message', 'data-liuli-scope="main"');
      await verifyChat(context, '#/main/message', 'data-liuli-scope="main" data-liuli-video-wallpaper data-liuli-chat-style="tim"');
      await verifyChat(context, '#/chat', 'data-liuli-scope="aux" data-hash="#/chat"');
      await context.close();
    }
    // Keep all measurements on failure. Only fractional positions need rounding tolerance.
    if (output) fs.writeFileSync(path.join(output, 'geometry.json'), JSON.stringify(samples, null, 2));
    const failures = samples.filter(row => row.delta.some(d => Math.abs(d) > (Number.isInteger(row.bottom) ? 0 : 0.5)));
    assert.equal(failures.length, 0, `${failures.length}/${samples.length} rows misaligned; first: ${JSON.stringify(failures[0])}`);
    console.log(`PASS ${samples.length} rows: left button centers aligned with send`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
