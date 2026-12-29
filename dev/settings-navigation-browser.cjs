'use strict';
// A background QQ settings window may have DOM and timers but no compositor
// ticks. Navigation selection and the visibility of controls must still work.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.argv[2] || 'playwright');
const root=path.resolve(__dirname,'..');

// QQ scrolls the wrapper and gives it a bottom margin. The theme's private
// q-scroll-view also contains absolute ARIA status nodes from the sort lists.
// If either ancestor scrolls, the wheel can no longer reach the tab bar.
async function checkJumps(page) {
  const layout=page.locator('.liuli-tabpage[data-tab="layout"]');
  const tabs=page.locator('.liuli-settings-top');
  const links=layout.locator('.liuli-section-links');
  const native=page.locator('.setting-tab .nav-item').first();
  await page.locator('.liuli-settings-nav').click();
  await page.locator('.liuli-tabs [data-tab="layout"]').click();
  const measure=()=>layout.evaluate(p=>{
    const offsets=[];
    for(let n=p.parentElement;n;n=n.parentElement)offsets.push(n.scrollTop);
    const top=document.querySelector('.liuli-settings-top').getBoundingClientRect();
    const view=p.getBoundingClientRect();
    const focused=document.activeElement.getBoundingClientRect();
    return {offsets,top:top.top,start:view.top,y:p.scrollTop,
      focusInView:focused.top>=view.top-1&&focused.bottom<=view.bottom+1};
  });
  async function up(label,initial) {
    const jump=await measure();
    assert(jump.y>0 && jump.focusInView,label+' did not reveal and focus the destination');
    const box=await layout.boundingBox();
    await page.mouse.move(box.x+12,box.y+Math.min(120,box.height/2));
    await page.mouse.wheel(0,-8000);
    await page.waitForFunction(()=>document.querySelector('.liuli-tabpage.is-active').scrollTop<1);
    const back=await measure();
    for(const state of [jump,back]) {
      assert.deepEqual(state.offsets,initial.offsets,label+' moved an outer scroller');
      assert(Math.abs(state.top-initial.top)<1&&Math.abs(state.start-initial.start)<1,label+' moved the tabs');
    }
    assert(await links.evaluate(n=>{
      const b=n.querySelector('button'),r=b.getBoundingClientRect();
      return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),label+' left the top links clipped');
    assert(await tabs.evaluate(n=>{
      const b=n.querySelector('button'),r=b.getBoundingClientRect();
      return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),label+' left the settings tabs unreachable');
  }
  for(const [width,height] of [[1220,1020],[840,650],[620,540]]) {
    await page.setViewportSize({width,height});
    const initial=await measure();
    assert(initial.offsets.every(y=>y===0));
    await links.getByRole('button',{name:'输入框按钮',exact:true}).click();
    await up('layout shortcut '+width,initial);
    await page.keyboard.press('Control+k');
    await page.locator('.liuli-find-input').fill('左侧边栏');
    await page.keyboard.press('Enter');
    await up('search '+width,initial);
    await links.getByRole('button',{name:'会话列表',exact:true}).click();
    await up('last group '+width,initial);
  }
  await native.click();
  assert.equal(await page.locator('.setting-main').evaluate(n=>getComputedStyle(n).overflowY),'auto');
  const original=page.locator('.setting-main__content > .q-scroll-view').first();
  await original.hover();
  await page.mouse.wheel(0,500);
  await page.waitForFunction(()=>document.querySelector('.setting-main__content > .q-scroll-view').scrollTop>0);
}

(async()=>{
  const {source,assets,version}=await require('../resources.cjs')(root);
  const payload={assets,wallpaper:'',token:'[test]',info:{host:'native',themeVersion:version,versions:{}}};
  const browser=await chromium.launch({headless:true,executablePath:process.argv[3]||undefined});
  try {
    const errors=[];
    const page=await browser.newPage({viewport:{width:840,height:833},deviceScaleFactor:1.5});
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://liuli.test/**',r=>r.fulfill({contentType:'text/html',body:
      '<!DOCTYPE html><meta charset="utf-8"><style>html,body,#app,.setting-layout,.setting-main,.setting-main__content,.q-scroll-view{margin:0;height:100%}'+
      '#app{overflow:hidden}.setting-layout{display:flex}.setting-tab{width:170px}.setting-main{flex:1;min-width:0;position:relative}'+
      '.setting-title{height:69px}.wrapper{display:flex;height:calc(100% - 70px);margin-bottom:20px;overflow-y:scroll}'+
      '.setting-main__content{flex:1;min-width:0}.q-scroll-view{position:relative;overflow-y:auto}</style>'+
      '<body q-platform="win32" q-theme="dark"><div id="app"><div class="setting-layout">'+
      '<aside class="setting-tab"><div class="nav-bar"><div class="nav-item nav-item-active"><span class="name">通用</span></div></div></aside>'+
      '<section class="setting-main"><div class="setting-title"><div class="icon-area"></div> 通用 </div>'+
      '<div class="wrapper layout-center"><div class="setting-main__content"><div class="q-scroll-view"><div style="height:1800px"></div></div></div></div></section></div></div></body>'}));
    await page.goto('https://liuli.test/renderer/index.html#/setting/settings/common');
    await page.evaluate(()=>localStorage.setItem('liuli-layout-seen',JSON.stringify({
      bar:Array.from({length:10},(_,i)=>'Button '+i),nav:[],menu:[]
    })));
    await page.evaluate('(()=>{const bootstrap='+JSON.stringify(payload)+';\n'+source+'\n})()');
    await page.evaluate(()=>window.SnowLoraLiuli.ready);
    await page.locator('.liuli-settings-nav').waitFor({state:'attached'});
    const observations=await page.evaluate(async()=>{
      const frame=window.requestAnimationFrame;
      window.requestAnimationFrame=()=>0;
      try {
        const original=document.querySelector('.setting-tab .nav-item');
        const nav=document.querySelector('.liuli-settings-nav');
        const visible=e=>getComputedStyle(e).opacity==='1'&&getComputedStyle(e).transform==='none';
        nav.click();
        for(let i=0;i<40&&!nav.classList.contains('nav-item-active');i++)await new Promise(r=>setTimeout(r,25));
        const check=[];
        for(const key of ['look','wallpaper','layout','diag','text','color']){
          const button=document.querySelector('.liuli-tabs [data-tab="'+key+'"]');
          button.click();
          const root=document.querySelector('.liuli-tabpage.is-active');
          check.push(root.dataset.tab===key&&visible(root)&&visible(document.querySelector('.liuli-settings-top')));
        }
        document.querySelector('.liuli-find-open').click();
        const search=document.querySelector('.liuli-find-input');
        search.value='暂停';search.dispatchEvent(new Event('input'));
        document.querySelector('.liuli-find-result').click();
        await Promise.resolve();
        const located=document.querySelector('.liuli-playback').open;
        original.click();await Promise.resolve();
        return {check,located,restored:original.classList.contains('nav-item-active')&&
          document.querySelectorAll('.setting-tab .nav-item-active').length===1&&
          document.querySelector('.setting-title').textContent.trim()==='通用'};
      } finally {window.requestAnimationFrame=frame}
    });
    assert.deepEqual(observations,{check:Array(6).fill(true),located:true,restored:true});
    await checkJumps(page);
    assert.deepEqual(errors,[]);
    console.log('PASS settings jumps, upward wheel, stationary tabs, native scrolling and navigation without animation frames');
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
