'use strict';
// node dev/message-scroll-boundary-browser.cjs [playwright] [browser]
// Synthetic rows only. Live history progress and rebuilds are checked separately.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const index = read('renderer/index.js');
const compiler = index.slice(index.indexOf('  const STABLE_BODY_ATTRS = ['), index.indexOf('  let rawThemeCss = '));
const css = [read('assets/layout.css'), read('assets/avatar-compact.css')].join('\n');
const shell = `<!doctype html><style>
  body { margin:0 }
  .chat-msg-area__vlist { width:100%;height:100vh;display:flex;flex-direction:column }
  #ml-root,.virtual-scroll-area,.ml-list { box-sizing:border-box;display:flex;flex-direction:column-reverse }
  #ml-root { flex:1 1 0%;height:100%;position:relative;overflow-y:auto;overflow-x:hidden }
  .ml-list { flex:none;flex-direction:column;position:sticky }
  .ml-item { flex:none;overflow:hidden }
  .loadmore-placeholder {display:none;height:16px}
  </style><body data-liuli-scope="main" data-liuli-avatar-position="bottom" data-liuli-chat-style="tim">
  <div class="chat-msg-area"><div class="chat-msg-area__vlist">
    <div class="q-scroll-view ml-container ml-root container" id="ml-root">
      <div class="virtual-scroll-area" style="height: 300000px; flex-shrink: 0;">
        <div class="full-screen" style="height:0"></div><div class="ml-list list"></div>
      </div><div class="loadmore-placeholder"></div>
    </div>
  </div></div></body>`;
