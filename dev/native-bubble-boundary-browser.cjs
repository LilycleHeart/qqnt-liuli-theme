'use strict';
// Use the real renderer against native QQ layout CSS and synthetic messages.
// The baseline is the same DOM before injecting the theme, not a list of
// hard-coded QQ defaults. No private messages or decoration assets are used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const native = fs.readFileSync(path.join(__dirname, 'fixtures/qq-native-message-layout.css'), 'utf8');
const literal = '**原样** 和 `code`';
const tokens = `<style id="color-tokens">
  .q-theme-tokens-dark{--text_primary:#ddd;--text_secondary:#bbb;--text_link:#2797ef;--bubble_guest_text:#abc;
    --on_bubble_host_text:#eee;--icon_primary:#ccc}
  .q-theme-tokens-light{--text_primary:#111;--text_secondary:#333;--text_link:#047;--bubble_guest_text:#567;
    --on_bubble_host_text:#888;--icon_primary:#222}
  </style><style id="mix-tokens">.q-theme-tokens-dark{--nt_text_primary_2_90_2_alpha:#aabbcc}
  .q-theme-tokens-light{--nt_text_primary_2_90_2_alpha:#112233}</style>`;
const layout = `html,body{margin:0;font-family:monospace;--avatar_size_2:32px;--font_size_1:12px;
 --line_height_1:16px;--font_size_2:14px;--line_height_2:20px;--font_size_main_2:15px;--line_height_main_2:23px}
 .chat-msg-area{width:760px} .user-name{color:var(--text_secondary)}
 .message-container__avatar{width:32px;height:32px}
 .q-tag{color:var(--text_primary)}.text-element--at{color:var(--text_link)}
 .container--self .message-content{text-align:right}
 .mix-message__inner{white-space:pre-wrap}
 .marker{color:var(--nt_text_primary_2_90_2_alpha)}
 .container--personalization .personalization-bubble::after{animation:qq-decoration 3s linear infinite}
 @keyframes qq-decoration{0%{opacity:.99}100%{opacity:1}}`;
function message(id, self, skin) {
  const side=self?'self':'others';
  const text = id==='long' ? '跨越主题宽度限制的长文本'.repeat(8) : literal;
  return `<div class="ml-item" id="${id}"><div class="message"><div class="message-native">
    <div class="message-container message-container--mix-or-markdown message-container--${side} ${self?'message-container--align-right':''}">
      <div class="avatar-span" aria-label="sender"><div class="message-container__avatar"></div></div>
      <div class="user-name"><span class="q-tag group-member-label q-tag--blue">LV</span><span class="text-ellipsis">发送者</span><span class="user-label">标签</span></div>
      <div class="message-content__wrapper"><div class="msg-content-container mix-message__container container--${side}${skin?' container--personalization':''}"
        style="--bubble_guest_text:#24486c;--on_bubble_host_text:#a7257f">
        <div class="message-content mix-message__inner"><span class="text-element"><span class="text-normal">${text}</span><a class="text-link">链接</a><span class="text-element--at">@示例</span><span class="marker">标记</span><span class="gray" style="color:rgb(128,128,128)">灰</span></span></div>
      </div></div><div class="content-status"></div>
    </div></div></div></div>`;
}
const fixture = '<!doctype html><meta charset="utf-8"><style>'+native+'</style>'+tokens+'<style>'+layout+'</style>' +
  '<body class="q-theme-tokens-dark" q-platform="win32" q-theme="dark"><div id="app"><div class="aio">' +
  '<div class="chat-msg-area"><div class="ml-list">'+message('guest',false,true)+message('host',true,true)+
  message('long',false,true)+message('ordinary',false,false)+'</div></div></div></div>';
const measure = id => {
  const root = document.getElementById(id);
  const result={};
  for(const part of ['.message','.message-container','.message-content__wrapper','.msg-content-container',
    '.message-content','.text-element','.text-normal',
    '.text-link','.text-element--at','.marker','.gray','.avatar-span']) {
    const node=root.querySelector(part), s=getComputedStyle(node);
    result[part] = {};
    for (const key of ['display','position','color','fontSize','lineHeight','fontFamily','fontWeight','letterSpacing',
      'textShadow','textAlign','whiteSpace','wordBreak','overflowWrap','padding','margin','borderRadius','backgroundColor',
      'width','minWidth','maxWidth','height','minHeight','boxShadow','boxSizing','filter','backdropFilter']) result[part][key]=s[key];
    // Hiding the external sender can shorten the row or release grid space.
    if(part==='.message'||part==='.message-container')delete result[part].height;
    if(part==='.message-content__wrapper')delete result[part].width;
  }
  return result;
};

