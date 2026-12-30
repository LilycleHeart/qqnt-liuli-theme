'use strict';
// Main-page navigation uses QQ's own two columns. No live account or network.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');

const shell = `<!doctype html><style>
body,html,#app,.global-container{margin:0;width:100%;height:100%;overflow:hidden}
.container-content{height:100%;display:flex}
.container-content-view{flex:1;overflow:clip}
.sidebar{display:flex;width:52px;flex-direction:column}
.sidebar-nav,.sidebar-wrapper{height:100%}
.sidebar__nav{display:flex;align-items:center;flex-direction:column;padding-top:8px}
.nav-item{display:grid;position:relative;place-items:center;width:36px;height:36px;margin-bottom:4px;border:0}
.tab-item-mask{position:absolute;inset:0;opacity:.04}
.two-col-layout{display:flex;height:100%}
.two-col-layout__aside{width:223px}
.two-col-layout__main{flex:1}
.recent-contact,.contact-layout__left-area,.contact,.aio{height:100%}
</style><body q-platform="win32"><div id="app"><div class="global-container container--wide">
<div class="container-content">
  <aside class="container-sidebar sidebar"><div class="sidebar-nav"><div class="sidebar-wrapper">
    <div class="sidebar__upper"><div class="nav sidebar__nav">
      <button class="nav-item" aria-pressed="true" aria-label="消息"><span class="tab-item-mask is-active"></span>消</button>
      <button class="nav-item" aria-pressed="false" aria-label="联系人"><span class="tab-item-mask"></span>联</button>
      <button class="nav-item nav-item-more" aria-label="更多">…</button>
    </div></div>
  </div></div></aside>
  <div class="message-panel container-content-view"><div class="two-col-layout">
    <div class="two-col-layout__aside"><div class="recent-contact">会话</div></div>
    <div class="two-col-layout__main"><div class="aio"><div class="chat-header">标题</div>
      <div class="chat-msg-area">消息</div><div class="chat-input-area"></div></div></div>
  </div></div>
</div></div></div></body>`;

function mount() {
  const rail = document.querySelector('.sidebar__nav');
  const tabs = [...rail.querySelectorAll('[aria-pressed]')];
  const message = document.querySelector('.message-panel');
  const contact = document.createElement('div');
  contact.className = 'two-col-layout contact-layout container-content-view';
  contact.innerHTML = '<div class="two-col-layout__aside"><div class="contact-layout__left-area"><div class="contact">联系人</div></div></div>' +
    '<div class="two-col-layout__main"><div class="contact-layout__right-area"><div class="contact-profile"><div class="profile__body">资料</div></div></div></div>';
  const actions = [], log = [];
  const animate = Element.prototype.animate;
  Element.prototype.animate = function(frames, options) {
    const a = animate.call(this, frames, options);
    if (this.matches('.container-content-view,.contact,.recent-contact,.profile__body,.chat-msg-area,.tab-item-mask,.empty-profile,.empty-panel')) {
      const key = this.classList.contains('container-content-view') ? 'view' :
        this.classList.contains('empty-aio') ? 'empty-aio' : this.classList[0];
      log.push({ a, el:this, key });
    }
    return a;
  };
  function select(i) {
    for (const [j, t] of tabs.entries()) {
      t.setAttribute('aria-pressed', String(i === j));
      t.firstElementChild.classList.toggle('is-active', i === j);
    }
  }
  function replace(i) {
    const next = i ? contact : message;
    if (!next.isConnected) document.querySelector('.container-content-view').replaceWith(next);
    history.replaceState({}, '', i ? '#/main/contact/profile' : '#/main/message');
    dispatchEvent(new Event('liuli-route'));
    dispatchEvent(new Event('liuli-route'));
  }
  for (const [i,t] of tabs.entries()) t.addEventListener('click', event => {
    actions.push([i, event.isTrusted]);
    select(i);
    replace(i);
  });
  window.testPages = { log, actions, select, replace, message, contact };
}

