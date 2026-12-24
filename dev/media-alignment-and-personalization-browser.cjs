'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('renderer/index.js');
const css = [...source.slice(source.indexOf('  const FILES = ['), source.indexOf('  const STYLE_ID'))
  .matchAll(/'([^']+\.css)'/g)].map(([, file]) => 'assets/' + file)
  .filter(file => fs.existsSync(path.join(root, file))).map(read).join('\n');
const native = read('dev/fixtures/qq-native-message-layout.css');
const compiler = source.slice(source.indexOf('  const STABLE_BODY_ATTRS = ['), source.indexOf('  let rawThemeCss ='));
const helper = name => {
  const start = source.indexOf(`  function ${name}(`);
  assert(start >= 0, name);
  return source.slice(start, source.indexOf('\n  }', start) + 4);
};
const setup = `body{margin:0!important;font:14px 'Microsoft YaHei UI',sans-serif;--avatar_size_2:32px;--font_size_1:12px;
--line_height_1:16px;--font_size_2:14px;--line_height_2:20px;--font_size_main_2:14px;--line_height_main_2:22px;
--ll-message-font-size:14px;--ll-name-font-size:14px;--ll-title-font-size:10px;--ll-acrylic:50,44,29;--ll-on-glass:#ddd;
--ll-brand:#aed;--ll-brand-rgb:170,238,221;--ll-shadow-rgb:0,0,0;--img-max-width:324px}
.chat-msg-area{width:720px}.avatar-native{width:32px;height:32px}.image-content,video,canvas{display:block}
*,*::before,*::after{animation:none!important;transition:none!important}`;
const text = value => `<span class="text-element"><span class="text-normal">${value}</span></span>`;
const photo = (width, height, content) => `<div class="pic-element image" style="width:${width}px;height:${height}px">${content ||
  `<img class="image-content" alt="" width="${width}" height="${height}" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">`}</div>`;
