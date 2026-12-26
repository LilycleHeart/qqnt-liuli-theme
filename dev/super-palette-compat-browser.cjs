'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const loadResources = require('../resources.cjs');

const origin = 'http://palette-fixture.test';
const wallpaper = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const nativeImage = 'linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))';
const clear = 'rgba(0, 0, 0, 0)';

// Relevant selectors from QQNT 9.9.36-53644's color-tokens style and
// 79417 / 85196 / 24902 native window-shell stylesheets.
const nativeCss = `
  .q-theme-tokens-light, .q-theme-tokens-dark { --text_primary: #ff0000; --brand_standard: #0000ff }
  body.acrylic[q-platform=win32][q-theme=dark][is-base-theme=true] .global-container[data-v-1248f864],
  body.acrylic[q-platform=win32][q-theme=dark][is-base-theme=true] .chat-container[data-v-c897da2e],
  body.acrylic[q-platform=win32][q-theme=dark][is-base-theme=true] .layout-container[data-v-4838cff6] {
    background: ${nativeImage} 50% / 100% 100% !important;
  }
  body[q-theme=dark][is-base-theme=true] .global-container .container-content .container-content-view[data-v-1248f864],
  body[q-theme=dark][is-base-theme=true] .chat-container .container-content[data-v-c897da2e],
  body[q-theme=dark][is-simple-theme=true] .sidebar-nav { background: #222 !important }
  .dark-mode-overlay, .q-miracle-background { position: absolute; width: 100%; height: 100% }
  .dark-mode-overlay { background: rgba(18, 18, 18, .6) }
  .chat-input-area.miracle-background { background-color: var(--overlay_mask_aio) }
  .group-box[data-v-763f9ea0] { background: var(--overlay_mask_aio) }
  .group-member-title { color: var(--text_primary) }
  .group-user__name { color: var(--on_bg_text) }
  .need-token-updated { color: var(--text_primary) }
  .theme-token-probe { color: var(--text_primary); border-color: var(--brand_standard) }
`;
const lateCss = `
  #app::before { background-image: ${nativeImage} !important }
  body[data-liuli-theme=dsh] { --brand_standard: #0000ff !important }
  .global-container.skin::after, .chat-container.skin::after, .layout-container.skin::after {
    content: ""; background: ${nativeImage} !important;
  }
  .group-member__main, .group-member-list__wrapper { background-color: var(--bg_aio_1) !important }
`;
const qqLayer = `
  <div class="miracle-background q-miracle-background" data-native-layer style="background: ${nativeImage}">
    <div class="q-miracle-background__colorful_area" style="background: #ff0000"></div>
    <div class="q-miracle-background__texture_area" style="background: ${nativeImage}"></div>
  </div>`;
// QQNT 9.9.36 group hierarchy. Simulate a palette applying local overrides
// and a separate decoration after the shell already has the theme's tokens.
const memberPanel = `
  <div class="group-box__container">
    <div class="group-box__wrapper need-inverted-colors"
         style="--text_primary: #ff0000; --overlay_mask_aio: #ff0000; --bg_aio_1: #ff0000">
      <div class="group-box" data-v-763f9ea0>
        <div class="texture-background-wrapper" style="background: ${nativeImage}"></div>
        <div class="group-notice">Notice</div>
        <div class="group-member" style="--on_bg_text: #ff0000">
          <div class="group-member__main" style="background-image: ${nativeImage}">
            <div class="group-member-title">Members</div>
            <div class="group-member-list__wrapper">
              <div class="q-scroll-view group-member-list">
                <div class="group-user">
                  <span class="group-user__avatar" style="background-image: ${nativeImage}">
                    <span class="texture-background"></span>
                  </span>
                  <span class="group-user__name">Member</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>`;
const chat = `
  <div class="aio">
    <div class="chat-header panel-header chat-header-native need-token-updated need-inverted-colors"
         style="--text_primary: #ff0000; --brand_standard: #0000ff">
      <div class="texture-background" data-native-layer style="background-image: ${nativeImage}"></div>
      <span class="theme-token-probe">Title</span>
    </div>
    <div class="group-chat group-panel">
      ${memberPanel}
      <main class="chat-msg-area need-inverted-colors" style="--bubble_guest: #ff0000">
        <div class="texture-background-wrapper" data-native-layer>
          <div class="texture-background" style="background-image: ${nativeImage}"></div>
        </div>
        <div class="theme-token-probe">Message</div>
      </main>
      <div class="chat-input-area no-copy miracle-background need-inverted-colors"
           style="background-image: ${nativeImage}; --brand_standard: #0000ff">
        <div class="chat-func-bar"></div><div class="msg-input">Input</div>
      </div>
    </div>
  </div>`;
