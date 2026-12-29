'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const loadResources = require('../resources.cjs');

const origin = 'http://markdown-shadow-fixture.test';
const settingsKey = 'liuli-dsh-settings';
const wallpaper = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const deepSeek = String.raw`对支持力 \(N\)，把物块与地面看成一个系统。

\[
N = G_{\text{总}} + \frac{mg}{2}
\]

---

### 1. 如果只选“物块A”作为系统（隔离法）
* **边界**: 只考虑物块A受到的外力。
* **平衡**: 竖直方向合力为零。`;

const testCss = `
  .fixture-chat { box-sizing: border-box; inline-size: min(680px, 100%); padding: 16px; margin: auto }
  .fixture-chat .chat-msg-area { inline-size: 100%; height: auto }
  .fixture-chat .ml-item { margin: 10px 0; min-width: 0 }
  .fixture-chat .message-container { min-inline-size: 0; max-inline-size: 100% }
  .fixture-chat .message-content__wrapper { max-inline-size: min(420px, 100%) }
  .fixture-chat .msg-content-container { box-sizing: border-box }
  .fixture-chat .text-normal { white-space: pre-wrap }
  .fixture-chat .user-name { font-size: 12px }
  .fixture-chat .q-tag, .fixture-chat .group-member-label { padding: 1px 4px; border-radius: 4px }
  .setting-layout { display: grid; grid-template-columns: 112px 1fr }
  .setting-main__content { padding: 12px }
`;

function row(id, name, personalization = false) {
  return `<div class="ml-item" id="` + id + `"><div class="message"><div class="message-container">
    <div class="avatar-span"><div class="message-container__avatar"></div></div>
    <div class="user-name"><span class="q-tag">LV100</span>
      <span class="group-member-label">群主</span><span class="user-label">头衔</span>
      <span class="text-ellipsis fixture-nickname">` + name + `</span></div>
    <div class="message-content__wrapper"><div class="msg-content-container container--others` +
      (personalization ? ' container--personalization' : '') + `">
      <div class="message-content"><span class="text-element"><span class="text-normal"></span></span></div>
    </div></div></div></div></div>`;
}

const chat = `<div class="fixture-chat aio"><div class="group-chat"><main class="chat-msg-area">
  <div class="chat-msg-area__vlist">` + row('physics', '琉璃同学') + row('skin', '星河同学', true) + row('plain', '示例') + `</div>
</main></div></div>`;

const settings = `<div class="layout-container"><div class="setting-layout">
  <aside class="setting-tab"><div class="nav-bar"><button class="nav-item"><span class="name">通用</span></button></div></aside>
  <div class="setting-main"><div class="setting-title"> 通用</div><div class="setting-main__content">
    <div class="q-scroll-view"></div></div></div>
</div></div>`;

const locators = {
  mode: '[data-liuli-setting="nameShadowMode"]',
  colorMode: '[data-liuli-setting="nameShadowColorMode"]',
  custom: '.liuli-name-shadow',
  md: '[data-liuli-markdown]',
  source: '#physics .text-normal'
};

const computedShadow = locator => locator.evaluate(el => getComputedStyle(el).textShadow);

async function waitForShadows(page, text, skin = text) {
  await page.waitForFunction(([nameShadow, skinShadow]) =>
    getComputedStyle(document.querySelector('#physics .fixture-nickname')).textShadow === nameShadow &&
    getComputedStyle(document.querySelector('#skin .fixture-nickname')).textShadow === skinShadow, [text, skin]);
}

async function writeSettings(page, changes) {
  await page.evaluate(([key, patch]) => {
    const current = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ ...current, ...patch }));
  }, [settingsKey, changes]);
}

async function waitForMode(page, mode, style) {
  await page.waitForFunction(([expected, layout]) =>
    (document.body.dataset.liuliNameShadow || 'default') === expected &&
    document.body.dataset.liuliChatStyle === layout, [mode, style]);
}