const sticker = '<div class="image market-face-element"><img class="image-content" alt="" width="75" height="56"></div>';
const lottie = '<div class="image lottie-face-element"><canvas width="96" height="70"></canvas></div>';
const video = '<div class="image video-element"><video width="185" height="85"></video></div>';
const nickname = '这是一个用于布局验证的很长的群聊昵称 Long display name';
const name = (badge = '', time = '') => `<div class="user-name"><div class="group-member-label q-tag q-tag--blue">${badge}</div><span class="text-ellipsis" style="white-space:pre">${nickname}</span>${time ? `<span class="send-time">${time}</span>` : ''}</div>`;
// Use the captured QQ nine-slice rules with a synthetic image and native-style tokens.
const skinImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><path fill="#852892" d="M0 0h36v36H0z"/><path fill="#ffbb00" d="M0 0h12v12H0zM24 0h12v12H24z"/></svg>');
const skinLayer = `<div class="personalization-bubble" style="--static-bg:url('${skinImage}');--borderImageSlice:12 fill;--borderImageWidth:12px"></div>`;
function row(id, payload, { side = 'others', classes = '', skin = false, sender = '', group = id, direct = false } = {}) {
  const direction = side === 'self' ? 'message-container--self message-container--align-right' : '';
  const skinClasses = skin ? `container--personalization${side === 'others' ? ' container--personalization-others' : ''}` : '';
  return `<div class="ml-item" id="${id}"><div class="message"><div class="message-native">
    <div class="message-container message-container--mix-or-markdown ${direction}"><span class="avatar-span" aria-label="${group}"><div class="message-container__avatar avatar-native"></div></span>${sender}
      <div class="message-content__wrapper"><div class="msg-content-container mix-message__container container--${side} ${classes} ${skinClasses}" ${skin ? 'style="--on_bubble_host_text:#2468ac;--on_bubble_guest_text:#519315;--bubble_guest_text:#519315"' : ''}>${skin ? skinLayer : ''}
        ${direct ? payload : `<div class="message-content mix-message__inner">${payload}</div>`}</div></div><div class="content-status"></div>
    </div></div></div></div>`;
}
const markup = [
  row('video', video, { group: 'media' }),
  row('skin-photo', photo(155, 78), { skin: true, classes: 'mix-message__container--pic', group: 'media' }),
  row('skin-sticker', sticker, { skin: true, classes: 'mix-message__container--market-face', group: 'media' }),
  row('skin-lottie', lottie, { skin: true, classes: 'markdown-message__container--lottie-face', group: 'media' }),
  row('fallback-sticker', sticker, { skin: true, group: 'media', direct: true }),
  row('fallback-lottie', lottie, { group: 'media' }),
  row('mixed', text('图文仍需内边距') + photo(84, 40), { skin: true }),
  row('mixed-sticker', sticker + text('表情旁的正文'), { skin: true }),
  row('skin-text', text('神秘'), { skin: true, sender: name('管理员'), group: 'skin' }),
  row('skin-next', text('下一条'), { skin: true, sender: name('管理员'), group: 'skin' }),
  row('skin-two-lines', text('Fixture<br>Second'), { skin: true, group: 'skin' }),
  row('skin-self', text('Fixture'), { skin: true, side: 'self', sender: name('管理员') }),
  row('skin-self-two-lines', text('Fixture<br>Second'), { skin: true, side: 'self' }),
  row('one', text('1'), { sender: name('群主', '18:57') }),
  row('two', text('泥马'), { sender: name('管理员', '18:57') }),
  row('self-text', text('我发的消息'), { side: 'self' }),
  row('portrait', photo(91, 147), { side: 'self', skin: true }),
  row('wide', photo(263, 85), { side: 'self', classes: 'mix-message__container--pic' }),
  row('long', photo(37, 148, '<canvas width="37" height="148"></canvas>'), { side: 'self', classes: 'mix-message__container--image' }),
  row('historical', photo(130, 65, '<div class="image"><img class="image-content" width="130" height="65" alt=""></div>'), { side: 'self' }),
  row('historical-image-class', '<div class="image"><img class="image-content" width="125" height="60" alt=""></div>',
    { side: 'self', classes: 'mix-message__container--image' }),
  row('loading', photo(112, 47, '<div class="image"></div>'), { side: 'self' })
].join('');
const runtime = `(() => {
  const llModeCfg = { chatStyle: 'tg', timSenderPosition: 'inside', hideImageNames: false };
  ${compiler}
  ${['elementsWithin', 'isImageOnlyContent', 'isVideoOnlyContent', 'moveSenderIntoBubble', 'groupMessages'].map(helper).join('\n')}
  window.applyCss = () => { document.getElementById('theme').textContent = compileActiveThemeCss(${JSON.stringify(css)}); };
  window.relayout = (mode, position = 'inside', root = document) => {
    Object.assign(llModeCfg, { chatStyle: mode, timSenderPosition: position });
    Object.assign(document.body.dataset, { liuliChatStyle: mode, liuliTimSenderPosition: position });
    window.applyCss();
    moveSenderIntoBubble(root);
    groupMessages(root === document ? undefined : [root]);
  };
  window.measure = id => {
    const row = document.getElementById(id), mc = row.querySelector('.message-container');
    const bubble = row.querySelector('.msg-content-container'), content = bubble.querySelector('.message-content');
    const media = bubble.querySelector('.pic-element, .video-element, .market-face-element, .lottie-face-element') || content;
    const name = row.querySelector('.user-name'), nick = name?.querySelector('.text-ellipsis'), badge = name?.querySelector('.q-tag'), time = name?.querySelector('.send-time');
    const skin = bubble.querySelector('.personalization-bubble');
    const text = bubble.querySelector('.text-normal');
    const range = document.createRange();
    if (text) range.selectNodeContents(text);
    const lines = text ? [...range.getClientRects()].filter(line => line.width > 0).map(line => line.toJSON()) : [];
    const rect = node => node?.getBoundingClientRect().toJSON();
    const box = getComputedStyle(bubble), person = name && getComputedStyle(name), frame = media && getComputedStyle(media);
    const slices = skin && getComputedStyle(skin, '::before');
    return { bubble: rect(bubble), content: rect(content), media: rect(media), overflow: frame?.overflow, radius: frame?.borderRadius,
      padding: box.padding, shadow: box.boxShadow, background: box.backgroundColor, skinDisplay: skin && getComputedStyle(skin).display,
      skin: rect(skin), skinSource: slices?.borderImageSource, corner: parseFloat(slices?.borderImageWidth),
      textColor: text && getComputedStyle(text).color, lines, skinName: name?.hasAttribute('data-liuli-skin-name'),
      isPicture: bubble.hasAttribute('data-liuli-image-only'), nonBubble: bubble.hasAttribute('data-liuli-non-bubble'),
      group: mc.dataset.liuliG, avatarGroup: mc.dataset.liuliAvatarG,
      named: bubble.hasAttribute('data-liuli-named'), outside: name?.parentElement === mc, gridArea: person?.gridArea, nameDisplay: person?.display,
      names: row.querySelectorAll('.user-name').length, name: rect(name), nick: rect(nick), badge: rect(badge), time: rect(time),
      nickScroll: nick?.scrollWidth, nickOverflow: nick && getComputedStyle(nick).textOverflow,
      timeFloat: time && getComputedStyle(time).float };
  };
})();`;
const close = (left, right, label) => assert(Math.abs(left - right) < .2, `${label}: ${left} vs ${right}`);
async function exercise(browser, avatarPosition) {
  const page = await browser.newPage({ viewport: { width: 760, height: 1000 } });
  try {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<!doctype html><style>${native}</style><style id="theme"></style><style>${setup}</style><body data-liuli-scope="main" data-liuli-avatar-position="${avatarPosition}">
      <div class="chat-msg-area"><div class="ml-list">${markup}</div></div></body>`);
    await page.addScriptTag({ content: runtime });
    const skinText = ['skin-text', 'skin-next', 'skin-two-lines', 'skin-self', 'skin-self-two-lines'];
    const skinned = ['mixed', 'mixed-sticker', ...skinText];
    const nativeSkin = await page.evaluate(ids => Object.fromEntries(ids.map(id => [id, window.measure(id)])), skinned);
    for (const [mode, position] of [['tg', 'inside'], ['tim', 'inside'], ['tim', 'outside'], ['classic', 'outside'], ['tg', 'inside']]) {
      await page.evaluate(([mode, position]) => window.relayout(mode, position), [mode, position]);
      const values = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ml-item')].map(row => [row.id, window.measure(row.id)])));
      for (const id of ['skin-photo', 'skin-sticker', 'skin-lottie', 'fallback-sticker', 'fallback-lottie']) {
        const sample = values[id];
        assert.equal(sample.padding, '0px', `${mode}/${id} padding`);
        close(sample.media.left, values.video.media.left, `${mode}/${id} left edge`);
        close(sample.media.left, values.mixed.bubble.left, `${mode}/${id} bubble grid`);
        if (sample.skinDisplay !== null) assert.equal(sample.skinDisplay, 'none', `${mode}/${id} empty skin`);
      }
      assert(values['fallback-sticker'].nonBubble && values['fallback-lottie'].nonBubble);
      for (const id of skinned) {
        const sample = values[id], reference = nativeSkin[id];
        assert.equal(sample.padding, reference.padding, `${mode}/${id} native skin padding`);
        assert.equal(values[id].shadow, 'none', `${mode}/${id} skin shadow`);
        assert.equal(values[id].background, 'rgba(0, 0, 0, 0)', `${mode}/${id} skin backing`);
        assert.notEqual(values[id].skinDisplay, 'none', `${mode}/${id} native skin`);
        assert.equal(values[id].isPicture, false);
        assert.equal(values[id].nonBubble, false);
      }
      for (const id of skinText) {
        const sample = values[id], reference = nativeSkin[id];
        close(sample.bubble.width - sample.content.width, reference.bubble.width - reference.content.width, `${mode}/${id} horizontal frame`);
        close(sample.content.left - sample.bubble.left, reference.content.left - reference.bubble.left, `${mode}/${id} text start`);
        close(sample.content.top - sample.bubble.top, reference.content.top - reference.bubble.top, `${mode}/${id} body inset above first line`);
        close(sample.bubble.height - sample.content.height, reference.bubble.height - reference.content.height, `${mode}/${id} vertical frame`);
        const lineCount = id.endsWith('two-lines') ? 2 : 1;
        assert.equal(sample.lines.length, lineCount, `${mode}/${id} number of painted text boxes`);
        assert(sample.lines[0].top - sample.content.top < sample.lines[0].height / 2, `${mode}/${id} blank line before text`);
        if (lineCount === 2) assert(sample.lines[1].top - sample.lines[0].top < sample.lines[0].height * 1.5);
        assert.equal(sample.skinSource, reference.skinSource);
        assert.equal(sample.corner, reference.corner);
        close(sample.bubble.left - sample.skin.left, reference.bubble.left - reference.skin.left, `${mode}/${id} nine-slice left outset`);
        close(sample.skin.right - sample.bubble.right, reference.skin.right - reference.bubble.right, `${mode}/${id} nine-slice right outset`);
        assert(sample.lines.every(line => line.left >= sample.skin.left + sample.corner - .2 &&
          line.right <= sample.skin.right - sample.corner + .2), `${mode}/${id} text overlaps the corner bands`);
        const tint = id.startsWith('skin-self') ? 'rgb(36, 104, 172)' : 'rgb(81, 147, 21)';
        if (mode !== 'classic') assert.equal(sample.textColor, tint, `${mode}/${id} skin foreground`);
      }
      assert.equal(values['self-text'].padding, mode === 'tg' ? '8px 13px' : '8px 10px');
      assert.equal(values.mixed.radius, '0px', 'Mixed-message frame inherited the pure-photo clip');
      for (const id of ['skin-sticker', 'skin-lottie', 'fallback-sticker', 'fallback-lottie'])
        assert.equal(values[id].radius, '0px', `${mode}/${id} sticker received picture clipping`);
      for (const id of ['portrait', 'wide', 'long', 'historical', 'loading']) {
        const sample = values[id];
        close(sample.media.right, values['self-text'].bubble.right, `${mode}/${id} right edge`);
        close(sample.media.right, sample.bubble.right, `${mode}/${id} frame edge`);
        assert.equal(sample.overflow, 'hidden');
        assert.equal(sample.radius, mode === 'tim' ? '8px' : mode === 'classic' ? '12px' : '14px');
        assert.equal(sample.isPicture, true);
      }
      const oldImage = values['historical-image-class'];
      close(oldImage.media.right, values['self-text'].bubble.right, `${mode}/historical image class right edge`);
      assert.equal(oldImage.overflow, 'hidden');
      assert.equal(oldImage.radius, values.historical.radius);
      for (const id of ['skin-text', 'skin-next']) {
        const sample = values[id];
        assert(sample.outside && !sample.named && sample.skinName && sample.names === 1);
        assert.equal(sample.gridArea, 'nickname');
      }
      assert.notEqual(values['skin-text'].nameDisplay, 'none');
      const following = values['skin-next'];
      assert.equal(following.nameDisplay === 'none', mode !== 'classic',
        `${mode}/${position} repeated sender (group=${following.group}, avatar group=${following.avatarGroup})`);
    }
    for (const full of [false, true]) for (const scrollTime of [false, true]) {
      const values = await page.evaluate(({ full, scrollTime }) => {
        document.body.toggleAttribute('data-liuli-full-message-names', full);
        document.body.toggleAttribute('data-liuli-scroll-time', scrollTime);
        window.applyCss();
        return ['one', 'two'].map(window.measure);
      }, { full, scrollTime });
      for (const result of values) {
        assert(result.badge.width >= 25 && result.badge.right < result.nick.left + .2,
          `Badge collapsed into the nickname (full=${full}, scrollTime=${scrollTime}, badge=${result.badge.width}px, gap=${result.nick.left - result.badge.right}px, header=${result.name.width}px)`);
        assert(result.nick.width >= 28, 'Nickname has no visible width');
        assert.equal(result.timeFloat, 'none');
        if (scrollTime) assert.equal(result.time.width, 0);
        else {
          assert(result.time.width >= 22, 'Time has no visible width');
          assert(result.nick.right < result.time.left + .2, 'Nickname overlaps time');
          assert(result.time.right <= result.name.right + .2, 'Time overflows the header');
        }
        assert.equal(result.nickOverflow, full ? 'clip' : 'ellipsis');
        if (!full) assert(result.nickScroll > result.nick.width + 20, 'Long nickname widened the truncated header');
        else assert(result.nick.width > 200, 'Full name mode failed to expand the header');
      }
    }
    const recycled = await page.evaluate(skinLayer => {
      const row = document.getElementById('one'), name = row.querySelector('.user-name');
      const bubble = row.querySelector('.msg-content-container'), wrapper = bubble.parentElement;
      const results = [];
      for (const [id, skin, mode] of [['one-skin', true, 'tg'], ['one-reused', false, 'tim'], ['one-classic', true, 'classic']]) {
        row.id = id;
        bubble.classList.toggle('container--personalization', skin);
        window.relayout(mode, 'inside', row);
        const before = window.measure(id);
        if (skin) bubble.insertAdjacentHTML('afterbegin', skinLayer);
        else bubble.querySelector('.personalization-bubble')?.remove();
        window.relayout(mode, 'inside', row);
        results.push({ ...window.measure(id), beforePadding: before.padding, sameNode: name === row.querySelector('.user-name'), nextIsWrapper: name.nextElementSibling === wrapper });
      }
      bubble.classList.remove('container--personalization');
      window.relayout('tg', 'inside', row);
      name.remove();
      window.relayout('tg', 'inside', row);
      const empty = window.measure(row.id);
      return { results, empty: [empty.names, empty.named] };
    }, skinLayer);
    assert.deepEqual(recycled.results.map(sample => [sample.sameNode, sample.names, sample.outside, sample.named, sample.nextIsWrapper, sample.skinName]),
      [[true, 1, true, false, true, true], [true, 1, false, true, false, false], [true, 1, true, false, true, true]]);
    for (const sample of recycled.results) assert.equal(sample.padding, sample.beforePadding, 'Late skin paint shifted its text');
    assert.deepEqual(recycled.empty, [0, false]);
    assert.deepEqual(errors, []);
    console.log(`PASS avatar=${avatarPosition}: media edges and frame clipping in TG/TIM/Classic, personalization and recycled nicknames, TG short headers with both settings`);
  } finally { await page.close(); }
}
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    for (const avatarPosition of ['bottom', 'top']) await exercise(browser, avatarPosition);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
