'use strict';
// #99: normal contacts may not be mounted at all when the pin group is folded.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const css = ['layout.css', 'lists.css', 'pin-groups.css']
  .map(name => fs.readFileSync(path.join(root, 'assets', name), 'utf8')).join('\n');
const script = fs.readFileSync(path.join(root, 'renderer/pin-groups.js'), 'utf8');
const fixture = `<!doctype html><style>
  body { margin: 0 }
  .recent-contact { position: relative; width: 250px; overflow: hidden }
  .q-scroll-view { height: 384px; overflow: auto }
  .viewport-list__measure { position: fixed; height: 0; overflow: hidden }
  .recent-contact-item { position: relative; box-sizing: border-box; height: 64px; min-height: 64px }
  .viewport-list__placeholder { background: #eee }
  ${css}
</style><body data-liuli-scope="main"><section class="recent-contact"><div class="list-toggler">
  <div class="q-scroll-view"><div class="viewport-list">
    <div class="viewport-list__measure"><div class="recent-contact-item recent-contact-item--top"></div></div>
    <div class="viewport-list__placeholder"></div><div class="viewport-list__inner"></div>
    <div class="viewport-list__placeholder"></div>
  </div></div>
</div></section></body>`;

async function run(browser, pins, ordinary, initiallyFolded) {
  const page = await browser.newPage({ viewport: { width: 700, height: 500 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.setContent(fixture);
    await page.addScriptTag({ content: script });
    await page.evaluate(({ pins, ordinary, initiallyFolded }) => {
      const scroller = document.querySelector('.q-scroll-view');
      const inner = document.querySelector('.viewport-list__inner');
      const clicks = [], changes = [];
      const rows = Array.from({ length: pins + ordinary }, (_, i) => {
        const row = document.createElement('div');
        row.className = 'recent-contact-item' + (i < pins ? ' recent-contact-item--top' : '');
        row.dataset.contactId = String(i);
        row.innerHTML = '<span>Conversation ' + i + '</span>';
        row.onclick = () => clicks.push(i);
        return row;
      });
      let from = -1;
      const render = () => {
        const size = 15;
        const start = Math.max(0, Math.min(rows.length - size, Math.floor(scroller.scrollTop / 64) - 5));
        if (start === from) return;
        from = start;
        inner.previousElementSibling.style.height = start * 64 + 'px';
        inner.replaceChildren(...rows.slice(start, start + size));
        inner.nextElementSibling.style.height = Math.max(0, rows.length - start - size) * 64 + 'px';
      };
      scroller.addEventListener('scroll', render);
      render();
      const apply = collapsed => window.__liuliPinGroups.apply({ group: true, collapsed, color: true,
        onToggleCollapsed(next) { changes.push(next); apply(next); } });
      apply(initiallyFolded);
      window.test = { rows, clicks, changes, scroller, inner, apply, render };
    }, { pins, ordinary, initiallyFolded });
    if (!initiallyFolded) await page.locator('.liuli-pin-heading').click();
    const settle = () => page.evaluate(async () => {
      for (let i = 0; i < 16; i++) await new Promise(resolve => requestAnimationFrame(resolve));
    });
    const checkTop = async (expectedPins = pins, expectedFirst = expectedPins) => {
      await settle();
      const state = await page.evaluate(pins => {
        const { scroller, rows } = window.test;
        const top = scroller.getBoundingClientRect().top;
        const heading = document.querySelector('.liuli-pin-heading');
        return {
          y: heading?.getBoundingClientRect().top - top, title: heading?.textContent,
          next: rows[pins]?.getBoundingClientRect().top - top,
          hit: document.elementFromPoint(60, top + 55)?.closest('.recent-contact-item')?.dataset.contactId,
          headerHit: !!document.elementFromPoint(60, top + 12)?.closest('.liuli-pin-heading')
        };
      }, expectedPins);
      assert.equal(state.hit, ordinary ? String(expectedFirst) : undefined, 'Expected an interactive ordinary contact, got a placeholder: ' + JSON.stringify(state));
      if (ordinary) assert.equal(state.next, 36);
      assert.equal(state.y, 0);
      assert.equal(state.title, '置顶 · ' + expectedPins);
      assert(state.headerHit, 'Collapsed header cannot be clicked');
    };
    await checkTop();
    if (ordinary) {
      await page.mouse.click(60, 55);
      assert.deepEqual(await page.evaluate(() => test.clicks), [pins]);
    }
    if (ordinary > 15) {
      // A new message moves another ordinary row to the group boundary. Reuse
      // the native nodes, as QQ does, so stale headings or hit targets show up.
      await page.evaluate(pins => {
        const { inner, rows } = test;
        [rows[pins], rows[pins + 1]] = [rows[pins + 1], rows[pins]];
        inner.insertBefore(rows[pins], rows[pins + 1]);
      }, pins);
      await checkTop(pins, pins + 1);
      await page.mouse.click(60, 55);
      assert.deepEqual(await page.evaluate(() => test.clicks), [pins, pins + 1]);
      await page.evaluate(pins => {
        const { inner, rows } = test;
        [rows[pins], rows[pins + 1]] = [rows[pins + 1], rows[pins]];
        inner.insertBefore(rows[pins], rows[pins + 1]);
        rows[pins - 1].classList.remove('recent-contact-item--top');
      }, pins);
      await checkTop(pins - 1);
      await page.evaluate(pins => test.rows[pins - 1].classList.add('recent-contact-item--top'), pins);
      await checkTop();
      await page.evaluate(() => { test.scroller.scrollTop = test.scroller.scrollHeight; });
      await settle();
      assert.equal(await page.evaluate(() => test.rows.at(-1).getBoundingClientRect().bottom -
        test.scroller.getBoundingClientRect().bottom), 0, 'Last ordinary row is unreachable');
      await page.evaluate(() => { test.scroller.scrollTop = 0; });
      await checkTop();
    } else {
      // Fewer than a screen of normal rows: the extra scroll range must follow
      // the viewport as it grows and shrinks, even for an all-pinned account.
      for (const height of [480, 240, 384]) {
        await page.evaluate(h => { test.scroller.style.height = h + 'px'; }, height);
        await checkTop();
        assert.equal(await page.evaluate(() => test.scroller.scrollHeight -
          test.scroller.scrollTop - test.scroller.clientHeight), 0, 'Unexpected space after the last contact');
      }
    }
    await page.locator('.liuli-pin-heading').press('Enter');
    await settle();
    assert.deepEqual(await page.evaluate(() => test.changes), initiallyFolded ? [false] : [true, false]);
    assert.equal(await page.evaluate(() => test.scroller.scrollTop), 0);
    assert.equal(await page.evaluate(() => test.rows[0].getBoundingClientRect().top), 28);
    await page.locator('.liuli-pin-heading').click();
    await checkTop();
    if (initiallyFolded && ordinary) {
      await page.evaluate(() => {
        for (const row of test.rows) row.classList.remove('recent-contact-item--top');
        document.querySelector('.viewport-list__measure > div').classList.remove('recent-contact-item--top');
      });
      await settle();
      assert.equal(await page.evaluate(() => test.scroller.scrollTop), 0, 'Unpinning left a stale scroll boundary');
      assert.equal(await page.evaluate(() => test.rows[0].getBoundingClientRect().top), 0);
      assert.equal(await page.locator('.liuli-pin-heading').count(), 0);
    }
    await page.evaluate(() => window.__liuliPinGroups.dispose());
    await settle();
    assert.equal(await page.evaluate(() => test.scroller.scrollTop), 0);
    assert.equal(await page.locator('[data-liuli-pin], .liuli-pin-heading, .liuli-pin-surface').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS', pins, 'pins,', ordinary, 'ordinary, initially folded:', initiallyFolded);
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    for (const args of [[43, 70, false], [15, 65, true], [12, 34, false], [27, 2, false], [25, 0, true]]) {
      await run(browser, ...args);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
