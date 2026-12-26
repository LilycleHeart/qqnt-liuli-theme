'use strict';
// A background QQ settings window may have DOM and timers but no compositor
// ticks. Navigation selection and the visibility of controls must still work.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.argv[2] || 'playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
  const {source,assets,version}=await require('../resources.cjs')(root);
  const payload={assets,wallpaper:'',token:'[test]',info:{host:'native',themeVersion:version,versions:{}}};
  const browser=await chromium.launch({headless:true,executablePath:process.argv[3]||undefined});
  try {
    const errors=[];
    const page=await browser.newPage({viewport:{width:840,height:833},deviceScaleFactor:1.5});
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://liuli.test/**',r=>r.fulfill({contentType:'text/html',body:
      '<!DOCTYPE html><meta charset="utf-8"><style>html,body,#app,.setting-layout,.setting-main,.setting-main__content,.q-scroll-view{margin:0;height:100%}</style>'+
      '<body q-platform="win32" q-theme="dark"><div id="app"><div class="setting-layout">'+
      '<aside class="setting-tab"><div class="nav-bar"><div class="nav-item nav-item-active"><span class="name">通用</span></div></div></aside>'+
      '<section class="setting-main"><div class="setting-title"><div class="icon-area"></div> 通用 </div>'+
      '<div class="setting-main__content"><div class="q-scroll-view"></div></div></section></div></div></body>'}));
    await page.goto('https://liuli.test/renderer/index.html#/setting/settings/common');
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
    assert.deepEqual(errors,[]);
    console.log('PASS immediate tab paint, search navigation and native highlight without animation frames');
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