const fixtures = {
  main: `<div class="global-container container--wide" data-v-1248f864>
    <div class="dark-mode-overlay" data-native-layer></div>
    <div class="topbar container-topbar"><span class="theme-token-probe">Topbar</span></div>
    <div class="container-content">
      <aside class="container-sidebar"><nav class="sidebar-nav"><span class="theme-token-probe">Sidebar</span></nav></aside>
      <div class="container-content-view message-panel" data-v-1248f864>${chat}</div>
    </div>
  </div>`,
  chat: `<div class="chat-container" data-v-c897da2e>
    <div class="dark-mode-overlay" data-native-layer></div>
    <div class="container-content" data-v-c897da2e>${chat}</div>
  </div>`,
  settings: `<div class="layout-container" data-v-4838cff6><div class="setting-layout">
    <aside class="setting-tab"><div class="nav-bar"><button class="nav-item"><span class="name">Settings</span></button></div></aside>
    <div class="setting-main">
      <div class="setting-title"> Appearance</div>
      <div class="setting-main__content"><div class="q-scroll-view">
        <div class="super-palette">
          <div class="themes-item"><div id="thumbnail" style="background-image: ${nativeImage}"></div></div>
          <div class="custom-area"><div class="custom-theme">
            <div class="appearance-preview">${qqLayer.replace('data-native-layer', 'id="edit-preview"')}
              <div class="aio">${memberPanel}</div>
            </div>
          </div></div>
        </div>
      </div></div>
    </div>
  </div></div>`
};

