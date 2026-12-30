'use strict';
// Full renderer, separate settings window, synthetic QQ toolbar/actions only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const output = process.argv[4];
const key = 'liuli-layout';
// Existing layout without a navigation preference should get the default
// without overwriting counts, hidden items or unrelated settings.
const initial = { classicNavCount:6, navHidden:['上:空间'], barOrder:['图片'], custom:'keep' };
const menu = `<!DOCTYPE html><meta charset="utf-8"><style>
  html,body,#app{margin:0;height:100%;font:14px 'Microsoft YaHei UI',sans-serif}
  .global-container{display:flex;flex-direction:column;height:100vh;overflow:hidden}
  .container-content{flex:1;display:flex;min-height:0}.container-content-view{flex:1}
  .sidebar,.sidebar-wrapper,.sidebar-nav{display:flex;height:100%;flex-direction:column;position:relative}
  .sidebar{overflow:hidden}.nav-item,.func-menu__item{width:34px;height:34px;background:none;border:none}
  .nav-item svg,.icon-item svg{width:20px;height:20px}.icon-item{width:32px;height:32px}
</style><body q-platform="win32" q-theme="dark"><div id="app"><div class="global-container container--narrow">
  <div class="container-content"><aside class="container-sidebar sidebar"><div class="sidebar-nav">
    <div class="sidebar-wrapper" role="toolbar"><div class="sidebar__upper"><div class="nav sidebar__nav"></div></div>
    <div class="sidebar__lower"><div class="sidebar__menu"></div></div></div></div></aside>
    <main class="container-content-view"></main></div></div></div></body>`;
const settings = `<!DOCTYPE html><meta charset="utf-8"><style>
  html,body,#app,.setting-layout,.setting-main,.setting-main__content,.q-scroll-view{margin:0;height:100%}
  .setting-layout{display:flex}.setting-tab{width:160px}.setting-main{flex:1;min-width:0;position:relative}
  .setting-title{height:69px}.wrapper{height:calc(100% - 70px)}
</style><body q-platform="win32" q-theme="dark"><div id="app"><div class="setting-layout">
  <aside class="setting-tab"><div class="nav-bar"><div class="nav-item nav-item-active"><span class="name">通用</span></div></div></aside>
  <section class="setting-main"><div class="setting-title"><div class="icon-area"></div>通用</div>
  <div class="wrapper layout-center"><div class="setting-main__content"><div class="q-scroll-view"></div></div></div>
  </section></div></div></body>`;

function mountNative() {
  const q=s=>document.querySelector(s), tools=q('.sidebar__menu');
  const icon='<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M3 6h18v12H3z"/></svg>';
  window.actions=[];
  for (const [index,label] of ['消息 12条未读','联系人','空间','更多'].entries()) {
    const b=document.createElement('button');
    b.className=index===3?'nav-item nav-item-more':'nav-item';
    b.setAttribute('aria-label',label);
    b.innerHTML='<div class="tab-item-img-highlight__eyes"><svg><circle r="1"/></svg></div>'+
      '<div class="tab-item-img-normal">'+icon+'</div>';
    b.onclick=()=>actions.push(label);
    q('.sidebar__nav').appendChild(b);
  }
  const config=Object.fromEntries(['邮箱','文件','收藏','调色盘','我的手机','更多'].map((label,id)=>[id,{label,id}]));
  const component={
    vnode:{el:tools},setupState:{allMenuConfig:config},isUnmounted:false,
    ctx:{items:[config[0],config[4],config[5]],hMenuItems:[config[1],config[2],config[3]],
      getSideBarMenuItems:()=>[0,1,2,3],switchHMenuItem(){throw Error('wrote native pin settings')}},
    proxy:{$forceUpdate(){
      tools.replaceChildren();
      for(const item of component.ctx.items) {
        const b=document.createElement('div');
        b.className='func-menu__item'+(item.label==='更多'?' func-menu-more-component':'');
        b.setAttribute('aria-label',item.label);
        b.innerHTML='<button class="icon-item">'+icon+'</button>';
        b.onclick=()=>actions.push(item.label);
        tools.appendChild(b);
      }
    }}
  };
  q('#app')._vnode={component};
  component.proxy.$forceUpdate();
}

