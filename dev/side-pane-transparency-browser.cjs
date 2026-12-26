'use strict';
// Verify the painted surface, not just the opacity of the copied card. QQ can
// paint #app black while the actual wallpaper is a sibling <video> underneath.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.argv[2] || 'playwright');
const { webm } = require('./video-policy-browser.cjs');
const root = path.resolve(__dirname, '..');
const out = process.argv[4];
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const script = read('renderer/side-pane-motion.js');
const integration = read('assets/integration.css');
const motion = read('assets/motion.css');
const fixture = '<!doctype html><meta charset=utf-8><style>' + integration + motion + `
body { margin:0; --ll-wallpaper-dim:0; --ll-material-opacity:.3; font:14px system-ui; }
#app { position:relative; width:100vw; height:100vh; background-color:#000; overflow:hidden }
:where(body[data-liuli-scope]) #app::before {
  content:""!important; position:absolute!important; inset:0!important;
  background-image:linear-gradient(90deg,#593679 0%,#91b6d7 68%,#e69254 88%,#784a72 100%)!important;
}
#liuli-video-wallpaper { object-fit:cover }
.global-container { position:relative; height:100%; display:grid; grid-template-columns:150px 1fr }
.recent-contact-item { padding:20px; color:white; }
.aio { display:flex; margin:10px 8px; min-width:0 }
.group-chat { flex:1; min-width:0; display:flex; flex-direction:column }
.chat-msg-area { flex:1 }
.group-box__container { flex:none; width:180px; margin-left:8px }
.group-box__container:empty { width:0; margin:0 }
.group-box { height:100%; box-sizing:border-box; padding:16px; color:white; border-radius:14px;
             background:rgba(54,42,44,var(--ll-material-opacity)); backdrop-filter:blur(10px) saturate(1.6) }
</style><body data-liuli-scope="main" data-liuli-theme="dsh"><div id="app">
<div id="liuli-video-layer"><video id="liuli-video-wallpaper" muted loop playsinline></video></div>
<div class="global-container"><div><div class="recent-contact-item">Private</div></div>
<div class="aio"><div class="group-chat"><div class="chat-msg-area" data-ll-switching></div></div>
<div class="group-box__container"><div class="group-box">Group members</div></div></div>
</div></div></body>`;

// Sample an interior patch, away from text, rounded edges and the input.
async function pixels(page, name) {
  const frame = await page.screenshot({ ...(out ? { path: path.join(out, name + '.png') } : {}) });
  return page.evaluate(async src => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const scale = c.width / innerWidth;
    return [68, 48, 32].flatMap(inset => {
      const data = ctx.getImageData(Math.round((innerWidth - inset) * scale), Math.round(c.height / 2), 5, 5).data;
      return [0, 1, 2].map(channel => {
        let sum = 0;
        for (let j = channel; j < data.length; j += 4) sum += data[j];
        return Math.round(sum / 25);
      });
    });
  }, frame.toString('base64'));
}
const error = (a, b) => Math.max(...a.map((v,i) => Math.abs(v - b[i])));

async function test(browser, mode, scale, opacity) {
  const page = await browser.newPage({viewport:{width:800,height:460},deviceScaleFactor:scale});
  try {
    const name = mode+'-'+scale+'-'+opacity;
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setContent(fixture);
    await page.evaluate(async ({media,mode,opacity}) => {
      window.LiuliQQ = { contactType: () => 1 };
      document.body.style.setProperty('--ll-material-opacity', String(opacity));
      if (mode !== 'image') {
        const v = document.querySelector('video');
        v.src = 'data:video/webm;base64,' + media;
        await v.play();
        document.body.setAttribute('data-liuli-video-wallpaper','');
      }
    }, {media:webm,mode,opacity});
    if (mode === 'fallback') {
      await page.route('https://isolated.test/**', r => r.fulfill({contentType:'text/css',body:'.unused {color:blue}'}));
      await page.addStyleTag({url:'https://isolated.test/unreadable.css'});
    }
    await page.addScriptTag({ content:script });
    const before = await pixels(page,name+'-live');
    await page.locator('.recent-contact-item').click();
    const overlay = page.locator('.liuli-pane-transition');
    assert.equal(await overlay.count(),1);
    const info = await overlay.evaluate(e => {
      const card = e.shadowRoot.querySelector('.group-box');
      const css = getComputedStyle(card);
      const app = e.shadowRoot.querySelector('#app');
      const underlay = app && getComputedStyle(app,'::before');
      return { glass:css.backgroundColor,blur:css.backdropFilter,
        extraSurface:!!underlay&&!['none','normal'].includes(underlay.content)&&underlay.display!=='none' };
    });
    const held = await pixels(page,name+'-held');
    await page.evaluate(() => document.querySelector('.group-box__container').replaceChildren());
    await page.waitForFunction(()=>document.querySelector('.liuli-pane-transition').shadowRoot.getAnimations().some(a=>a.id==='liuli-side-pane-motion'));
    await page.evaluate(() => {
      const anim=document.querySelector('.liuli-pane-transition').shadowRoot.getAnimations().find(a=>a.id==='liuli-side-pane-motion');
      anim.currentTime = anim.effect.getTiming().duration * 0.12;
    });
    const sliding = await pixels(page,name+'-moving');
    const result = {name, ...info, initialError:error(before,held), movingError:error(before,sliding),
      original:before.slice(3,6),copy:held.slice(3,6),moving:sliding.slice(3,6)};
    if (mode === 'video') {
      // A newly decoded frame must remain visible under the moving card.
      await page.evaluate(()=>{document.querySelector('video').style.filter='hue-rotate(125deg)'});
      const changed = await pixels(page,name+'-updated');
      result.liveChange = error(sliding, changed);
    }
    await page.evaluate(()=>window.__liuliSidePaneMotion.messageReady());
    await overlay.waitFor({state:'detached',timeout:1500});
    assert.equal(await page.locator('[data-liuli-side-motion],[data-liuli-pane-retained]').count(),0);
    assert.equal(await page.locator('video').count(),1);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify(result));
    return result;
  } finally { await page.close(); }
}
(async()=>{
  if (out) fs.mkdirSync(out,{recursive:true});
  const browser = await chromium.launch({headless:true,executablePath:process.argv[3]||undefined});
  const rows = [];
  try {
    for (const mode of ['video','image','fallback'])
      for (const [scale,opacity] of [[1,.3],[1.5,.3],[1.5,.72]])
        rows.push(await test(browser,mode,scale,opacity));
  } finally { await browser.close(); }
  if(out)fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(rows,null,2));
  for(const row of rows){
    assert(!row.extraSurface,'A second wallpaper or opaque app layer covers the live backdrop: '+row.name);
    assert.notEqual(row.blur,'none');
    assert(row.initialError<=3&&row.movingError<=3,'The panel changed color during the exit: '+JSON.stringify(row));
    if('liveChange' in row)assert(row.liveChange>15,'The exiting card no longer samples the video');
  }
})().catch(e=>{console.error(e);process.exitCode=1});
