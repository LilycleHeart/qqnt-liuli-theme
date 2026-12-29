'use strict';
// node dev/history-window-browser.cjs [playwright module] [Chromium executable]
// Synthetic QQ layout only. A static projection deliberately leaves both virtual
// paddings longer than the viewport. The real QQ run separately verifies paging.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const index = read('renderer/index.js');
const compiler = index.slice(index.indexOf('  const STABLE_BODY_ATTRS = ['), index.indexOf('  let rawThemeCss = '));
const css = [read('assets/layout.css'), read('assets/avatar-compact.css')].join('\n');
const controller = read('renderer/history-window.js');

const shell = `<!doctype html><style>
  body { margin:0 }
  .chat-msg-area__vlist { height:100vh;display:flex;flex-direction:column }
  #ml-root,.virtual-scroll-area,.ml-list { box-sizing:border-box;display:flex;flex-direction:column-reverse }
  #ml-root { flex:1 1 0%;height:100%;position:relative;overflow-y:auto;overflow-x:hidden }
  .ml-list { flex:none;flex-direction:column;position:sticky;overflow:hidden }
  .ml-item { flex:none }
  .loadmore-placeholder { display:none;height:16px }
</style><body data-liuli-scope="aux" data-hash="#/chat" data-liuli-avatar-position="bottom" data-liuli-chat-style="tim">
  <div class="chat-msg-area"><div class="chat-msg-area__vlist"></div></div>
  <template id="native">
    <div class="q-scroll-view ml-container ml-root container" id="ml-root">
      <div class="virtual-scroll-area" style="height: 300000px; flex-shrink: 0;">
        <div class="full-screen" style="height:0"></div><div class="ml-list list"></div>
      </div><div class="loadmore-placeholder"></div>
    </div>
  </template>
</body>`;