async function run(browser) {
  const {source, assets, version} = await require(path.join(root, 'resources.cjs'))(root);
  const bootstrap = {assets,wallpaper:'',token:'[fixture]',info:{host:'native',themeVersion:version,versions:{}}};
  const page = await browser.newPage({viewport:{width:1525,height:858}, reducedMotion:'no-preference'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.request().url().startsWith('https://liuli.test/') ?
    route.fulfill({contentType:'text/html',body:shell}) : route.abort());
  await page.goto('https://liuli.test/renderer/index.html#/main/message');
  await page.evaluate(() => localStorage.setItem('liuli-layout', JSON.stringify({classicNavBottom:false})));
  await page.evaluate(mount);
  await page.evaluate('(() => {const bootstrap=' + JSON.stringify(bootstrap) + ';\n' + source + '\n})()');
  await page.evaluate(() => window.SnowLoraLiuli.ready);
  const tabs = page.locator('.sidebar__nav .nav-item[aria-pressed]');
  const take = () => page.evaluate(async () => {
    const records = testPages.log.splice(0);
    // Measure normal navigation from rest. A same-frame reversal can
    // legitimately find the moving highlight already at its destination.
    await Promise.allSettled(records.filter(({a})=>a.playState !== 'idle').map(({a})=>a.finished));
    return records.map(({a,key}) => {
      const frames = a.effect.getKeyframes();
      return { key, y:parseFloat(frames[0].translate?.split(' ')[1]) || 0,
        opacity:frames[0].opacity, duration:a.effect.getTiming().duration };
    });
  });
  const check = async (direction, right = direction > 0 ? 'profile__body' : 'chat-msg-area') => {
    const recorded = await take();
    const slide = recorded.filter(r => r.key === 'view');
    assert.equal(slide.length, 1, JSON.stringify(recorded));
    assert.equal(Math.sign(slide[0].y), direction);
    assert.equal(slide[0].opacity, undefined, 'the backdrop must not be isolated');
    const mask = recorded.filter(r => r.key === 'tab-item-mask');
    assert.equal(mask.length, 1);
    assert.equal(Math.sign(mask[0].y), -direction);
    for (const part of [direction > 0 ? 'contact' : 'recent-contact', right])
      assert.equal(recorded.filter(r => r.key === part && Number(r.opacity) < 1).length, 1, part + ' should fade once');
    assert(!recorded.some(r => r.key === 'empty-panel'), 'do not fade nested empty-panel children');
    assert.equal(await page.locator('[data-liuli-nav-grid], .liuli-nav-expand').count(),0);
  };
  assert.deepEqual(await take(), []);
  await page.mouse.move(2, 200);
  await tabs.nth(1).click({timeout:3500});
  await check(1);
  await tabs.nth(1).click();
  await page.evaluate(() => {
    document.querySelector('[aria-pressed=true]').setAttribute('aria-label','联系人 1个通知');
    document.querySelector('.profile__body').append(document.createElement('span'));
    window.LiuliLayout.applyNav();
  });
  assert.deepEqual(await take(), [], 'same tab and a profile change must not restart motion');
  await tabs.nth(0).click();
  await check(-1);
  assert.deepEqual(await page.evaluate(() => testPages.actions),[[1,true],[1,true],[0,true]]);
  // QQ renders nested placeholders when neither a profile nor a chat is open.
  await page.evaluate(() => {
    const {message,contact} = testPages;
    const blank = document.createElement('div');
    blank.className = 'empty-profile';
    blank.innerHTML = '<div class="empty-panel"><div class="empty-panel q-empty-page"></div></div>';
    testPages.profile = contact.querySelector('.profile__body');
    testPages.profile.replaceWith(blank);
    testPages.aio = message.querySelector('.aio');
    const emptyChat = blank.cloneNode(true);
    emptyChat.className = 'empty-panel empty-aio';
    testPages.aio.replaceWith(emptyChat);
  });
  await tabs.nth(1).click();
  await check(1, 'empty-profile');
  await tabs.nth(0).click();
  await check(-1, 'empty-aio');
  // On the first real visit QQ can commit the contact route one frame
  // before mounting its profile. It must join the existing animation.
  const late = await page.evaluate(async () => {
    const {contact, select, replace, log} = testPages;
    const blank = contact.querySelector('.empty-profile');
    const parent = blank.parentNode;
    blank.remove();
    select(1); replace(1);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const left = log.find(row => row.key === 'contact').a;
    parent.append(blank);
    await Promise.resolve();
    const right = log.find(row => row.key === 'empty-profile')?.a;
    return {started:!!right, aligned:!!right && Math.abs(left.currentTime - right.currentTime) < 2};
  });
  assert.deepEqual(late, {started:true,aligned:true});
  await check(1, 'empty-profile');
  await tabs.nth(0).click();
  await check(-1, 'empty-aio');
  const firstFrame = await page.evaluate(async () => {
    const {contact, select, replace, log} = testPages;
    const blank = contact.querySelector('.empty-profile'), parent = blank.parentNode;
    blank.remove();
    select(1); replace(1);
    await new Promise(requestAnimationFrame);
    parent.append(blank);
    await Promise.resolve();
    const left = log.find(row => row.key === 'contact').a;
    const right = log.find(row => row.key === 'empty-profile').a;
    await Promise.all([left.ready, right.ready]);
    return Math.abs(left.startTime - right.startTime);
  });
  assert(firstFrame < 1, 'a pending first paint must share the same animation clock');
  await check(1, 'empty-profile');
  await tabs.nth(0).click();
  await check(-1, 'empty-aio');
  await page.evaluate(async () => {
    const {contact, select, replace} = testPages;
    const blank = contact.querySelector('.empty-profile'), parent = blank.parentNode;
    blank.remove();
    select(1); replace(1);
    await Promise.resolve();
    select(0); replace(0);
    select(1); replace(1);
    // A stale observer must not double-animate the reused contact page.
    parent.append(blank);
  });
  const reused = await take();
  assert.equal(reused.filter(r => r.key === 'empty-profile').length, 1);
  await tabs.nth(0).click();
  await check(-1, 'empty-aio');
  await page.evaluate(() => {
    const {message,contact,profile,aio} = testPages;
    message.querySelector('.empty-aio').replaceWith(aio);
    contact.querySelector('.empty-profile').replaceWith(profile);
  });
  await page.evaluate(() => {
    localStorage.setItem('liuli-layout',JSON.stringify({classicNavBottom:true,navPin:true}));
    window.LiuliLayout.applyAll();
    for (let n=0;n<4;n++) window.LiuliLayout.applyNav();
    document.querySelector('.chat-msg-area').replaceChildren('另一段聊天');
  });
  assert.deepEqual(await take(), [], 'ordinary chat changes must not move the page');
  // Sample the rendered geometry as well as the requested keyframes. Native
  // !important rules must not leave one column stationary or mask the fade.
  const mid = await page.evaluate(async () => {
    const {log, contact, select, replace} = testPages;
    const left = contact.querySelector('.contact'), right = contact.querySelector('.profile__body');
    const nav = document.querySelector('.container-sidebar');
    const top = n => n.getBoundingClientRect().top;
    select(1); replace(1);
    await Promise.resolve();
    const effects = log.map(r => r.a);
    const seek = time => { for (const a of effects) { a.pause(); a.currentTime=time; } };
    seek(65);
    const first = [left,right,nav].map(top);
    const faded = [left,right].map(n=>Number(getComputedStyle(n).opacity));
    seek(320);
    const offsets = [left,right,nav].map((el,i)=>first[i]-top(el));
    for (const a of effects) a.finish();
    return { offsets, faded };
  });
  const [left,right,rail] = mid.offsets;
  assert(left>1 && Math.abs(left-right)<.1 && rail===0, JSON.stringify(mid));
  assert(mid.faded.every(alpha=>alpha>0 && alpha<1), JSON.stringify(mid));
  await check(1);
  await page.evaluate(() => { testPages.select(0); testPages.replace(0); });
  await check(-1);
  await page.mouse.move(860,355);
  await tabs.nth(1).focus();
  await page.keyboard.press('Enter');
  await check(1);
  await page.evaluate(() => testPages.replace(0));
  await page.evaluate(() => testPages.select(0));
  await check(-1);
  await page.evaluate(() => testPages.select(1));
  await page.evaluate(() => testPages.replace(1));
  await check(1);
  await page.evaluate(() => {
    const tab = document.querySelector('[aria-pressed=false]');
    tab.click();
    queueMicrotask(() => document.querySelector('[aria-pressed=false]').click());
  });
  await page.waitForTimeout(380);
  const rapid = await take();
  assert.deepEqual(rapid.filter(r=>r.key==='view').map(r=>Math.sign(r.y)),[-1,1]);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.container-content-view')).translate),'none');
  // A cached page can be present but hidden when aria-pressed changes.
  await page.evaluate(() => {
    const {message,contact,select} = testPages;
    message.style.display = 'none';
    contact.after(message);
    select(0);
  });
  assert.deepEqual(await take(), []);
  await page.evaluate(() => {
    testPages.contact.style.display = 'none';
    testPages.message.style.removeProperty('display');
    dispatchEvent(new Event('liuli-route'));
    dispatchEvent(new Event('liuli-route'));
  });
  await check(-1);
  await page.evaluate(() => {
    testPages.message.remove();
    testPages.contact.style.removeProperty('display');
    testPages.select(1);
  });
  await check(1);
  await page.emulateMedia({ reducedMotion:'reduce' });
  await tabs.nth(0).click();
  assert.deepEqual(await take(), [],'respect reduced motion');
  await page.emulateMedia({ reducedMotion:'no-preference' });
  await page.evaluate(() => {
    document.querySelector('[aria-pressed=false]').click();
    queueMicrotask(() => { document.body.dataset.liuliScope='aux'; });
  });
  assert(await page.evaluate(() => testPages.log.length>0 && testPages.log.every(r=>r.a.playState==='idle')));
  await take();
  await page.evaluate(() => { testPages.select(0); testPages.replace(0); });
  assert.deepEqual(await take(), [], 'leaving main must release observers');
  assert.deepEqual(errors, []);
  console.log('PASS wide floating and pinned navigation, both columns, direction, rapid reversals, reduced motion and teardown');
}

(async () => {
  const browser = await chromium.launch({ headless:true,executablePath:process.argv[3]||undefined });
  try { await run(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