async function openFixture(browser, boot, route, fixture) {
  const page = await browser.newPage();
  await page.route(origin + '/preset.css', request => request.fulfill({ contentType: 'text/css', body: lateCss }));
  await page.route(origin + '/', request => request.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html><head><style id="color-tokens">${nativeCss}</style></head>
      <body class="acrylic q-theme-tokens-dark" q-platform="win32" q-theme="dark" is-simple-theme="true">
      <div id="app">${fixture}</div></body></html>`
  }));
  await page.goto(origin + '/' + route);
  await page.evaluate(src => localStorage.setItem('liuli-dsh-wallpaper', src), wallpaper);
  await page.evaluate(boot);
  await page.evaluate(() => window.SnowLoraLiuli.ready);
  assert.equal(await page.locator('body').getAttribute('data-liuli-theme'), 'dsh');
  return page;
}

async function assertSurfaces(page) {
  const surface = await page.evaluate(() => {
    const shell = document.querySelector('.global-container, .chat-container, .layout-container');
    const app = document.getElementById('app');
    return {
      shell: getComputedStyle(shell).backgroundImage,
      shellColor: getComputedStyle(shell).backgroundColor,
      shellPseudo: getComputedStyle(shell, '::after').backgroundImage,
      app: getComputedStyle(app, '::before').backgroundImage,
      appColor: getComputedStyle(app).backgroundColor,
      panels: [...shell.querySelectorAll('.container-content, .container-content-view, .sidebar-nav, .setting-main')]
        .map(n => getComputedStyle(n).backgroundColor),
      layers: [...shell.querySelectorAll('[data-native-layer]')].map(n => getComputedStyle(n).display)
    };
  });
  assert.equal(surface.shell, 'none');
  assert.equal(surface.shellColor, clear);
  assert.equal(surface.shellPseudo, 'none');
  assert(surface.app.includes(wallpaper), surface.app);
  assert(surface.panels.every(color => color === clear));
  assert(surface.layers.every(display => display === 'none'));
  return surface;
}

async function assertTokens(page) {
  const tokens = await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    return {
      expected: [body.getPropertyValue('--ll-on-glass').trim(), body.getPropertyValue('--ll-brand').trim()],
      body: [body.getPropertyValue('--text_primary').trim(), body.getPropertyValue('--brand_standard').trim()],
      nodes: [...document.querySelectorAll('.theme-token-probe, .chat-input-area')].map(n => {
        const css = getComputedStyle(n);
        return [css.getPropertyValue('--text_primary').trim(), css.getPropertyValue('--brand_standard').trim()];
      })
    };
  });
  assert.deepEqual(tokens.body, tokens.expected);
  for (const node of tokens.nodes) assert.deepEqual(node, tokens.expected);
  return tokens.expected;
}

async function assertMemberPanel(page) {
  const values = await page.evaluate(() => {
    const style = selector => getComputedStyle(document.querySelector(selector));
    const tokens = style('body');
    const box = style('.group-box');
    const color = document.createElement('span').style;
    const expected = key => {
      color.color = tokens.getPropertyValue(key).trim();
      return color.color;
    };
    return {
      title: style('.group-member-title').color,
      name: style('.group-user__name').color,
      expectedTitle: expected('--ll-on-glass'),
      expectedName: expected('--ll-on-glass-2'),
      material: box.backgroundColor,
      overlay: style('.group-box__wrapper').getPropertyValue('--overlay_mask_aio').trim(),
      decoration: style('.group-box > .texture-background-wrapper').display,
      innerImage: style('.group-member__main').backgroundImage,
      avatarImage: style('.group-user__avatar').backgroundImage,
      avatarLayer: style('.group-user__avatar .texture-background').display,
      backgrounds: ['.group-member__main', '.group-member-list__wrapper', '.group-member-list']
        .map(selector => style(selector).backgroundColor)
    };
  });
  assert.deepEqual(values.backgrounds, [clear, clear, clear], 'Group members must not cover the glass');
  assert.equal(values.innerImage, 'none');
  assert.equal(values.avatarImage, nativeImage);
  assert.notEqual(values.avatarLayer, 'none');
  assert.equal(values.decoration, 'none');
  assert.equal(values.overlay, 'transparent');
  assert.match(values.material, /^rgba\(.+, 0\.\d+\)$/, 'Group box must retain a translucent surface');
  assert.equal(values.title, values.expectedTitle);
  assert.equal(values.name, values.expectedName);
}

async function applyPreset(page) {
  await page.evaluate(({ layer, css, nativeImage }) => {
    const body = document.body;
    body.removeAttribute('is-simple-theme');
    body.setAttribute('is-base-theme', 'true');
    body.style.setProperty('--brand_standard', '#00ff00');
    const shell = document.querySelector('.global-container, .chat-container, .layout-container');
    shell.classList.add('skin', 'q-theme-tokens-dark');
    shell.style.setProperty('--text_primary', '#ff0000');
    shell.style.backgroundImage = nativeImage;
    shell.insertAdjacentHTML('afterbegin', layer);

    const coreIds = ['liuli-dsh-theme', 'liuli-wallpaper-style'];
    window.themeStyleMoves = [];
    new MutationObserver(records => {
      for (const record of records) {
        for (const added of record.addedNodes) {
          if (coreIds.includes(added.id)) window.themeStyleMoves.push(added.id);
        }
      }
    }).observe(document.head, { childList: true });
    const style = document.createElement('style');
    style.id = 'preset-theme';
    style.textContent = css;
    document.head.append(style);
  }, { layer: qqLayer, css: lateCss, nativeImage });
  await assertSurfaces(page);
  await assertTokens(page);

  await page.evaluate(() => new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.id = 'late-theme';
    link.rel = 'stylesheet';
    link.href = '/preset.css';
    link.onload = resolve;
    link.onerror = reject;
    document.head.append(link);
  }));
  await assertSurfaces(page);
  await assertTokens(page);
  assert.deepEqual(await page.evaluate(() => {
    document.head.append(document.createElement('meta'));
    document.body.append(document.createElement('div'));
    return [...document.head.children].map(n => n.id)
      .filter(id => ['preset-theme', 'late-theme', 'liuli-dsh-theme', 'liuli-wallpaper-style'].includes(id));
  }), ['preset-theme', 'late-theme', 'liuli-dsh-theme', 'liuli-wallpaper-style']);
  assert.deepEqual(await page.evaluate(() => window.themeStyleMoves), [
    'liuli-dsh-theme', 'liuli-wallpaper-style', 'liuli-dsh-theme', 'liuli-wallpaper-style'
  ]);
}

(async () => {
  const { source, assets } = await loadResources(path.join(__dirname, '..'));
  const bootstrap = { assets, wallpaper, info: { host: 'native', versions: {} }, token: '[fixture]' };
  const boot = `(() => { const bootstrap = ${JSON.stringify(bootstrap)}; ${source}\n })()`;
  const executablePath = process.argv[3];
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    for (const [name, route] of [['main', '#/main/message'], ['chat', '#/chat'], ['settings', '#/setting/settings/common']]) {
      const page = await openFixture(browser, boot, route, fixtures[name]);
      const baseline = await assertSurfaces(page);
      assert.equal(baseline.appColor, 'rgb(0, 0, 0)');
      await applyPreset(page);
      if (name !== 'settings') await assertMemberPanel(page);

      // Removing the base-theme flag exercises QQ's non-base/custom palette branch.
      await page.evaluate(() => {
        const body = document.body;
        body.removeAttribute('is-base-theme');
        body.setAttribute('is-simple-theme', 'false');
        body.setAttribute('q-theme', 'light');
      });
      await page.waitForFunction(() => document.body.dataset.liuliDark === '0');
      const light = await assertTokens(page);
      assert.equal((await assertSurfaces(page)).appColor, 'rgb(255, 255, 255)');
      if (name !== 'settings') {
        const input = page.locator('.chat-input-area');
        assert.equal(await input.isVisible(), true);
        assert.doesNotMatch(await input.evaluate(n => getComputedStyle(n).backgroundImage), /linear-gradient\(rgb\(255, 0, 0\)/);
        assert.notEqual(await input.evaluate(n => getComputedStyle(n, '::before').backgroundImage), 'none');
        const guestBubble = () => page.locator('.chat-msg-area').evaluate(n =>
          getComputedStyle(n).getPropertyValue('--bubble_guest').trim());
        const glassBubble = await guestBubble();
        assert.notEqual(glassBubble, '#ff0000');
        await page.evaluate(() => { document.body.dataset.liuliChatStyle = 'classic'; });
        assert.equal(await guestBubble(), '#ff0000');
        await page.evaluate(() => { document.body.dataset.liuliChatStyle = 'tg'; });
        assert.equal(await guestBubble(), glassBubble);
        await assertMemberPanel(page);
      } else {
        assert.notEqual(await page.locator('.appearance-preview .texture-background-wrapper')
          .evaluate(n => getComputedStyle(n).display), 'none');
        assert.equal(await page.locator('.appearance-preview .group-member-title')
          .evaluate(n => getComputedStyle(n).getPropertyValue('--text_primary').trim()), '#ff0000');
        assert.equal(await page.locator('.appearance-preview .group-member__main')
          .evaluate(n => getComputedStyle(n).backgroundImage), nativeImage);
        assert.equal(await page.locator('#thumbnail').evaluate(n => getComputedStyle(n).backgroundImage), nativeImage);
        assert.notEqual(await page.locator('#edit-preview').evaluate(n => getComputedStyle(n).display), 'none');
        assert.equal(await page.locator('#edit-preview .q-miracle-background__texture_area').evaluate(n => getComputedStyle(n).backgroundImage), nativeImage);
        assert.match(await page.locator('.custom-theme').evaluate(n => getComputedStyle(n).backgroundColor), /^rgb\(/);
      }

      await page.evaluate(() => {
        document.body.removeAttribute('q-theme');
        document.body.classList.remove('q-theme-tokens-dark');
        document.documentElement.classList.add('q-theme-tokens-dark');
      });
      await page.waitForFunction(() => document.body.dataset.liuliDark === '1');
      assert.notDeepEqual(await assertTokens(page), light);
      await page.evaluate(() => {
        localStorage.setItem('liuli-dsh-mode', 'light');
        window.dispatchEvent(new StorageEvent('storage', { key: 'liuli-dsh-mode', newValue: 'light' }));
      });
      await page.waitForFunction(() => document.body.dataset.liuliDark === '0');
      assert.deepEqual(await assertTokens(page), light);
      assert.equal((await assertSurfaces(page)).appColor, 'rgb(255, 255, 255)');
      assert.equal(await page.evaluate(() => window.themeStyleMoves.length), 4);
      if (name !== 'settings') {
        await page.evaluate(() => {
          const key = 'liuli-dsh-wallpaper', newValue = JSON.stringify({ src: '' });
          localStorage.setItem(key, newValue);
          window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
        });
        assert.equal(await page.locator('#liuli-wallpaper-style').textContent(), '');
        await assertMemberPanel(page);
      }
      await page.close();
      console.log(`${name}: simple theme, preset, custom palette, wallpaper, stylesheet order and light/dark passed`);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
