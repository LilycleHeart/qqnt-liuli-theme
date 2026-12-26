'use strict';
// #71 — exercise the actual switch, CSS compiler and sender layout on isolated rows.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const source = read('renderer/index.js');
function slice(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const fn = name => slice('  function ' + name + '(', '\n  }') + '\n  }';
const css = [...slice('  const FILES = [', '  const STYLE_ID').matchAll(/'([^']+\.css)'/g)]
  .map(([, name]) => path.resolve(__dirname, '../assets', name))
  .filter(file => fs.existsSync(file)).map(file => fs.readFileSync(file, 'utf8')).join('\n');
const runtime = [
  "const DEFAULT_SOURCE = '#1d9bf0', LL_STORAGE_KEY = 'liuli-dsh-settings';",
  slice('  const STABLE_BODY_ATTRS = [', '  const DEFAULT_SETTINGS ='),
  slice('  const DEFAULT_SETTINGS =', '  async function loadSettings('),
  ...['llNormalizeColorSeed', 'applySettings', 'llSyncSettingControls', 'llSyncSettingDependencies',
    'llBuildSwitchRow', 'buildPinGroupSection', 'elementsWithin', 'isImageOnlyContent',
    'isVideoOnlyContent', 'moveSenderIntoBubble', 'groupMessages'].map(fn),
  "const ensureStyle = () => document.getElementById('theme');",
  'rawThemeCss = ' + JSON.stringify(css) + ';',
  'let llModeCfg = llNormalizeSettings({hideImageNames:true, showMessageTitles:false});',
  'let llSettingsApplied = false, llSuppressBroadcast = false;',
  'const panel = {...llModeCfg}, llPanelSettings = new Set([panel]);',
  'function syncSelectionContrast() {} function llApplyModeSettings() {} function syncBubbleWidth() {}',
  'function scheduleStick() {} function llApplyPinGroups() {} function llSyncColorSourceControls() {}',
  'function llSyncNameShadowControls() {}',
  'buildPinGroupSection(document.querySelector("aside"), panel);',
  'window.layout = cfg => applySettings({...llModeCfg,...cfg}, false);',
  'window.layout({});'
].join('\n');

const pic = '<span class="pic-element image"><img alt="" width="36" height="32"></span>';
const text = '<span class="text-element"><span class="text-normal">消息正文</span></span>';
function message(id, sender, body) {
  return '<div class="ml-item" id="' + id + '"><div class="message"><div class="message-container">' +
    '<span class="avatar-span" aria-label="' + sender + '"><span class="message-container__avatar">头像</span></span>' +
    '<div class="user-name" data-sender><span class="q-tag">群主</span><span class="text-ellipsis">' + sender + '</span></div>' +
    '<div class="message-content__wrapper"><div class="msg-content-container container--others">' +
    '<div class="message-content">' + body + '</div></div></div></div></div></div>';
}
async function exercise(browser) {
  const page = await browser.newPage({ viewport: {width: 940, height: 800} });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('http://fixture.test/', route => route.fulfill({contentType:'text/html', body:'<!doctype html>'}));
  await page.goto('http://fixture.test/');
  await page.setContent('<style>' + read('dev/fixtures/qq-native-message-layout.css') + '</style><style id="theme"></style>' +
    '<style>body{--avatar_size_2:32px;--font_size_2:14px;--line_height_2:20px} aside {width:480px} .chat-msg-area {width:680px}</style>' +
    '<body data-liuli-scope="main"><aside></aside><div class="chat-msg-area"><div class="ml-list">' +
    message('mixed','一',pic + text) + message('start','二',text) + message('follow','二',text) +
    message('picture','三',pic) + message('reply','四',text + '<span class="reply-element"><span class="user-name" id="quoted">引用者</span></span>') +
    '</div><div class="message__timestamp">14:32</div></div><div class="group-member"><div class="user-name" id="member">成员</div></div>');
  await page.addScriptTag({content: '(() => {' + runtime + '})();'});
  assert.deepEqual(errors, []);
  const option = key => page.locator('[data-liuli-setting="' + key + '"]');
  const always = option('hideAllNames');
  const isVisible = selector => page.locator(selector).first().isVisible();
  const click = enabled => always.locator('[data-setting-value="' + enabled + '"]').click();
  for (const [chatStyle,timSenderPosition] of [['tg','inside'],['tim','outside'],['tim','inside'],['classic','outside']]) {
    await page.evaluate(cfg => window.layout(cfg), {chatStyle, timSenderPosition});
    assert(await isVisible('#mixed [data-sender]'));
    assert(await isVisible('#start [data-sender]'));
    assert(!await isVisible('#picture [data-sender]'));
    const sender = await page.locator('#mixed [data-sender]').elementHandle();
    const geometry = await page.locator('#mixed .message-content').boundingBox();
    await click(true);
    assert.equal(await page.locator('[data-sender]:visible').count(), 0);
    for (const key of ['hideImageNames','showMessageTitles','showMessageIdentity','truncateMessageNames'])
      assert.equal(await option(key).isVisible(), false, key);
    for (const selector of ['#mixed .text-normal','#mixed .avatar-span','#quoted','#member','.message__timestamp'])
      assert(await isVisible(selector), selector);
    assert(await page.locator('#mixed .message-content').evaluate((n, old) => n.getBoundingClientRect().height === old.height, geometry));
    await page.locator('#mixed [data-sender] .text-ellipsis').evaluate(n => { n.textContent = '复用后的发送者'; });
    assert(!await sender.isVisible());
    await click(false);
    assert(await sender.isVisible(), 'sender node was not restored');
    assert.equal(await option('hideImageNames').locator('[data-setting-value="true"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await option('showMessageTitles').locator('[data-setting-value="false"]').getAttribute('aria-pressed'), 'true');
    assert(!await isVisible('#picture [data-sender]'));
    assert.deepEqual(errors, []);
    console.log('PASS', chatStyle, timSenderPosition, 'mixed, first, pure media, quoted, recycled and restored');
  }
  await page.close();
}
(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.argv[3] || undefined});
  try { await exercise(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
