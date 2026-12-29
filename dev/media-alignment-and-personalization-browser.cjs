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
    return { bubble: rect(bubble), wrapper: rect(bubble.parentElement), content: rect(content), media: rect(media),
      margins: [box.marginTop, box.marginBottom], overflow: frame?.overflow, radius: frame?.borderRadius,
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
// QQ draws the frame six pixels outside the bubble. Checking the padding of
// one bubble alone misses collisions between the two independent image layers
// of adjacent messages, particularly when TIM combines their avatar tracks.
async function checkDecoratedRows(page) {
  const ids = ['frame-first','frame-short','frame-long'];
  const skinOptions = { skin:true, group:'framed' };
  const example = row(ids[0],text('测试文字'),{...skinOptions,sender:name('标签')}) +
    row(ids[1],text('？'),skinOptions) + row(ids[2],text('多行示例'.repeat(9)),skinOptions);
  await page.locator('.ml-list').evaluate((list,html) => list.insertAdjacentHTML('beforeend',html),example);
  for (const mode of ['tim','tg','classic']) {
    for (const scale of [80,100,140]) {
      const [first,short,long] = await page.evaluate(({ids,mode,scale}) => {
        document.body.toggleAttribute('data-liuli-scaled-bubbles',scale !== 100);
        document.body.style.setProperty('--ll-bubble-scale',String(scale/100));
        document.body.toggleAttribute('data-liuli-limit-bubbles',true);
        document.querySelector('.chat-msg-area').style.setProperty('--ll-message-max-width','156px');
        window.relayout(mode);
        return ids.map(window.measure);
      }, {ids,mode,scale});
      const label = mode + '/' + scale;
      assert(long.lines.length > 1 && long.bubble.width <= 156.1,label + ' long text escaped its width limit');
      if (mode === 'classic') {
        assert.deepEqual(short.margins,['0px','0px'],label + ' native spacing changed');
        continue;
      }
      assert(first.skin.top >= first.name.bottom,label + ' frame overlaps sender');
      assert(short.skin.top >= first.skin.bottom + 1 && long.skin.top >= short.skin.bottom + 1,label + ' frames overlap');
      assert(short.bubble.width >= 48,label + ' single glyph crushed the corners');
      for (const sample of [first,short,long]) {
        assert(sample.skin.top >= sample.wrapper.top - .1 && sample.skin.bottom <= sample.wrapper.bottom + .1,
          label + ' frame not reserved by the flex row');
        assert(sample.lines.every(line => line.left - sample.skin.left >= 20 && sample.skin.right - line.right >= 20),
          label + ' text touches the artwork');
      }
    }
  }
  const changed = await page.evaluate(() => {
    window.relayout('tim');
    const el = document.querySelector('#frame-short .personalization-bubble');
    el.style.setProperty('--borderImageSlice','40 42 71 85 fill');
    el.style.setProperty('--borderImageWidth','13.6px 14.3px 24.1px 28.9px');
    const sample = () => {
      const a=getComputedStyle(el,'::before'), b=getComputedStyle(el,'::after');
      return [window.measure('frame-short').skin, a.borderImageSource, b.borderImageSource,
        a.borderImageSlice, b.borderImageSlice, a.borderImageWidth, b.borderImageWidth, getComputedStyle(el).transform];
    };
    const frames=[sample()];
    for (const color of ['red','blue']) {
      el.style.setProperty('--border-image-source','linear-gradient('+color+',transparent)');
      frames.push(sample());
    }
    return frames;
  });
  const initial = changed[0];
  assert.equal(initial[7],'matrix(-1, 0, 0, 1, 0, 0)');
  for (const frame of changed) {
    assert.deepEqual(frame[0],initial[0], 'frame change moved the message');
    assert.equal(frame[1],initial[1], 'animation replaced the static skin');
    assert.equal(frame[3],frame[4]);
    assert.equal(frame[5],frame[6]);
  }
  assert.equal(new Set(changed.map(x=>x[2])).size,3, 'animation layer was lost');
}
// A window under the text can be entirely opaque while the frame is broken
// outside it. Use an artificial, disconnected skin and inspect the entire
// interior, including the strips between the paper and the animated edges.
async function checkComicFill(page, mode) {
  const paper = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="112">' +
    '<rect x="41" y="36" width="48" height="42" fill="#dbcaae"/></svg>';
  const frame = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="112">' +
    '<path fill="#056aab" d="M0 4h128v26H0zM0 98h128v10H0z"/></svg>');
  const target = 'https://liuli.test/bubble.ios.2010605.static.zip/test.png';
  const control = target.replace('2010605.', '20106050.');
  await page.route('https://liuli.test/**', route => route.fulfill({contentType:'image/svg+xml',body:paper}));
  const html = row('comic-left',text('？'),{skin:true}) +
    row('comic-right',text('两行<br>示例'),{skin:true,side:'self'}) +
    row('transparent',text('对照'),{skin:true});
  await page.locator('.ml-list').evaluate((list,html) => {
    list.style.setProperty('background-color','#ff00ff','important');
    list.innerHTML=html;
  },html);
  const boxes = await page.evaluate(async ({target,control,frame,mode})=>{
    await Promise.all([target,control,frame].map(src=>{const img=new Image();img.src=src;return img.decode();}));
    window.relayout(mode);
    return [...document.querySelectorAll('.personalization-bubble')].map((n,i)=>{
      n.style.setProperty('--static-bg','url("'+(i===2?control:target)+'")');
      n.style.setProperty('--border-image-source','url("'+frame+'")');
      n.style.setProperty('--borderImageSlice','40 42 71 85 fill');
      n.style.setProperty('--borderImageWidth','13.6px 14.3px 24.1px 28.8px');
      const a=getComputedStyle(n,'::before'),b=getComputedStyle(n,'::after'),s=getComputedStyle(n);
      return {r:n.getBoundingClientRect().toJSON(),fill:s.borderImageSource===a.borderImageSource,
        native:a.borderImageSource!=='none'&&b.borderImageSource!=='none'&&a.borderImageSource!==b.borderImageSource};
    });
  },{target,control,frame,mode});
  assert(boxes.every(b=>b.native));
  assert.deepEqual(boxes.map(b=>b.fill),[true,true,false]);
  const png=await page.screenshot({scale:'css'});
  const holes=await page.evaluate(async ({data,boxes})=>{
    const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    return boxes.map(({r})=>{
      let gaps=0;
      for(let y=Math.ceil(r.top+4);y<Math.floor(r.bottom-3);y++){
        for(let x=Math.ceil(r.left+1);x<Math.floor(r.right-1);x++){
          const k=(y*canvas.width+x)*4;
          if(pixels[k]>240&&pixels[k+1]<15&&pixels[k+2]>240)gaps++;
        }
      }
      return gaps;
    });
  },{data:png.toString('base64'),boxes});
  assert.deepEqual(holes.slice(0,2),[0,0],mode + ': wallpaper leaked through the frame');
  assert(holes[2]>100,'unrelated skins must keep their transparent regions');
  const reset=await page.locator('#comic-left .personalization-bubble').evaluate((n,src)=>{
    n.style.setProperty('--static-bg','url("'+src+'")');
    return getComputedStyle(n).borderImageSource;
  },control);
  assert.equal(reset,'none','recycling a comic bubble retained its backing');
  await page.unroute('https://liuli.test/**');
}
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
        assert.deepEqual(sample.margins,['0px','0px'], `${mode}/${id} empty decoration gap`);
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
    assert.deepEqual(recycled.results.map(s=>s.margins),[['6px','6px'],['0px','0px'],['0px','0px']]);
    assert.deepEqual(recycled.empty, [0, false]);
    await checkDecoratedRows(page);
    for (const mode of ['tim','tg','classic']) await checkComicFill(page,mode);
    assert.deepEqual(errors, []);
    console.log(`PASS avatar=${avatarPosition}: media edges, TG/TIM/Classic, animated frame spacing, comic interior pixels, recycled skins and nicknames`);
  } finally { await page.close(); }
}
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    for (const avatarPosition of ['bottom', 'top']) await exercise(browser, avatarPosition);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
