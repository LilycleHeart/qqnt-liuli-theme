'use strict';
// QQ 9.9.36 classic shell, simplified native markup and no live QQ connection.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const layout = read('renderer/layout-custom.js');
const source = read('renderer/index.js');
const css = [...source.slice(source.indexOf('  const FILES = ['), source.indexOf('  const STYLE_ID')).matchAll(/'([^']+\.css)'/g)]
  .map(([, file]) => 'assets/' + file).filter(file => fs.existsSync(path.join(root, file)) && !/(settings-page|panel)\.css$/.test(file))
  .map(read).join('\n');
const compiler = source.slice(source.indexOf('  const STABLE_BODY_ATTRS = ['), source.indexOf('  let rawThemeCss = '));
const native = `
body,html{margin:0;overflow:hidden;font:14px sans-serif;--ll-acrylic:158,178,234;--ll-material-opacity:.5;--ll-radius:12px}
.global-container{display:flex;flex-direction:column;height:100vh;width:100vw;overflow:hidden}
.topbar{flex-shrink:0;height:147px}
.global-container .container-content{display:flex;flex:1 1 0%;flex-direction:row;height:0;overflow:hidden}
.global-container .container-content .container-content-view{flex:1 1 0%;width:0;overflow:auto}
.sidebar{display:flex;flex-direction:column;height:100%;justify-content:space-between;overflow:hidden;position:relative;width:52px;flex-shrink:0}
.container--narrow .sidebar{width:48px}
.sidebar .sidebar-nav,.sidebar .sidebar-wrapper{display:flex;flex-direction:column;height:100%;justify-content:space-between;position:relative;width:100%}
.sidebar .sidebar__upper{display:flex;flex:1 1 0%;flex-direction:column;overflow:hidden;padding-top:8px}
.sidebar .sidebar__lower{align-items:center;display:flex;flex-direction:column;justify-content:center;padding-bottom:8px}
.nav{display:flex;flex:1 1 0%;flex-direction:column;align-items:center}
.nav .nav-item{display:flex;align-items:center;justify-content:center;height:36px;width:36px;flex-shrink:0;margin-bottom:4px;border:0}
.func-menu .func-menu__item_wrap{margin-top:4px;display:flex;justify-content:center}
.func-menu .icon-item{width:34px;height:34px;border:0}
.sidebar button{background:#d3e4f7;color:#123}
[aria-pressed="true"]{box-shadow:inset 0 0 0 2px #4671ab}
@keyframes sidebarZoomOut { from{opacity:1} to{opacity:0} }
.sidebar-more-menu-zoomOut {animation:sidebarZoomOut .2s ease}
.sidebar-context-menu {position:fixed;box-sizing:border-box;width:112px;height:101px;z-index:100}
`;
const top = ['消息 34条未读', '联系人', '空间', '频道', '更多'];
const bottom = ['收藏', '我的手机', '邮箱', '更多'];
const icon = '<svg width="18" height="18"><circle cx="9" cy="9" r="7" fill="currentColor"/></svg>';
const sidebar = `<aside class="sidebar container-sidebar"><nav class="sidebar-nav">
  <div class="sidebar-wrapper" role="toolbar">
    <div class="sidebar__upper"><div class="nav sidebar__nav">${top.map((name, i) =>
      '<button class="nav-item' + (i === 4 ? ' nav-item-more' : '') + '" aria-pressed="' + (!i) + '" aria-label="' + name + '" data-id="' + i + '">' +
      icon + (!i ? '<span class="q-badge-num">34</span>' : '') + '</button>').join('')}</div></div>
    <div class="sidebar__lower"><div class="func-menu sidebar__menu">${bottom.map((name, i) =>
      '<div class="func-menu__item_wrap"><div class="func-menu__item" role="button" aria-label="' + name +
      '"><button class="icon-item" aria-label="' + name + '" data-id="' + (i+5) + '">' + icon + '</button></div></div>').join('')}</div>
      <button class="version-tip-button"></button></div>
  </div></nav></aside>`;