async function assertBadges(page) {
  const shadows = await page.locator('.user-name :is(.q-tag, .user-label, .group-member-label)').evaluateAll(
    badges => badges.map(badge => getComputedStyle(badge).textShadow));
  assert(shadows.length >= 6);
  assert(shadows.every(value => value === 'none'), shadows.join('; '));
}

async function assertMarkdown(page) {
  const message = page.locator(locators.source);
  await message.locator('h3').waitFor();
  assert.equal(await message.locator('math').count(), 2);
  assert.equal(await message.locator('math mfrac, math msub, math mtext').count(), 3);
  assert.equal(await message.locator('mtext').textContent(), '总');
  assert.equal(await message.locator('math').first().evaluate(el => el.namespaceURI), 'http://www.w3.org/1998/Math/MathML');
  assert.match(await message.locator('h3').textContent(), /物块A/);
  assert.equal(await message.locator('hr.ll-md-hr').count(), 1);
  assert.equal(await message.locator('ul li').count(), 2);
  assert.equal(await message.locator('br').count(), 0);
  assert.equal(await message.evaluate(el => {
    const bubble = el.closest('.msg-content-container');
    return el.scrollWidth <= el.clientWidth + 1 && bubble.scrollWidth <= bubble.clientWidth + 1;
  }), true);
}

async function assertScrollingAndEscaping(page) {
  const plain = page.locator('#plain .text-normal');
  const source = '```js\n' + 'const value = "'.padEnd(350, 'x') + '";\n```\n\\[\n' +
    ' x +'.repeat(100) + '1\n\\]\n\\(\\href{javascript:alert(1)}{<img src=x onerror=alert(2)>}\\)';
  await plain.evaluate((el, text) => { el.textContent = text; }, source);
  await plain.locator('pre').waitFor();
  const widths = await plain.evaluate(el => {
    const bounds = el.closest('.message-content__wrapper').getBoundingClientRect();
    const ancestors = [];
    for (let ancestor = el; ancestor && !ancestor.matches('.message-container'); ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      ancestors.push([ancestor.className, style.display, style.width, style.maxWidth, style.minWidth]);
    }
    return [...el.querySelectorAll('pre, .ll-math-block')].map(scrollable => ({
      natural: scrollable.scrollWidth, visible: scrollable.clientWidth,
      right: scrollable.getBoundingClientRect().right, limit: bounds.right, ancestors
    }));
  });
  assert.equal(widths.length, 2);
  for (const width of widths) {
    assert(width.natural > width.visible && width.right <= width.limit + 1, JSON.stringify(width));
  }
  assert.equal(await plain.locator('img, a, script, [onerror], [href]').count(), 0);
  assert.match(await plain.locator('mtext').last().textContent(), /\\href\{javascript:alert\(1\)\}/);
  await plain.evaluate(el => { el.textContent = '#话题，$5 和 $10'; });
  await page.waitForFunction(() => document.querySelector('#plain .text-normal').__llMdSeen === '#话题，$5 和 $10');
  assert.equal(await plain.locator('math, h1').count(), 0);
}

async function setRange(page, name, value) {
  await page.getByRole('slider', { name, exact: true }).fill(String(value));
}