async function run() {
  const {source,assets,version}=await require('../resources.cjs')(root);
  const bootstrap={assets,wallpaper:'',token:'[fixture]',info:{host:'native',themeVersion:version,versions:{}}};
  const browser=await chromium.launch({headless:true,executablePath:process.argv[3]||undefined});
  try {
    const context=await browser.newContext({viewport:{width:328,height:896},deviceScaleFactor:1.5,reducedMotion:'reduce'});
    const errors=[];
    context.setDefaultTimeout(6000);
    context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
    await context.route('**/*',r=>r.request().url().startsWith('https://liuli.test/') ?
      r.fulfill({contentType:'text/html',body:r.request().url().includes('settings.html')?settings:menu}):r.abort());
    const boot=async page=>{
      await page.evaluate('(()=>{const bootstrap='+JSON.stringify(bootstrap)+';\n'+source+'\n})()');
      await page.evaluate(()=>window.SnowLoraLiuli.ready);
    };
    const page=await context.newPage();
    await page.goto('https://liuli.test/index.html#/main/message');
    await page.evaluate(([key,initial])=>{
      localStorage.setItem(key,JSON.stringify(initial));
      localStorage.setItem('liuli-layout-seen',JSON.stringify({nav:['上:已卸载的入口']}));
    },[key,initial]);
    await page.evaluate(mountNative);
    await boot(page);
    const panel=page.locator('.liuli-dock-popover');
    const nav=label=>page.locator('.sidebar__nav > .nav-item[aria-label^="'+label+'"]');
    const tool=label=>page.locator('.sidebar__menu .func-menu__item[aria-label="'+label+'"]');
    const action=(box,name)=>box.getByRole('button',{name,exact:true});
    const cfg=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
    const open=async()=>{await nav('消息').click({button:'right'});await panel.waitFor()};
    const fit=async()=>assert.deepEqual(await panel.evaluate(n=>{
      const b=n.getBoundingClientRect();
      const top=document.querySelector('.sidebar-wrapper').getBoundingClientRect().top;
      const bad=[n,...n.querySelectorAll('.liuli-lo-row,.liuli-dock-states,.liuli-mode-row')].filter(el=>el.scrollWidth>el.clientWidth+1)
        .map(el=>[el.className,el.scrollWidth,el.clientWidth]);
      if (b.x<0 || b.y<0 || b.right>innerWidth || b.bottom>top+0.5) bad.push([innerWidth,b.x,b.y,b.right,b.bottom,top]);
      return bad;
    }),[],'editor clipped or obstructing the bottom bar');
    const snapshot=async(name,locator)=>{
      if(!output)return;
      fs.mkdirSync(output,{recursive:true});
      await locator.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
    };
    await open();
    await fit();
    await snapshot('dock-editor',panel);
    assert.equal(await panel.locator('.liuli-lo-row').count(),7);
    assert.equal(await panel.getByText('已卸载的入口').count(),0);
    assert.equal(await panel.locator('[data-order-key="上:消息"] .liuli-lo-icon path').count(),1);
    assert.equal(await action(panel,'隐藏空间').getAttribute('aria-pressed'),'true');
    assert.deepEqual(await cfg(),initial,'opening must not write preferences');
    await page.setViewportSize({width:240,height:650});
    await page.waitForFunction(()=>document.querySelector('[aria-label="收起我的手机"]')?.getAttribute('aria-pressed')==='true');
    await action(panel,'收起我的手机').click();
    await page.setViewportSize({width:328,height:896});
    await page.waitForFunction(()=>document.querySelector('[aria-label="常驻邮箱"]')?.getAttribute('aria-pressed')==='true');
    assert.equal(await tool('我的手机').getAttribute('data-liuli-nav-slot'),'extra');
    assert.deepEqual((await cfg()).classicNavFolded,['下:我的手机']);
    await action(panel,'常驻我的手机').click();
    await tool('我的手机').waitFor();
    await action(panel,'收起联系人').click();
    assert.equal(await nav('联系人').getAttribute('data-liuli-nav-slot'),'extra');
    await action(panel,'隐藏应用更多').click();
    assert.equal(await nav('更多').isVisible(),false);
    assert(await tool('更多').isVisible());
    assert.deepEqual((await cfg()).navHidden,['上:空间']);
    await action(panel,'完成').click();
    await panel.waitFor({state:'detached'});
    assert(await nav('消息').evaluate(n=>n.dispatchEvent(new MouseEvent('contextmenu',{
      bubbles:true,cancelable:true,ctrlKey:true
    }))), 'Ctrl + right click must be left to QQ');
    assert.equal(await panel.count(),0);
    await page.locator('.liuli-nav-expand').click();
    await nav('联系人').click();
    assert.deepEqual(await page.evaluate(()=>actions),['联系人']);
    await open();
    await action(panel,'常驻联系人').click();
    await action(panel,'添加收藏').click();
    await tool('收藏').waitFor();
    assert.equal(await tool('收藏').getAttribute('data-liuli-nav-slot'),'fixed');
    await action(panel,'添加文件').click();
    await tool('文件').waitFor();
    await action(panel,'添加调色盘').click();
    await tool('调色盘').waitFor();
    assert.equal(await tool('调色盘').getAttribute('data-liuli-nav-slot'),'fixed');
    await action(panel,'3').click();
    await action(panel,'常驻收藏').click();
    assert.equal(await tool('收藏').getAttribute('data-liuli-nav-slot'),'fixed');
    const row=(box,name)=>box.locator('[data-order-key="'+name+'"]');
    await row(panel,'下:收藏').dragTo(row(panel,'上:消息'),{targetPosition:{x:44,y:2}});
    assert.equal((await cfg()).classicNavOrder[0],'下:收藏');
    await row(panel,'下:收藏').locator('.liuli-lo-grip').press('ArrowDown');
    assert.equal((await cfg()).classicNavOrder[1],'下:收藏');
    assert.equal(await page.evaluate(()=>localStorage.getItem('liuli-sidebar-shortcuts')),null);
    await page.keyboard.press('Escape');
    await panel.waitFor({state:'detached'});
    await tool('收藏').click();
    assert.deepEqual(await page.evaluate(()=>actions),['联系人','收藏']);
    const saved=await cfg();
    await page.reload();
    await page.evaluate(mountNative);
    await boot(page);
    await tool('收藏').waitFor();
    assert.deepEqual(await cfg(),saved);
    await open();
    for(const [width,height] of [[205,400],[260,550],[330,700]]) {
      await page.setViewportSize({width,height});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await fit();
    }
    await page.locator('.container-content-view').click({position:{x:32,y:24}});
    await panel.waitFor({state:'detached'});
    console.log('PASS direct editor, forced overflow, hidden state, add, reorder, persist, narrow layouts and native actions');

    const prefs=await context.newPage();
    await prefs.setViewportSize({width:880,height:800});
    await prefs.goto('https://liuli.test/settings.html#/setting/settings/common');
    await boot(prefs);
    await prefs.locator('.liuli-settings-nav').click();
    await prefs.locator('.liuli-find-open').click();
    await prefs.locator('.liuli-find-input').fill('经典底栏');
    await prefs.keyboard.press('Enter');
    const embedded=prefs.locator('[data-section="经典底栏"] .liuli-nav-options');
    await embedded.waitFor();
    await snapshot('dock-settings',embedded);
    await action(embedded,'隐藏收藏').click();
    await tool('收藏').waitFor({state:'hidden'});
    await page.bringToFront();
    await open();
    await action(panel,'常驻收藏').click();
    await prefs.waitForFunction(()=>document.querySelector('.liuli-nav-options [aria-label="常驻收藏"]')?.getAttribute('aria-pressed')==='true');
    await page.locator('.global-container').evaluate(n=>n.className='global-container container--wide');
    await panel.waitFor({state:'detached'});
    await tool('收藏').waitFor({state:'detached'});
    assert.equal(await nav('更多').getAttribute('data-liuli-hide'),null);
    assert.equal(await nav('空间').getAttribute('data-liuli-hide'),'1');
    await page.locator('.global-container').evaluate(n=>n.className='global-container container--narrow');
    await tool('收藏').waitFor();
    await open();
    await action(panel,'恢复底栏默认设置').click();
    await tool('收藏').waitFor({state:'detached'});
    const restored=await cfg();
    assert.deepEqual([restored.classicNavHidden,restored.classicNavFolded,restored.classicNavOrder,restored.classicNavTools],[[],[],[],[]]);
    assert.equal(restored.classicNavCount,5);
    assert.equal(restored.custom,'keep');
    assert.deepEqual(restored.navHidden,initial.navHidden);
    assert.deepEqual(restored.barOrder,initial.barOrder);
    await action(panel,'完成').click();
    await prefs.bringToFront();
    const position=prefs.getByRole('group',{name:'经典模式导航栏',exact:true});
    await action(position,'左侧（原版）').click();
    await page.locator('[data-liuli-nav-grid]').waitFor({state:'detached'});
    await page.reload();
    await page.evaluate(mountNative);
    await boot(page);
    assert.equal(await page.locator('[data-liuli-nav-grid]').count(),0,'explicit left position survives restart');
    assert.equal((await cfg()).classicNavBottom,false);
    await action(position,'底部').click();
    await page.locator('[data-liuli-nav-grid]').waitFor();
    assert.equal((await cfg()).classicNavBottom,true);
    assert.deepEqual(errors,[]);
    console.log('PASS settings search, two-way sync, mode isolation, native toolbar restoration and reset');
  } finally {await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