const content = `<div class="container-content">${sidebar}<main class="container-content-view"><input class="search" placeholder="搜索"><div style="height:1300px"></div><button id="last">Last</button></main></div>`;
const fixture = `<!doctype html><style>${native}</style><body data-liuli-theme="dsh" data-liuli-scope="main" data-liuli-chat-style="tg"><div id="app"><div class="global-container container--narrow"><header class="topbar">QQ</header>${content}</div></div></body>`;
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  const output = process.argv[4];
  try {
    const context = await browser.newContext({ viewport: { width: 400, height: 880 } });
    await context.route('http://liuli.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    const errors = [];
    const main = await context.newPage(), settings = await context.newPage();
    for (const [page, name] of [[main, 'main'], [settings, 'settings']]) {
      page.setDefaultTimeout(3500);
      page.on('pageerror', e => errors.push(e.message));
      await page.goto('http://liuli.test/' + name);
    }
    await main.setContent(fixture);
    await main.addScriptTag({ content: compiler + '\nwindow.compile = compileActiveThemeCss;' });
    await main.addStyleTag({ content: await main.evaluate(source => window.compile(source), css) });
    await main.addScriptTag({ content: layout });
    const original = await main.locator('.container-sidebar').boundingBox();
    assert.equal(original.width, 48);
    await main.evaluate(() => {
      window.savedNodes = [...document.querySelectorAll('[data-id]')];
      window.clicks = [];
      window.hovered = [];
      // QQ 9.9.36 measures the native vertical rail again on tab changes.
      // A flattened rail reports zero even if the dock itself looks correct.
      window.tabHeights = [];
      const rail = document.querySelector('.sidebar__nav');
      rail.addEventListener('click', event => {
        const tab = event.target.closest('[data-id="0"],[data-id="1"]');
        if (!tab) return;
        tabHeights.push(rail.offsetHeight);
        for (const node of savedNodes.slice(0, 2)) node.setAttribute('aria-pressed', String(node === tab));
        savedNodes[1].setAttribute('aria-label', tab === savedNodes[1] ? '联系人' : '联系人 1个通知');
      });
      for (const node of savedNodes) {
        node.addEventListener('click', e => clicks.push([node.dataset.id, e.isTrusted]));
        for (const type of ['mouseenter', 'mouseover', 'mousemove', 'pointerenter', 'pointerover', 'pointermove'])
          node.addEventListener(type, () => hovered.push([node.dataset.id, type]));
      }
      LiuliLayout.installLayout();
    });
    const container = main.locator('.container-content');
    const shell = main.locator('.global-container');
    const fixed = main.locator('[data-liuli-nav-slot="fixed"]');
    const toggle = main.locator('.liuli-nav-expand');
    const side = main.locator('.container-sidebar'), view = main.locator('.container-content-view');
    assert.equal(await toggle.count(), 1, 'classic mode must boot into the dock without a settings click');
    assert.equal(await container.getAttribute('data-liuli-bottom-nav'), 'compact');
    assert.equal(await fixed.count(), 5);
    assert.equal(await main.evaluate(() => localStorage.getItem('liuli-layout')), null);
    await settings.setViewportSize({ width: 800, height: 1300 });
    await settings.setContent('<!doctype html><body data-liuli-scope="setting"><div id="settings"></div></body>');
    await settings.addStyleTag({ content: read('assets/layout-custom.css') });
    await settings.addScriptTag({ content: layout });
    await settings.evaluate(() => { LiuliLayout.installLayout(); LiuliLayout.buildLayoutControls(document.querySelector('#settings')); });
    const nav = settings.locator('.liuli-mode-row').filter({ hasText: '经典模式导航栏' });
    assert.equal(await nav.getByText('底部', { exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await settings.evaluate(() => localStorage.getItem('liuli-layout')), null);
    // Keep the window being exercised visible. Branded browsers throttle
    // animation frames in the other tab, including pointer stability checks.
    await main.bringToFront();
    await toggle.waitFor();
    const check = async (count, open = false) => {
      await main.waitForFunction(n => document.querySelectorAll('[data-liuli-nav-slot=fixed]').length === n, count);
      const rect = await side.boundingBox(), list = await view.boundingBox();
      assert.equal(rect.x, 8);
      assert.equal(rect.width, list.width);
      assert.equal(rect.y + rect.height, main.viewportSize().height - 8);
      assert(list.y + list.height <= rect.y, 'Dock must reserve its own space');
      const extra = main.locator('[data-liuli-nav-slot="extra"]');
      const extraRows = open ? Math.ceil(await extra.count() / (count + 1)) : 0;
      assert.equal(rect.height, 48 + 40 * extraRows);
      const points = await fixed.evaluateAll(nodes => nodes.map(node => {
        const r = node.getBoundingClientRect();
        return [r.left, r.top, node.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2))];
      }));
      assert(points.every(p => p[2] && Math.abs(p[1] - points[0][1]) <= 2));
      assert.equal(new Set(points.map(p => Math.round(p[0]))).size, count);
      if (open) {
        const cells = await extra.evaluateAll(nodes => nodes.map(node => {
          const b = node.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
          return { x, y, order: Number(getComputedStyle(node).order), hit: node.contains(document.elementFromPoint(x, y)) };
        }).sort((a,b) => a.order - b.order));
        for (const [i, cell] of cells.entries()) {
          assert(cell.hit, 'overlapping navigation entry ' + JSON.stringify(cell));
          assert(Math.abs(cell.y - rect.y - 24 - Math.floor(i / (count + 1)) * 40) < 1);
          assert(Math.abs(cell.x - rect.x - 4 - (i % (count + 1) + .5) * (rect.width - 8) / (count + 1)) < 1);
        }
      }
    };
    await check(5);
    for (const id of [1, 0, 1, 0]) {
      const tab = main.locator('[data-id="' + id + '"]');
      await tab.click();
      assert.equal(await tab.getAttribute('aria-pressed'), 'true');
      assert.equal(await main.locator('[data-id="1"]').getAttribute('data-liuli-nav-slot'), 'fixed');
      assert(await main.evaluate(() => tabHeights.at(-1) >= 200),
        'QQ needs a measurable navigation rail to keep Messages and Contacts on tab changes');
      await check(5);
    }
    assert.deepEqual(await main.evaluate(() => clicks.splice(0)), ['1','0','1','0'].map(id => [id,true]));
    assert(await main.locator('.container-content-view').evaluate(n => {
      const b = n.getBoundingClientRect();
      return n.contains(document.elementFromPoint(b.left + 24, b.bottom - 8));
    }), 'the navigation rail must not intercept content above the dock');
    assert.equal(await toggle.getAttribute('title'), null, 'the expander must not show a native tooltip');
    assert.equal(await toggle.getAttribute('aria-label'), '展开导航');
    // QQ mounts this popup under body and only removes it on animationend.
    // A CSS-only visual hide would leave an invisible click target behind.
    await main.evaluate(() => {
      const trigger = document.querySelector('.nav-item-more');
      let popup, closing;
      window.exits = [];
      const cancel = () => clearTimeout(closing);
      const close = () => {
        cancel();
        closing = setTimeout(() => popup?.classList.replace('sidebar-more-menu-zoomIn-win', 'sidebar-more-menu-zoomOut'), 100);
      };
      const show = () => {
        cancel();
        if (popup) {
          popup.classList.replace('sidebar-more-menu-zoomOut', 'sidebar-more-menu-zoomIn-win');
          return;
        }
        popup = document.createElement('div');
        popup.className = 'q-context-menu q-context-menu__mixed-type sidebar-context-menu sidebar-more-menu-zoomIn-win';
        popup.style.cssText = 'left:50px;top:' + (trigger.getBoundingClientRect().top - 70) + 'px';
        popup.innerHTML = '<div class="q-context-menu-item">菜单项</div>';
        popup.addEventListener('mouseenter', cancel);
        popup.addEventListener('mouseleave', close);
        popup.addEventListener('animationend', event => {
          if (event.target !== popup || event.pseudoElement || event.animationName !== 'sidebarZoomOut') return;
          exits.push(event.elapsedTime);
          popup.remove();
          popup = null;
        });
        document.body.append(popup);
      };
      trigger.addEventListener('mouseenter', show);
      trigger.addEventListener('click', show);
      trigger.addEventListener('mouseleave', close);
    });
    const trigger = main.locator('.nav-item-more');
    const popup = main.locator('body > .sidebar-context-menu');
    const clickMenu = async () => {
      await trigger.hover();
      assert.equal(await popup.count(), 0, 'Hovering More must not open a popup');
      await trigger.click();
      await popup.waitFor();
      const r = await trigger.boundingBox(), m = await popup.boundingBox();
      assert(Math.abs(r.y - m.y - m.height - 4) < 1, 'Native menu must clear the bottom dock by 4px');
      const expected = Math.max(8, Math.min(r.x + r.width/2 - m.width/2, main.viewportSize().width - m.width - 8));
      assert(Math.abs(m.x - expected) < 1, 'Native menu follows More after layout changes');
      assert(await popup.evaluate(n => n.contains(document.elementFromPoint(n.getBoundingClientRect().x+55,n.getBoundingClientRect().y+50))));
    };
    const closed = async count => {
      await popup.waitFor({ state:'detached' });
      assert.equal(await main.evaluate(() => exits.length), count);
    };
    await clickMenu();
    await main.mouse.move(180, 320);
    await closed(1);
    await clickMenu();
    await popup.hover();
    await main.waitForTimeout(300);
    assert(await popup.isVisible(), 'Moving from trigger into menu must keep it open');
    await main.mouse.move(150, 305);
    await closed(2);
    await clickMenu();
    await main.locator('[data-id="3"]').hover();
    await closed(3);
    await main.emulateMedia({ reducedMotion:'reduce' });
    await clickMenu();
    await main.mouse.move(60, 320);
    await closed(4);
    assert(await main.evaluate(() => exits[3] < .001), 'Reduced motion must still fire the exit callback');
    await main.emulateMedia({ reducedMotion:'no-preference' });
    await main.evaluate(() => {
      const clickMenu = document.createElement('div');
      clickMenu.className='q-context-menu func-menu-more-component';
      document.body.appendChild(clickMenu);
      const style = getComputedStyle(clickMenu);
      if(style.positionAnchor === '--ll-bottom-more' || style.animationName.includes('sidebarZoomOut') ||
        style.pointerEvents === 'none') throw Error('Unrelated click menu was modified: ' +
          [style.positionAnchor, style.animationName, style.pointerEvents].join(', '));
      clickMenu.remove();
    });
    assert(await main.locator('.q-badge-num').isVisible());
    assert.equal(await main.locator('[data-id="0"]').getAttribute('aria-pressed'), 'true');
    await main.locator('#last').click();
    await main.locator('[data-id="0"]').click();
    assert.equal(await main.locator('[data-id="5"]').isVisible(), false);
    await toggle.click();
    await check(5, true);
    for (const id of ['5', '6', '7', '8']) await main.locator('[data-id="' + id + '"] svg').hover();
    assert.deepEqual(await main.evaluate(() => hovered), [], 'fixed and expanded buttons must not trigger QQ hover handlers');
    await main.locator('[data-id="6"]').click();
    await main.locator('[data-id="5"]').click();
    assert.deepEqual(await main.evaluate(() => clicks),
      ['4', '4', '4', '4', '0', '6', '5'].map(id => [id, true]), 'native clicks are delivered exactly once');
    if (output) {
      fs.mkdirSync(output, { recursive: true });
      await main.screenshot({ path: path.join(output, 'classic-bottom-nav.png') });
    }
    await main.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await toggle.evaluate(t => document.activeElement === t), true);
    await main.keyboard.press('ArrowLeft');
    assert.equal(await main.evaluate(() => document.activeElement.dataset.id), '4');
    await toggle.click();
    await main.keyboard.press('ArrowUp');
    assert.equal(await main.evaluate(() => document.activeElement.dataset.id), '8');
    await main.keyboard.press('ArrowDown');
    assert.equal(await main.evaluate(() => document.activeElement.dataset.id), '3');
    await main.locator('.topbar').click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await settings.bringToFront();
    const list = settings.locator('.liuli-nav-options .liuli-lo-list');
    const contacts = list.locator('[data-order-key="上:联系人"]');
    await contacts.getByRole('button', { name: '隐藏联系人' }).click();
    await main.locator('[data-id="1"]').waitFor({ state: 'hidden' });
    await contacts.getByRole('button', { name: '常驻联系人' }).click();
    await main.locator('[data-id="1"][data-liuli-nav-slot="fixed"]').waitFor();
    await check(5);
    const mail = list.locator('[data-order-key="下:邮箱"]');
    await mail.dragTo(list.locator('[data-order-key="上:消息"]'), { targetPosition: { x: 80, y: 3 } });
    await main.waitForFunction(() => document.querySelector('[data-id="7"]').closest('[data-liuli-nav-slot]').dataset.liuliNavSlot === 'fixed');
    assert((await main.locator('[data-id="7"]').boundingBox()).x < (await main.locator('[data-id="0"]').boundingBox()).x);
    await mail.locator('.liuli-lo-grip').press('ArrowDown');
    await main.waitForFunction(() => document.querySelector('[data-id="7"]').closest('[data-liuli-nav-slot]').style.getPropertyValue('--liuli-nav-order') === '1');
    await mail.getByRole('button', { name: '隐藏邮箱' }).click();
    await main.locator('[data-id="7"]').waitFor({ state: 'hidden' });
    await main.locator('[data-id="0"]').evaluate(node => { node.setAttribute('aria-label', '消息 99+条未读'); });
    await mail.getByRole('button', { name: '常驻邮箱' }).click();
    await settings.locator('.liuli-mode-row').filter({ hasText: '底部常驻入口数' }).getByText('3').click();
    await main.bringToFront();
    await check(3);
    await toggle.click();
    await check(3, true);
    await toggle.click();
    await settings.getByText('恢复底栏默认设置').click();
    await check(5);
    await main.setViewportSize({ width: 205, height: 480 });
    await check(3);
    await toggle.click();
    await clickMenu();
    await main.mouse.move(120, 235);
    await closed(5);
    await toggle.click();
    assert.equal(await main.evaluate(() => document.documentElement.scrollWidth), 205);
    await shell.evaluate(n => n.className = 'global-container container--wide');
    await toggle.waitFor({ state: 'detached' });
    await main.evaluate(() => document.body.dataset.liuliChatStyle = 'classic');
    await main.evaluate(() => LiuliLayout.applyAll());
    assert.equal(await container.getAttribute('data-liuli-bottom-nav'), null);
    assert.equal(await main.locator('body[data-liuli-classic-dock]').count(), 0);
    assert.equal(await main.locator('[data-liuli-nav-slot]').count(), 0);
    assert.equal(await main.locator('.sidebar__nav').evaluate(n => getComputedStyle(n).display), 'flex');
    // At this width the wide sidebar can be off-screen. Verify teardown on
    // the original node separately from the real hit tests in dock mode.
    await main.locator('[data-id="0"]').dispatchEvent('mouseenter', { bubbles: false, buttons: 0 });
    assert(await main.evaluate(() => hovered.some(([id, type]) => id === '0' && type === 'mouseenter')),
      'native hover listeners must work again outside the bottom dock');
    await shell.evaluate(n => n.className = 'global-container container--narrow');
    await check(3);
    assert.equal(await main.evaluate(() => [...document.querySelectorAll('[data-id]')].every((node, i) => node === savedNodes[i])), true);
    await main.setViewportSize({ width: 400, height: 880 });
    await shell.evaluate((n, html) => n.querySelector('.container-content').outerHTML = html, content);
    await check(5);
    await main.evaluate(() => document.body.dataset.liuliScope = 'aux');
    await toggle.waitFor({ state: 'detached' });
    await main.evaluate(() => document.body.dataset.liuliScope = 'main');
    await check(5);
    // A short menu should reclaim the expander slot. Overflow must remain
    // reachable when QQ repopulates the toolbar with many pinned shortcuts.
    await main.evaluate(() => {
      const lower = document.querySelector('.sidebar__menu');
      window.originalTools = [...lower.children];
      lower.replaceChildren();
    });
    await toggle.waitFor({ state: 'hidden' });
    await check(5);
    await main.setViewportSize({ width: 250, height: 390 });
    await main.evaluate(() => {
      const lower = document.querySelector('.sidebar__menu');
      lower.append(...originalTools);
      for (let i = 0; i < 26; i++) {
        const item = originalTools[0].cloneNode(true);
        const action = item.querySelector('.func-menu__item');
        action.dataset.test = i;
        action.setAttribute('aria-label', '快捷入口' + i);
        lower.appendChild(item);
      }
    });
    await toggle.waitFor();
    await toggle.click();
    await main.locator('[data-test="25"] button').click();
    await main.locator('[data-test="0"] button').click();
    await main.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await main.evaluate(() => document.querySelector('.sidebar__menu').replaceChildren(...originalTools));
    await main.setViewportSize({ width: 400, height: 880 });
    await check(5);
    await nav.getByText('左侧（原版）').click();
    await toggle.waitFor({ state: 'detached' });
    assert.equal(await main.evaluate(() => LiuliLayout.loadLayout().classicNavBottom), false);
    assert.deepEqual(await side.boundingBox(), original);
    assert.equal(await main.locator('[data-liuli-nav-slot],[data-liuli-nav-grid],[data-liuli-bottom-nav],[data-liuli-classic-dock]').count(), 0);
    assert.equal(await main.evaluate(() => JSON.parse(localStorage.getItem('liuli-layout-seen')).nav.length), 35);
    await nav.getByText('底部', { exact: true }).click();
    await toggle.waitFor();
    await check(5);
    assert.deepEqual(errors, []);
    console.log('PASS classic bottom navigation, hit testing, native nodes, keyboard, settings, narrow width, shell/route changes and reset');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
