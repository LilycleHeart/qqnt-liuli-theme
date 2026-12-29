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
// QQ 9.9.36 switches a native animated face between a cover and a canvas.
const animated = '<div class="lottie"><div class="lottie-container"><canvas width="120" height="120"></canvas></div></div>';
const cover = animated.replace('<canvas width="120" height="120"></canvas>', '<img class="lottie-cover" width="120" height="120">');
const face = '<span class="face-element"><img class="face-element__icon" width="20" height="20"></span>';
const inline = '<span class="text-element text-element--other">' +
  face.replace('class="face-element__icon"', 'data-role="qqFace"') + '</span>';
const lottie = 'mix-message__container mix-message__container--lottie-face';
function message(id, sender, body, classes = 'mix-message__container') {
  return '<div class="ml-item" id="' + id + '"><div class="message"><div class="message-container">' +
    '<span class="avatar-span" aria-label="' + sender + '"><span class="message-container__avatar">头像</span></span>' +
    '<div class="user-name" data-sender><span class="q-tag group-member-label">管理员</span><span class="user-label">头衔</span><span class="text-ellipsis">' + sender + '</span></div>' +
    '<div class="message-content__wrapper"><div class="msg-content-container container--others ' + classes + '">' +
    '<div class="message-content mix-message__inner">' + body + '</div></div></div></div></div></div>';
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
    message('native','五',animated,lottie) + message('cover','六',cover,'markdown-message__container--lottie-face') +
    message('relay','接力',animated.replace('class="lottie"', 'class="lottie is-relay-sticker--self"'),lottie) +
    message('wrapped','包装',cover,lottie) +
    message('direct','七',face) + message('inline','八',inline + ' ' + face) +
    message('caption','九',animated + text,lottie) + message('text-face','十',inline + text) +
    message('face-reply','十一','<span class="reply-element">引用</span>' + animated,lottie) +
    message('unknown','十二','<span class="face-element"><img alt="unknown"></span>') +
    message('other-animation','十三',animated) + message('emoji-text','十四','🙂') +
    message('face-caption','十五',inline + '还有文字') +
    '</div><div class="message__timestamp">14:32</div></div><div class="group-member"><div class="user-name" id="member">成员</div></div>');
  await page.evaluate(() => {
    const wrapper = document.querySelector('#wrapped .message-content__wrapper');
    wrapper.prepend(document.querySelector('#wrapped [data-sender]'));
  });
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
    for (const id of ['native', 'cover', 'relay', 'wrapped', 'direct', 'inline']) {
      assert.equal(await isVisible('#' + id + ' [data-sender]'), false, id + ' sender');
      assert.equal(await page.locator('#' + id + ' [data-sender] > :visible').count(), 0, id + ' badges');
      assert(await isVisible('#' + id + ' .message-content'), id + ' payload');
    }
    for (const id of ['caption', 'text-face', 'face-caption', 'face-reply', 'unknown', 'other-animation', 'emoji-text'])
      assert(await isVisible('#' + id + ' [data-sender]'), id + ' sender was hidden');
    const native = await page.locator('#native [data-sender]').elementHandle();
    await page.evaluate(() => window.layout({ hideImageNames: false, showMessageTitles: true }));
    assert(await native.isVisible(), 'disabling must restore the original native sender');
    for (const name of ['.q-tag', '.user-label', '.text-ellipsis'])
      assert(await isVisible('#native [data-sender] ' + name), name + ' not restored');
    await page.evaluate(() => window.layout({ hideImageNames: true, showMessageTitles: false }));
    assert(!await native.isVisible(), 're-enabling must hide the same sender');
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
    console.log('PASS', chatStyle, timSenderPosition, 'native QQ faces, mixed, pure media, quoted, recycled and restored');
  }
  await page.close();
}
(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.argv[3] || undefined});
  try { await exercise(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