function makeFixture(css) {
  const host = document.querySelector('.chat-msg-area__vlist');
  const style = document.createElement('style');
  document.head.append(style);
  function route(main) {
    const hash = main ? '#/main/message' : '#/chat';
    location.hash = document.body.dataset.hash = hash;
    document.body.dataset.liuliScope = main ? 'main' : 'aux';
    style.textContent = window.compileHistory(css);
    window.dispatchEvent(new Event('liuli-scope'));
  }
  route(false);
  // Compare with the untouched shell after teardown without knowing the
  // controller's attribute or custom property names.
  function shellState({ root, spacer, list }) {
    return JSON.stringify([root, spacer, list].map(node => [
      node.getAttributeNames().filter(k => k !== 'style').sort().map(k => [k, node.getAttribute(k)]),
      [...node.style].filter(k => !(node === spacer && k === 'height') &&
        (node !== list || !['padding-top', 'padding-bottom', 'bottom'].includes(k)))
        .sort().map(k => [k, node.style.getPropertyValue(k), node.style.getPropertyPriority(k)])
    ]));
  }
  function create() {
    const root = document.querySelector('#native').content.firstElementChild.cloneNode(true);
    const spacer = root.firstElementChild, list = spacer.lastElementChild;
    const state = { root, spacer, list };
    state.pristine = shellState(state);
    return state;
  }
  let current = create(), previous;
  const rowHeight = () => current.heights.reduce((n, h) => n + h, 0);
  const extent = () => current.head + rowHeight() + current.tail;
  const updateBottom = () => {
    current.bottom = Math.min(0, host.clientHeight - extent());
    current.list.style.bottom = current.bottom + 'px';
  };
  function project(first, count, head, tail) {
    const heights = Array.from({ length: count }, (_, i) => 46.5 + ((first + i) % 5) * 15);
    const rows = heights.map((h, i) => {
      const row = document.createElement('div');
      row.className = 'ml-item';
      row.id = 'row-' + (i + first);
      row.style.height = h + 'px';
      row.textContent = String(i + first);
      return row;
    });
    Object.assign(current, { head, tail, heights, rows });
    current.list.style.paddingTop = head + 'px';
    current.list.style.paddingBottom = tail + 'px';
    current.list.replaceChildren(...rows);
    updateBottom();
  }
  project(90, 16, 5330.5, 2482.5);
  host.append(current.root);

  function intact(state) {
    const { root, spacer, list, head, tail, bottom, rows } = state;
    return spacer.parentElement === root && list.parentElement === spacer &&
      spacer.style.height === '300000px' && list.style.paddingTop === head + 'px' &&
      list.style.paddingBottom === tail + 'px' && list.style.bottom === bottom + 'px' &&
      list.childElementCount === rows.length && rows.every((row, i) => list.children[i] === row &&
        row.getAttributeNames().every(key => !key.startsWith('data-ll-hw-')));
  }
  function move(edge) {
    const { root, tail } = current;
    const middle = -(tail + (rowHeight() - root.clientHeight + 8) / 2);
    root.scrollTop = edge === 'oldest' ? -100000 : edge === 'latest' ? 0 : middle;
  }
  function snapshot() {
    const { root, list, rows, head, tail, heights } = current;
    const rect = root.getBoundingClientRect(), h = root.clientHeight;
    const boxes = rows.map(row => row.getBoundingClientRect());
    let hits = 0, samples = 0;
    // Hit the native nodes themselves. A spacer, clone or painted placeholder
    // must never count as visible coverage.
    for (let y = 2; y < h - 8; y += 13) {
      const row = document.elementFromPoint(rect.left + 50, rect.top + y)?.closest('.ml-item');
      samples++;
      if (rows.includes(row)) hits++;
    }
    return {
      hits, samples, height: h, limit: root.scrollHeight - h, expectedLimit: extent() + 8 - h,
      nativeHeight: Math.abs(list.offsetHeight - extent()) <= 1,
      paddingError: Math.max(Math.abs(parseFloat(getComputedStyle(list).paddingTop) - head),
        Math.abs(parseFloat(getComputedStyle(list).paddingBottom) - tail)),
      first: boxes[0].top - rect.top, last: boxes.at(-1).bottom - rect.top, top: root.scrollTop,
      naturalFirst: h - 8 - tail - rowHeight() - root.scrollTop,
      worstGap: Math.max(0, ...boxes.slice(1).map((b, i) => Math.abs(b.top - boxes[i].bottom))),
      maxHeightError: Math.max(...boxes.map((b, i) => Math.abs(b.height - heights[i]))),
      intact: intact(current), clean: shellState(current) === current.pristine,
      detachedClean: !previous || (intact(previous) && shellState(previous) === previous.pristine)
    };
  }
  function grow() {
    current.heights[2] += 143.5;
    current.rows[2].style.height = current.heights[2] + 'px';
  }
  function replace() {
    previous = current;
    current = create();
    project(40, 12, 1640.5, 2950);
    previous.root.replaceWith(current.root);
  }
  function reparent() {
    const old = current.spacer;
    const spacer = old.cloneNode(false);
    for (const name of spacer.getAttributeNames()) if (name.startsWith('data-ll-hw-')) spacer.removeAttribute(name);
    spacer.append(...old.children);
    old.replaceWith(spacer);
    current.spacer = spacer;
    return old;
  }
  // A zero-size hidden row may never report a ResizeObserver entry.
  function insertHidden() {
    const row = document.createElement('div');
    row.className = 'ml-item';
    row.style.cssText = 'display:none;height:65px';
    current.rows.splice(1, 0, row);
    current.heights.splice(1, 0, 0);
    current.rows[0].after(row);
    updateBottom();
  }
  function reveal() {
    current.heights[1] = 65;
    current.rows[1].style.display = '';
    updateBottom();
  }
  function reserve(head, tail) {
    current.head = head;
    current.tail = tail;
    current.list.style.paddingTop = head + 'px';
    current.list.style.paddingBottom = tail + 'px';
    updateBottom();
  }
  function pendingPage() {
    // QQ can grow the scrollable extent before committing the new bottom
    // inset. Reproduce that window without modifying either virtual padding.
    current.bottom = -current.tail - 140;
    current.list.style.bottom = current.bottom + 'px';
    current.root.scrollTop = current.bottom;
  }
  window.fixture = { project, grow, replace, reparent, move, snapshot, route, updateBottom, insertHidden,
    reveal, reserve, pendingPage, host, active: () => current };
}