const near = (a,b,why) => assert(Math.abs(a-b) < 2, why + ' (' + a + ', ' + b + ')');
async function check(browser, dpr, width) {
  const page = await browser.newPage({ viewport: {width,height:480}, deviceScaleFactor:dpr });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  try {
    await page.setContent(shell);
    await page.addScriptTag({content:compiler+'\nwindow.compileBoundary = compileActiveThemeCss;'});
    await page.evaluate(css => {
      const root = document.getElementById('ml-root');
      const spacer = root.firstElementChild, list = spacer.lastElementChild;
      const style = document.createElement('style');
      document.head.append(style);
      const theme = () => { style.textContent = window.compileBoundary(css); };
      theme();
      function row(i) {
        const e = document.createElement('div');
        e.id = 'test-row-' + i;
        e.className = 'ml-item';
        e.style.height = (52 + ((i + 32) % 4) * 13) + 'px';
        return e;
      }
      function project(start, count, head=0, tail=0) {
        list.replaceChildren(...Array.from({length:count}, (_,i)=>row(start+i)));
        list.style.paddingTop = head+'px';
        list.style.paddingBottom = tail+'px';
        list.style.bottom = Math.min(0,root.clientHeight - list.offsetHeight) + 'px';
      }
      const delta = el => el.getBoundingClientRect().top - root.getBoundingClientRect().top;
      const snap = () => ({
        limit:root.scrollHeight - root.clientHeight, top:root.scrollTop, height:root.clientHeight,
        total:list.offsetHeight, area:spacer.offsetHeight, first:delta(list.firstElementChild),
        last:delta(list.lastElementChild)+list.lastElementChild.offsetHeight, start:delta(list),
        native:spacer.style.height, padding:list.style.paddingTop, bottom:list.style.bottom
      });
      window.fixture = {root,spacer,list,project,snap,delta,theme,style,row};
    }, css);
    const snap = () => page.evaluate(() => fixture.snap());
    const settle = () => page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
    const wheel = async dy => {
      await page.mouse.move(45,210);
      await page.mouse.wheel(0,dy);
      await settle();
    };
    await page.evaluate(()=>fixture.project(0,22));
    const latest = await snap();
    near(latest.limit, latest.total-latest.height+8, 'loaded rows determine the upper boundary');
    near(latest.last, latest.height-8, 'last row keeps its bottom gap');
    assert.equal(latest.native, '300000px');
    await wheel(-24000);
    const edge = await snap();
    near(edge.top, -edge.limit, 'one very large upward wheel reaches the oldest loaded row');
    near(edge.first, 0, 'oldest row is reachable');
    const anchor = await page.evaluate(()=>{
      const {root,list,row,delta}=fixture;
      const keep = list.firstElementChild;
      const y = delta(keep);
      list.prepend(...Array.from({length:17},(_,i)=>row(i-17)));
      list.style.bottom = root.clientHeight-list.offsetHeight+'px';
      return [y,delta(keep),list.offsetHeight];
    });
    near(anchor[0],anchor[1],'prepending history preserves the anchor of the previous page');
    await wheel(-24000);
    const older = await snap();
    assert(older.limit>edge.limit+700,'new history can immediately be reached');
    near(older.first,0,'second page can reach the edge');
    await wheel(210);
    assert((await snap()).top > older.top+100,'reversing direction works from the loaded edge');
    await wheel(24000);
    near((await snap()).top,0,'downward wheel returns to the latest message');
    await page.evaluate(()=>fixture.project(80,12,7400,1440));
    const projected = await snap();
    assert(projected.limit>8800,'off-screen rows keep their native reserved space');
    near(projected.limit, projected.total-projected.height+8, 'both virtual paddings count');
    assert.equal(projected.padding,'7400px');
    const mid = await page.evaluate(()=>{
      const {root,list,snap}=fixture;
      root.scrollTop=-2100;
      const before=snap();
      list.firstElementChild.style.height='194px';
      list.style.bottom=root.clientHeight-list.offsetHeight+'px';
      return [before,snap()];
    });
    near(mid[1].top,mid[0].top,'image growth leaves the bottom-relative offset intact');
    near(mid[1].limit-mid[0].limit,mid[1].total-mid[0].total,'height follows late media');
    await page.setViewportSize({width:width+50,height:540});
    const resized=await snap();
    near(resized.limit, resized.total-resized.height+8,'resize uses current viewport height');
    await page.evaluate(()=>{
      const {root,project,spacer}=fixture;
      root.scrollTop=0;
      project(0,2);
      spacer.firstElementChild.style.height='45px';
    });
    const short = await snap();
    assert(short.limit>0 && short.limit<=3, 'a short page still has native scroll range for prefetch');
    near(short.last,short.height-8-45,'full-screen placeholder is retained');
    await wheel(-1200);
    assert((await snap()).top<0,'short list accepts an upward wheel');
    await page.evaluate(()=>{
      const {root,project,spacer,theme}=fixture;
      spacer.firstElementChild.style.height='0px';
      root.scrollTop=0;
      document.body.dataset.liuliScope='aux';
      document.body.dataset.hash='#/chat';
      document.body.dataset.liuliChatStyle='tg';
      theme();
      project(0,18);
    });
    const separate=await snap();
    near(separate.limit,separate.total-separate.height+8,'standalone chat uses the same boundary');
    await page.evaluate(()=>{
      document.body.dataset.hash='#/setting';
      fixture.theme();
    });
    const unrelated=await snap();
    near(unrelated.area,300000,'unrelated auxiliary window keeps native spacer');
    await page.evaluate(()=>{
      document.body.dataset.liuliScope='main';
      fixture.spacer.style.height='18000px';
      fixture.theme();
    });
    near((await snap()).area,18000,'unknown native spacer contract is untouched');
    await page.evaluate(()=>{
      fixture.spacer.style.maxHeight='300000px';
    });
    near((await snap()).area,18000,'a max-height is not the reserved height');
    await page.evaluate(()=>{
      fixture.spacer.style.cssText='flex-shrink: 0; height: 300000px';
      document.body.dataset.liuliChatStyle='classic';
      fixture.theme();
    });
    const classic = await snap();
    near(classic.limit,classic.total-classic.height+8,'classic bubbles and reordered declarations');
    await page.evaluate(()=>{
      fixture.spacer.style.height='300000px';
      fixture.root.parentElement.className='other-list';
    });
    near((await snap()).area,300000,'other lists are untouched');
    await page.evaluate(()=>{
      const {root,style}=fixture;
      root.parentElement.className='chat-msg-area__vlist';
      root.scrollTop=0;
      style.sheet.disabled=true;
    });
    await wheel(-24000);
    const olderTheme=await snap();
    assert(olderTheme.top < -olderTheme.total,'control demonstrates overscroll into native placeholder');
    assert.deepEqual(errors,[]);
    return {dpr,width,initial:latest.limit,paginated:older.limit,projected:projected.limit,short:short.limit};
  } finally { await page.close(); }
}
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.argv[3]?{ executablePath:process.argv[3] }:{})});
  try {
    for (const [scale,width] of [[1,1040],[1.25,720],[1.5,1082],[2,400]]) console.log(await check(browser,scale,width));
    console.log('PASS native message scroll boundary, pagination, projections, short lists, resize, reversal and scope');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});