async function exercise(browser,source,assets,version) {
  const page=await browser.newPage({viewport:{width:900,height:1000}});
  page.setDefaultTimeout(5500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try {
    await page.route('https://native.test/**',r=>r.fulfill({contentType:'text/html',body:fixture}));
    await page.goto('https://native.test/renderer/index.html#/main/message');
    const configure={chatStyle:'tim',timSenderPosition:'inside',avatarPosition:'top',hideAllNames:true,
      showMessageTitles:false,showMessageIdentity:false,nameShadowMode:'custom',nameShadowColor:'#e19355',
      selfTextAlign:'left',bubbleScale:140,bubbleMaxWidth:40,messageFontSize:24,titleFontSize:14,nameFontSize:14};
    const ids=['guest','host','long'];
    const reference={};
    const setMode=mode=>page.evaluate(mode=>{
      document.body.className='q-theme-tokens-'+mode;
      document.body.setAttribute('q-theme',mode);
    },mode);
    for(const mode of ['light','dark']) {
      await setMode(mode);
      reference[mode]={};
      for(const id of ids)reference[mode][id]=await page.evaluate(measure,id);
    }
    await page.evaluate(cfg=>{
      localStorage.setItem('liuli-dsh-settings',JSON.stringify(cfg));
      localStorage.setItem('liuli-font','Comic Sans MS');
      localStorage.setItem('liuli-md-render','1');
      window.originalSender=document.querySelector('#ordinary .user-name');
    },configure);
    const payload={assets,wallpaper:'',token:'[test]',info:{host:'native',themeVersion:version,versions:{}}};
    await page.evaluate('(()=>{const bootstrap='+JSON.stringify(payload)+';\n'+source+'\n})()');
    await page.evaluate(()=>window.SnowLoraLiuli.ready);
    const ordinary=page.locator('#ordinary .msg-content-container');
    await page.waitForFunction(()=>document.querySelector('#ordinary .ll-md-rendered'));
    assert.equal(await ordinary.locator('.text-normal').evaluate(n=>getComputedStyle(n).fontSize),'24px');
    assert.equal(await ordinary.locator('.user-name').count(),1);
    const check=async mode=>{
      for(const id of ids) {
        const measured=await page.evaluate(measure,id);
        for(const [part,data] of Object.entries(measured))
          assert.deepEqual(data,reference[mode][id][part],mode+'/'+id+'/'+part+' must retain native presentation');
        assert.equal(await page.locator('#'+id+' .text-normal').textContent(),id==='long'?'跨越主题宽度限制的长文本'.repeat(8):literal);
      }
    };
    await check('dark');
    const caption = page.locator('#guest .message-container > .user-name');
    assert.equal(await caption.count(),1);
    assert.equal(await caption.isVisible(),false,'global hide must include the external name');
    const update = cfg=>page.evaluate(cfg=>window.dispatchEvent(new StorageEvent('storage',{
      key:'liuli-dsh-settings',newValue:JSON.stringify(cfg)
    })),cfg);
    await update({...configure,hideAllNames:false});
    await caption.waitFor({state:'visible'});
    for(const badge of ['.q-tag','.user-label']) assert.equal(await caption.locator(badge).isVisible(),false);
    await update({...configure,hideAllNames:false,showMessageTitles:true,showMessageIdentity:true});
    for(const badge of ['.q-tag','.user-label']) await caption.locator(badge).waitFor({state:'visible'});
    assert(await caption.evaluate(n=>getComputedStyle(n).fontFamily===getComputedStyle(document.body).fontFamily));
    assert.equal(await caption.evaluate(n=>getComputedStyle(n).fontSize),'14px');
    assert.equal(await caption.locator('.q-tag').evaluate(n=>getComputedStyle(n).fontSize),'14px');
    assert.equal(await page.locator('#host .user-name').isVisible(),false);
    await check('dark');
    await update(configure);
    // Start with a themed, already rendered row. QQ then supplies the class,
    // the skin node and, later, several updates to the animated layer.
    for(let cycle=0;cycle<2;cycle++){
      await ordinary.evaluate(n=>n.classList.add('container--personalization'));
      await page.waitForFunction(()=>document.querySelector('#ordinary [data-liuli-native-bubble]')&&
        !document.querySelector('#ordinary .ll-md-rendered'));
      assert.equal(await ordinary.locator('.text-normal').textContent(),literal);
      assert(await page.evaluate(()=>window.originalSender===document.querySelector('#ordinary .message-container > .user-name')));
      assert.equal(await ordinary.locator('.gray').evaluate(n=>n.style.color),'rgb(128, 128, 128)');
      assert.equal(await page.locator('#ordinary [data-liuli-color],#ordinary [data-liuli-fg],#ordinary .ll-inline-md').count(),0);
      // The captured native grid transitions for 300ms when a late skin
      // restores QQ's layout. Never wait for the continuous skin animation.
      await page.locator('#ordinary .message-container').evaluate(n=>Promise.allSettled(
        n.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished)));
      const actual=await page.evaluate(measure,'ordinary');
      for (const key of Object.keys(actual)) assert.deepEqual(actual[key],reference.dark.guest[key],key);
      await ordinary.evaluate(n=>{
        const layer=document.createElement('div');
        layer.className='personalization-bubble';
        layer.style.cssText='--static-bg:linear-gradient(transparent,white);--borderImageSlice:40 42 71 85 fill;--borderImageWidth:13px 14px 24px 29px';
        n.prepend(layer);
      });
      const art=await ordinary.locator('.personalization-bubble').evaluate(async n=>{
        const before=getComputedStyle(n,'::before').borderImageSource;
        const values=new Set();
        for(const color of ['red','green','blue']){
          n.style.setProperty('--border-image-source','linear-gradient('+color+',transparent)');
          await new Promise(resolve=>requestAnimationFrame(resolve));
          values.add(getComputedStyle(n,'::after').borderImageSource);
        }
        return [getComputedStyle(n).borderImageSource,values.size,before===getComputedStyle(n,'::before').borderImageSource,
          getComputedStyle(n,'::after').animationPlayState];
      });
      assert.deepEqual(art,['none',3,true,'running']);
      if (!cycle) {
        const animationState=await ordinary.evaluate(async n=>{
          const layer=n.querySelector('.personalization-bubble');
          const image=document.createElement('img');
          image.src='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
          layer.append(image);
          await image.decode();
          window.dispatchEvent(new Event('blur'));
          await new Promise(r=>setTimeout(r,140));
          const result = [window.__liuliBackgroundPerformance.suspended,!!n.querySelector('[data-liuli-static-frame]'),
            getComputedStyle(image).display!=='none',...layer.getAnimations({subtree:true}).map(a=>a.playState)];
          window.dispatchEvent(new Event('focus'));
          image.remove();
          return result;
        });
        assert.deepEqual(animationState,[true,false,true,'running']);
      }
      await ordinary.evaluate(n=>{n.firstElementChild.remove();n.classList.remove('container--personalization');});
      await page.waitForFunction(()=>document.querySelector('#ordinary .ll-md-rendered')&&
        !document.querySelector('#ordinary [data-liuli-native-bubble]'));
      assert.equal(await ordinary.locator('.user-name').count(),1);
    }
    for (const mode of ['light','dark']) {
      await setMode(mode);
      for (const chatStyle of ['classic','tg','tim']) {
        await page.evaluate(cfg=>window.dispatchEvent(new StorageEvent('storage',{key:'liuli-dsh-settings',newValue:JSON.stringify(cfg)})),
          {...configure,chatStyle,bubbleScale:80,avatarPosition:'bottom',messageFontSize:12});
        await page.waitForFunction(style=>document.body.dataset.liuliChatStyle===style,chatStyle);
        await check(mode);
      }
    }
    assert.deepEqual(errors,[]);
    console.log('PASS native styles, inherited font/colors, row reuse, original text and animated decoration');
  } finally {await page.close()}
}
(async()=>{
  const {source,assets,version}=await require('../resources.cjs')(root);
  const browser=await chromium.launch({headless:true,executablePath:process.argv[3]||undefined});
  try{await exercise(browser,source,assets,version)}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