async function runTheme(browser, boot, dark, output) {
  const label = dark ? 'dark' : 'light';
  const context = await browser.newContext({ viewport: { width: 980, height: 870 }, reducedMotion: 'reduce' });
  const errors = [];
  await context.route('**/*', async request => {
    const url = new URL(request.request().url());
    if (url.origin !== origin) {
      errors.push('Unexpected request to ' + url.href);
      await request.abort();
      return;
    }
    const fixture = url.pathname === '/settings' ? settings : chat;
    await request.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><meta charset="utf-8"><style>' + testCss + '</style><body q-platform="win32" q-theme="' +
        label + '" is-base-theme="true" class="q-theme-tokens-' + label + '"><div id="app">' + fixture + '</div></body>' });
  });

  async function open(route, title) {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + route);
    await page.evaluate(({ text, title }) => {
      for (const element of document.querySelectorAll('.text-normal')) {
        element.textContent = element.closest('#physics') ? text :
          element.closest('#skin') ? '**原样显示**' : '#话题，$5 和 $10';
      }
      document.title = title;
    }, { text: deepSeek, title });
    await page.evaluate(boot);
    await page.evaluate(() => window.SnowLoraLiuli.ready);
    return page;
  }

  try {
    const main = await open('/main#/main/message', '主窗口');
    const chatPage = await open('/chat#/chat', '独立聊天窗口');
    const panel = await open('/settings#/setting/settings/common', '琉璃设置');
    await panel.locator('.liuli-settings-nav').click();
    await panel.getByRole('tab', { name: '文字' }).click();
    await panel.locator(locators.mode).waitFor();
    assert.equal(await panel.locator(locators.custom).isVisible(), false);

    for (const page of [main, chatPage]) {
      await assertMarkdown(page);
      assert.equal(await page.locator('#skin .text-normal').textContent(), '**原样显示**');
      assert.equal(await page.locator('#skin .ll-inline-md, #skin .ll-md-rendered').count(), 0);
    }
    await assertScrollingAndEscaping(main);
    await panel.locator(locators.md).getByRole('button', { name: '关闭' }).click();
    for (const page of [main, chatPage]) {
      await page.waitForFunction(text => document.querySelector('#physics .text-normal').textContent === text, deepSeek);
      assert.equal(await page.locator('.ll-inline-md, .ll-md-has-block').count(), 0);
    }
    await panel.locator(locators.md).getByRole('button', { name: '开启' }).click();
    for (const page of [main, chatPage]) await assertMarkdown(page);

    const styles = [['classic', 'outside'], ['tim', 'outside'], ['tim', 'inside'], ['tg', 'inside']];
    for (const [style, senderPosition] of styles) {
      await writeSettings(chatPage, { chatStyle: style, timSenderPosition: senderPosition, nameShadowMode: 'default' });
      await Promise.all([waitForMode(main, 'default', style), waitForMode(panel, 'default', style)]);
      const inside = style === 'tg' || (style === 'tim' && senderPosition === 'inside');
      await main.waitForFunction(expected =>
        Boolean(document.querySelector('#physics .msg-content-container .user-name')) === expected, inside);
      const area = await computedShadow(main.locator('.chat-msg-area'));
      const classic = 'rgba(0, 0, 0, 0.78) 0px 1px 2px, rgba(0, 0, 0, 0.9) 0px 0px 1px';
      const originalName = style === 'classic' ? classic : inside ? 'none' : area;
      const originalSkin = style === 'classic' ? classic : area;
      await waitForShadows(main, originalName, originalSkin);
      await assertBadges(main);

      await panel.locator(locators.mode).getByRole('button', { name: '关闭' }).click();
      await waitForMode(main, 'off', style);
      await waitForShadows(main, 'none');
      await assertBadges(main);

      await panel.locator(locators.mode).getByRole('button', { name: '自定义' }).click();
      await waitForMode(main, 'custom', style);
      const bodyShadow = await main.locator('body').evaluate(el => el.style.getPropertyValue('--ll-name-shadow'));
      assert.match(bodyShadow, dark || style === 'classic' ? /rgba\(0, 0, 0,/ : /var\(--ll-halo-rgb/);
      await panel.locator(locators.colorMode).getByRole('button', { name: '自定义' }).click();
      const hex = panel.getByRole('textbox', { name: '阴影颜色十六进制值' });
      await hex.fill('red');
      await hex.press('Enter');
      assert.equal(await hex.getAttribute('aria-invalid'), 'true');
      await hex.fill('#123456');
      await setRange(panel, '角度', 270);
      await setRange(panel, '距离', 4);
      await setRange(panel, '模糊度', 2.5);
      await setRange(panel, '不透明度', 42);
      const expected = 'rgba(18, 52, 86, 0.42) 0px -4px 2.5px';
      await Promise.all([waitForShadows(main, expected), waitForShadows(chatPage, expected)]);
      assert.equal(await computedShadow(panel.locator('.liuli-shadow-preview__text').first()), expected);
      assert.equal(await computedShadow(panel.locator('.liuli-shadow-preview__badge').first()), 'none');
      await assertBadges(main);
      await assertBadges(chatPage);
      await panel.getByRole('button', { name: '柔和' }).click();
      assert.equal(await panel.getByRole('slider', { name: '不透明度' }).inputValue(), '45');
      await setRange(panel, '不透明度', 0);
      await waitForShadows(main, 'none');
      await panel.getByRole('button', { name: '恢复默认' }).click();
      await waitForMode(main, 'default', style);
      assert.equal(await panel.locator(locators.custom).isVisible(), false);
      await waitForShadows(main, originalName, originalSkin);
    }

    await panel.locator(locators.mode).getByRole('button', { name: '自定义' }).click();
    await panel.locator(locators.colorMode).getByRole('button', { name: '自定义' }).click();
    await panel.getByRole('textbox', { name: '阴影颜色十六进制值' }).fill('#385c86');
    await setRange(panel, '距离', 3);
    await panel.getByRole('tab', { name: '外观' }).click();
    const materialBlur = panel.locator('[data-liuli-material="blur"] input');
    await materialBlur.fill('20');
    await panel.waitForFunction(key => JSON.parse(localStorage.getItem(key)).blur === 20, settingsKey);
    const saved = await panel.evaluate(key => JSON.parse(localStorage.getItem(key)), settingsKey);
    assert.equal(saved.nameShadowMode, 'custom');
    assert.equal(saved.nameShadowColor, '#385c86');
    assert.equal(saved.nameShadowDistance, 3);
    await panel.getByRole('tab', { name: '文字' }).click();
    assert.equal(await panel.getByRole('slider', { name: '距离' }).inputValue(), '3');
    assert.equal(await panel.getByRole('textbox', { name: '阴影颜色十六进制值' }).inputValue(), '#385c86');
    assert.equal(await panel.locator('.liuli-name-shadow__preview.liuli-roles-preview').count(), 1);
    assert.equal(await panel.locator('.liuli-name-shadow__preview .liuli-roles-bubble--other').count(), 1);
    assert.equal(await panel.locator('.liuli-name-shadow__preview .liuli-roles-bubble--self').count(), 1);
    const previewColors = await panel.locator('.liuli-shadow-preview__text').evaluateAll(
      samples => samples.map(sample => getComputedStyle(sample).color));
    assert.equal(previewColors.length, 2);
    assert.equal(previewColors[0], previewColors[1]);
    assert.deepEqual(await panel.locator('.liuli-shadow-preview__badge').evaluateAll(
      badges => badges.map(badge => getComputedStyle(badge).textShadow)), ['none', 'none']);

    if (output) {
      await fs.mkdir(output, { recursive: true });
      await main.locator('.fixture-chat').screenshot({ path: path.join(output, 'markdown-' + label + '.png') });
      await panel.locator('[data-section="昵称文字阴影"]').screenshot({ path: path.join(output, 'name-shadow-' + label + '.png') });
    }
    assert.deepEqual(errors, []);
    console.log(label + ': MathML, blocks, overflow, Markdown storage, nickname modes in Classic/TIM/TG, live preview and settings passed');
  } finally {
    await context.close();
  }
}

(async () => {
  const { assets, source } = await loadResources(path.join(__dirname, '..'));
  const bootstrap = { assets, wallpaper, info: { host: 'native', versions: {} }, token: '[fixture]' };
  const boot = '(() => { const bootstrap = ' + JSON.stringify(bootstrap) + '; ' + source + '\n })()';
  const executablePath = process.argv[3];
  const output = process.argv[4];
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    for (const dark of [false, true]) await runTheme(browser, boot, dark, output);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