async function check(browser, dpr) {
  const page = await browser.newPage({ viewport: { width: 920, height: 470 }, deviceScaleFactor: dpr });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.setContent(shell);
    await page.addScriptTag({ content: compiler + '\nwindow.compileHistory = compileActiveThemeCss;' });
    await page.evaluate(makeFixture, css);
    const readState = async edge => page.evaluate(async position => {
      if (position) fixture.move(position);
      // Allow MutationObserver, ResizeObserver and the following paint to run.
      for (let i = 0; i < 5; i++) await new Promise(resolve => requestAnimationFrame(resolve));
      return fixture.snapshot();
    }, edge);
    const near = (a, b, why) => assert(Math.abs(a - b) < 2, why + ' (' + a + ', ' + b + ')');
    function verify(s, context) {
      assert(s.intact, context + ': native rows or inline spacer styles changed');
      assert(s.nativeHeight && s.paddingError < 1, context + ': native list measurements changed');
      near(s.limit, s.expectedLimit, context + ': total native scroll distance');
      assert(s.worstGap < 1 && s.maxHeightError < 1, context + ': row gap, overlap or resizing');
      assert.equal(s.hits, s.samples, context + ': every viewport sample hits a real row');
      assert(s.first <= 2 && s.last >= s.height - 10, context + ': projected range covers viewport');
    }
    async function exercise(context) {
      const middle = await readState('middle');
      verify(middle, context + ' middle');
      near(middle.first, middle.naturalFirst, context + ': middle position');
      const oldest = await readState('oldest');
      verify(oldest, context + ' oldest');
      near(oldest.top, -oldest.limit, context + ': upper limit');
      near(oldest.first, 0, context + ': first mounted row stays visible');
      const latest = await readState('latest');
      verify(latest, context + ' latest');
      near(latest.top, 0, context + ': return to latest');
      near(latest.last, latest.height - 8, context + ': last mounted row stays visible');
      return latest;
    }

    // The same .26 CSS with a stale native projection must exhibit the gap.
    for (const edge of ['oldest', 'latest']) {
      const control = await readState(edge);
      assert.equal(control.hits, 0, 'negative control did not enter virtual ' + edge + ' padding');
      near(control.limit, control.expectedLimit, 'control extent');
    }
    await page.addScriptTag({ content: controller });
    await exercise('initial');
    await page.evaluate(() => fixture.pendingPage());
    const pending = await readState();
    verify(pending, 'before QQ commits the new upper bound');
    near(pending.first, pending.naturalFirst, 'ordinary scrolling below the pending boundary');
    const overshoot = await readState('oldest');
    verify(overshoot, 'fast scroll while QQ still announces the previous boundary');
    near(overshoot.top, -overshoot.limit, 'pending page must not shorten native scroll range');
    near(overshoot.first, pending.first, 'stale inset must hold the last committed edge');
    await page.evaluate(() => fixture.updateBottom());
    const committed = await readState();
    near(committed.first, 0, 'new page released without another wheel');
    near(committed.top, overshoot.top, 'commit leaves the native offset untouched');

    const scrollWrites = await page.evaluate(async () => {
      const { root } = fixture.active();
      let changes = 0;
      const observer = new MutationObserver(records => { changes += records.length; });
      observer.observe(root, { attributes: true, subtree: true, childList: true });
      for (const position of ['middle', 'oldest', 'latest']) {
        fixture.move(position);
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      observer.disconnect();
      return changes;
    });
    assert.equal(scrollWrites, 0, 'scrolling an unchanged window must not write to the DOM');

    // Classic style keeps QQ's overflow:hidden. Bottom-avatar TIM/TG use clip.
    await page.evaluate(() => {
      document.body.dataset.liuliAvatarPosition = 'top';
      document.body.dataset.liuliChatStyle = 'classic';
      fixture.route(false);
    });
    await exercise('native list clipping, classic style');
    await page.evaluate(() => {
      document.body.dataset.liuliAvatarPosition = 'bottom';
      document.body.dataset.liuliChatStyle = 'tim';
      fixture.route(false);
    });

    await page.evaluate(() => { fixture.insertHidden(); fixture.reserve(0, 2680); });
    const hidden = await readState('latest');
    assert(hidden.intact && hidden.hits === hidden.samples, 'hidden row must not block new insets');
    assert.equal(await page.evaluate(() => getComputedStyle(fixture.active().list).marginTop), '0px',
      'stale upper spacer');
    await page.evaluate(() => { fixture.reveal(); fixture.reserve(3200, 0); });
    verify(await readState('oldest'), 'previously hidden row and changed padding');
    assert.equal(await page.evaluate(() => getComputedStyle(fixture.active().list).marginBottom), '0px',
      'stale lower spacer');
    await page.evaluate(() => fixture.reserve(0, 0));
    const plain = await readState('latest');
    assert(plain.clean && plain.intact, 'an unvirtualized list should use its own layout');

    await page.evaluate(() => fixture.project(0, 2, 0, 0));
    const short = await readState('latest');
    assert(short.clean && short.intact && short.limit > 0 && short.limit <= 3,
      'a short first page must keep the native prefetch range');

    await page.evaluate(() => {
      fixture.project(1, 1, 2150.5, 1700);
      fixture.active().heights[0] = 1045;
      fixture.active().rows[0].style.height = '1045px';
      fixture.updateBottom();
    });
    await exercise('one tall media row');

    await page.evaluate(() => fixture.project(65, 14, 3149, 4560.5));
    const next = await readState();
    verify(next, 'replaced projection');
    await page.evaluate(() => fixture.grow());
    const grown = await readState();
    near(grown.limit - next.limit, 143.5, 'late row height contributes only once');
    verify(grown, 'late row height');
    await page.evaluate(() => fixture.updateBottom());
    await page.setViewportSize({ width: 704, height: 536 });
    await page.evaluate(() => fixture.updateBottom());
    await exercise('resized');

    await page.evaluate(() => fixture.replace());
    const replaced = await exercise('replacement shell');
    assert(replaced.detachedClean, 'detached list still owns controller state');
    const movedFrom = await page.evaluateHandle(() => fixture.reparent());
    verify(await readState('oldest'), 'same list in a new spacer');
    assert(await movedFrom.evaluate(old => old.getAttributeNames().every(k => !k.startsWith('data-ll-hw-'))),
      'moving the list left markers on the old spacer');
    await movedFrom.dispose();
    await page.evaluate(() => { fixture.active().list.style.paddingTop = '10%'; });
    assert((await readState()).clean, 'unknown virtual units must release both spacers');
    await page.evaluate(() => { fixture.reserve(1640.5, 2950); });
    verify(await readState('latest'), 'pixel offsets restored');

    // QQ's extra block is a separate sibling in the reverse flex container.
    await page.evaluate(() => { fixture.active().spacer.firstElementChild.style.height = '45px'; });
    const reserved = await readState('latest');
    near(reserved.limit, reserved.expectedLimit + 45, 'full-screen placeholder counts once');
    near(await page.evaluate(() => {
      const { root, spacer } = fixture.active();
      return root.getBoundingClientRect().bottom - spacer.firstElementChild.getBoundingClientRect().bottom;
    }), 8, 'full-screen placeholder retains its position');
    await page.evaluate(() => { fixture.active().spacer.firstElementChild.style.height = '0px'; });

    // The old shell can disappear a task before the new shell is mounted.
    await page.evaluate(() => fixture.active().root.remove());
    assert((await readState()).clean, 'disconnected shell still has layout attributes');
    await page.evaluate(() => fixture.host.append(fixture.active().root));
    await exercise('reattached');
    await page.evaluate(() => { fixture.active().spacer.style.height = '17000px'; });
    assert((await readState()).clean, 'unknown placeholder height must disable the guard');
    assert.equal(await page.evaluate(() => fixture.active().spacer.style.height), '17000px');
    await page.evaluate(() => { fixture.active().spacer.style.height = '300000px'; });
    verify(await readState('oldest'), 'restored native height');
    // A route can cease to be a chat without changing the aux scope.
    await page.evaluate(() => { document.body.dataset.hash = '#/other'; });
    assert((await readState()).clean, 'auxiliary route kept an obsolete binding');
    await page.evaluate(() => { document.body.dataset.hash = '#/chat'; });
    verify(await readState('latest'), 'same-scope chat re-entry');
    await page.evaluate(() => { document.body.dataset.liuliSuspended = '1'; });
    assert((await readState()).clean, 'suspended theme still owns the list');
    await page.evaluate(() => { delete document.body.dataset.liuliSuspended; });
    verify(await readState('oldest'), 'theme resumed');
    await page.evaluate(() => { document.body.dataset.hash = '#/chat-history'; });
    assert((await readState()).clean, 'unrelated route with a chat prefix was claimed');
    await page.evaluate(() => { document.body.dataset.hash = '#/chat?from=pool'; });
    verify(await readState('latest'), 'chat with parameters');

    await page.evaluate(() => fixture.route(true));
    const main = await readState('latest');
    assert(main.clean && main.intact, 'switch to main must release the standalone layout');
    assert.equal(main.hits, 0, 'the main window should retain its ordinary projected range');
    near(main.limit, main.expectedLimit, 'main extent');

    await page.evaluate(() => fixture.route(false));
    await exercise('reactivated');
    await page.addScriptTag({ content: controller });
    verify(await readState('oldest'), 're-injected controller');
    await page.evaluate(() => window.__liuliHistoryWindow.dispose());
    const disposed = await readState('latest');
    assert(disposed.clean && disposed.intact, 'dispose must restore the standalone shell');
    assert(await page.evaluate(() => fixture.active().rows.every(row =>
      row.getAttributeNames().every(k => !k.startsWith('data-ll-hw-')))), 'dispose left row markers');
    assert.equal(disposed.hits, 0, 'dispose must release the sticky projection');
    near(disposed.limit, disposed.expectedLimit, 'disposed extent');
    assert.deepEqual(errors, []);
    return { dpr, negativeControl: true, projection: true, resize: true, teardown: true };
  } finally { await page.close(); }
}
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    for (const dpr of [1, 1.25, 1.5, 2]) console.log(await check(browser, dpr));
    console.log('PASS standalone history window coverage, virtual offsets, projection changes and teardown');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
