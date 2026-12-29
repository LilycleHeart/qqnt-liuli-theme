'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[4] || path.join(root, '../../output/playwright/scroll-flash-repair-20261113'));
fs.mkdirSync(output, { recursive: true });
const source = fs.readFileSync(path.join(root, 'renderer/index.js'), 'utf8');
const before = fs.readFileSync(path.resolve(process.argv[5] || path.join(root,
  '../../output/playwright/scroll-flash-repair-20261113/index.js.before')), 'utf8');
function helper(name, text = source) {
  const start = text.indexOf('  function ' + name + '('), end = text.indexOf('\n  }', start);
  assert(start >= 0 && end > start, name);
  return text.slice(start, end + 4);
}
const chatKeySource = helper('llChatKey');
const motion = fs.readFileSync(path.join(root, 'renderer/motion.js'), 'utf8');
const background = fs.readFileSync(path.join(root, 'renderer/background-performance.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/markdown.css'), 'utf8');
const row = (id, time, seq = id, peer = 'peer') => `<div class="ml-item" id="${id}" data-time="${time}" data-seq="${seq}" data-peer="${peer}"><div class="message"><div class="message-container"><span class="avatar-span"></span><div class="message-content__wrapper">Message ${id}</div></div></div></div>`;
const now = () => Math.floor(Date.now() / 1000);
const fixture = () => `<!doctype html><style>${css}\n.chat-msg-area{height:200px;width:600px}.ml-root{height:180px;overflow:auto;display:flex;flex-direction:column-reverse}.ml-item{min-height:50px}.recent-contact{height:160px;overflow:auto}.recent-contact-item{height:50px}.recent-contact-item::before{content:'';display:block;height:4px;background:red}@keyframes decoration{to{transform:rotate(1turn)}}.decoration{animation:decoration 2s linear infinite}</style><body><div id="app"><div class="aio"><div class="chat-header"><div class="panel-header__title">peer</div></div><div class="chat-msg-area"><div class="ml-root">${[10, 9, 8, 7].map(id => row(id, now() - 100 + id)).join('')}</div></div></div><div class="recent-contact"><div class="recent-contact-item" data-contact-id="a">A</div><div class="recent-contact-item" data-contact-id="b">B</div><div class="recent-contact-item" data-contact-id="c">C</div></div><div class="decoration">decoration</div></div></body>`;
const setup = `window.testHidden=false;window.testFocus=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.testHidden});Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>window.testFocus});window.LiuliQQ={messageRecord:element=>{const message=element?.closest('.message');const row=message?.closest('.ml-item');return row?{chatType:2,peerUid:row.dataset.peer,msgId:row.id,msgTime:row.dataset.time,msgSeq:row.dataset.seq}:null;}};`;
const readProbe = `(()=>{
  window.entryReads={};window.countEntryReads=false;
  window.entryRecordReads=0;
  const hit=(element,key)=>{if(window.countEntryReads&&element.matches?.('.ml-item,.ml-root,.chat-msg-area,.recent-contact-item'))window.entryReads[key]=(window.entryReads[key]||0)+1;};
  for(const key of ['getBoundingClientRect','getClientRects','getAnimations']){const original=Element.prototype[key];Element.prototype[key]=function(...args){hit(this,key);return Reflect.apply(original,this,args);};}
  const originalQuerySelectorAll=Element.prototype.querySelectorAll;Element.prototype.querySelectorAll=function(selector,...args){if(selector==='.ml-item.ll-enter')hit(this,'querySelectorAll');return Reflect.apply(originalQuerySelectorAll,this,[selector,...args]);};
  const originalByClass=Element.prototype.getElementsByClassName;
  Element.prototype.getElementsByClassName=function(classes,...args){
    if(classes==='ml-item ll-enter')hit(this,'entryCollection');
    return Reflect.apply(originalByClass,this,[classes,...args]);
  };
  const originalMessageRecord=LiuliQQ.messageRecord;LiuliQQ.messageRecord=(...args)=>{if(window.countEntryReads)window.entryRecordReads++;return originalMessageRecord(...args);};
  for(const [prototype,key] of [[HTMLElement.prototype,'offsetWidth'],[Element.prototype,'scrollHeight'],[Element.prototype,'clientHeight']]){const descriptor=Object.getOwnPropertyDescriptor(prototype,key);Object.defineProperty(prototype,key,{...descriptor,get(){hit(this,key);return descriptor.get.call(this);}});}
  window.startEntryReads=()=>{window.entryReads={};window.entryRecordReads=0;window.countEntryReads=true;};window.stopEntryReads=()=>{window.countEntryReads=false;const result={...window.entryReads};if(window.entryRecordReads)result.messageRecord=window.entryRecordReads;return result;};
})();`;
const runtime = `(()=>{const motion=LiuliMotion,LL_ENTER_MAX=14;${helper('llAnimateEnter')} ${helper('installRowEntryMotion')}window.coldEnter=llAnimateEnter;installRowEntryMotion();})();`;
const legacy = `(()=>{const motion=LiuliMotion,LL_EASE='ease';let llEnterPeer='peer',llEnterUntil=0;const LL_ENTER_MAX=14;const llMsgSeen={chat:'peer',max:10n};const llChatKey=()=> 'peer',llCurrentPeer=()=> 'peer';${['llMsgId','llMotionPass','llAnimateEnter','llHandleAdded'].map(n=>helper(n,before)).join('\n')}window.oldEntry=(records)=>{llHandleAdded(records);requestAnimationFrame(()=>llMotionPass([...document.querySelectorAll('.ml-item')]));};new MutationObserver(records=>window.oldEntry(records)).observe(document.querySelector('.ml-root'),{childList:true});window.coldEnter=llAnimateEnter;})();`;
async function settled(page) { await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); }
async function checkHistory(page,report) {
  const layout = fs.readFileSync(path.join(root,'assets/layout.css'),'utf8');
  await page.setContent(fixture());
  await page.addStyleTag({content:layout});
  await page.addStyleTag({content:`
    .message-container,.gray-tip-message{transition-duration:300ms}
    .message-container{display:grid;grid-template-columns:32px 1fr;padding:8px 20px}
    .message-container.message-container--align-right{grid-template-columns:1fr 32px;padding:12px 24px}
    .ml-list{flex:none}
    @keyframes native-skin{to{background-position:1px 0}}
    .personalization-bubble{animation:native-skin 1s infinite}
  `});
  await page.evaluate(html=>{
    const root=document.querySelector('.ml-root');
    root.id='ml-root';
    root.innerHTML='<div class="ml-list">'+html+'</div><div class="v-scrollbar-track"><div class="v-scrollbar-thumb"></div></div>';
  },[10,11,12,13].map(id=>row(id,now()-30)).join(''));
  await page.addScriptTag({content:setup});
  await page.addScriptTag({content:motion});
  await page.addScriptTag({content:readProbe});
  await page.addScriptTag({content:runtime});
  const area=page.locator('.chat-msg-area'),list=page.locator('.ml-list');
  await area.evaluate(el=>{
    window.entryEvents=[];
    window.rowTransitions=[];
    el.addEventListener('animationstart',e=>{
      if (e.animationName==='ll-msg-enter') window.entryEvents.push(e.target.id);
    },true);
    el.addEventListener('transitionrun',e=>{
      if (e.target.matches?.('.message-container,.avatar-span,.gray-tip-message'))
        window.rowTransitions.push(e.target.className+':'+e.propertyName);
    },true);
    el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:-120}));
  });
  await page.waitForTimeout(410);
  // Simulate a late page with a misleadingly recent timestamp and no sequence.
  // The old implementation treated this as a live delivery at scrollTop=0.
  const recent=row(81,now(),81).replace('data-seq="81"','');
  await list.evaluate((el,html)=>{
    window.startEntryReads();
    el.insertAdjacentHTML('afterbegin',html);
  },recent);
  await settled(page);
  const reads=await page.evaluate(()=>stopEntryReads());
  assert.deepEqual(reads,{},'prepending history must not read layout or message records');
  assert.equal(await page.locator('.ml-item.ll-enter').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.entryEvents),[]);
  // Even after the scroll burst ends, late personalization skins, recycled
  // align-right flips and gray-tip rows must settle immediately with zero
  // layout transitions, while native skin animations keep playing.
  await page.waitForTimeout(410);
  const item=page.locator('[id="81"]');
  await item.evaluate(n=>{
    n.querySelector('.message').setAttribute('data-liuli-native-bubble','');
    n.querySelector('.message-content__wrapper').insertAdjacentHTML('afterbegin',
      '<div class="personalization-bubble"></div>');
    n.querySelector('.message-container').classList.add('message-container--align-right');
    n.insertAdjacentHTML('beforeend','<div class="gray-tip-message" style="padding:4px">tip</div>');
    void n.offsetWidth;
    n.querySelector('.gray-tip-message').style.padding='10px';
  });
  await settled(page);
  assert.deepEqual(await item.evaluate(n=>{
    const row=n.querySelector('.message-container'),skin=n.querySelector('.personalization-bubble');
    const tip=n.querySelector('.gray-tip-message');
    const transitions=row.getAnimations().filter(a=>a instanceof CSSTransition).length +
      tip.getAnimations().filter(a=>a instanceof CSSTransition).length;
    return [getComputedStyle(row).transitionDuration,getComputedStyle(row).paddingTop,
      getComputedStyle(tip).transitionDuration,transitions,
      getComputedStyle(skin).animationPlayState,skin.getAnimations().length];
  }),['0s','12px','0s',0,'running',1], 'row geometry must settle immediately while skin animation keeps playing');
  assert.deepEqual(await page.evaluate(()=>window.rowTransitions),[],'no layout transitions may start on row containers');
  // Holding the scrollbar thumb longer than 240ms before dragging still counts as scrolling.
  await page.locator('.v-scrollbar-thumb').evaluate(n=>n.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})));
  await page.waitForTimeout(300);
  await page.evaluate(()=>{LiuliQQ.loadedMessageSequence=()=>({entries:[{id:'85'}]});});
  await list.evaluate((n,html)=>n.insertAdjacentHTML('beforeend',html),row(85,now(),85));
  await settled(page);
  assert.equal(await page.locator('.ml-item.ll-enter').count(),0,'scrollbar drag hold allowed entry animation');
  await page.evaluate(()=>document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})));
  await page.waitForTimeout(300);
  // Even a replacement list can contain recent rows. QQ's native latest
  // sequence and the return-to-bottom arrow are both stronger tail signals.
  await page.evaluate(()=>{LiuliQQ.loadedMessageSequence=()=>({entries:[{id:'999'}]})});
  await list.evaluate((n,html)=>n.insertAdjacentHTML('beforeend',html),row(82,now(),82));
  await settled(page);
  assert.equal(await page.locator('.ml-item.ll-enter').count(),0);
  await area.evaluate(n=>{
    delete LiuliQQ.loadedMessageSequence;
    n.insertAdjacentHTML('beforeend','<div class="chat-msg-area__tip--bottom"><i class="downward"></i></div>');
  });
  await list.evaluate((n,html)=>n.insertAdjacentHTML('beforeend',html),row(83,now(),83));
  await settled(page);
  assert.equal(await page.locator('.ml-item.ll-enter').count(),0);
  await area.locator('.chat-msg-area__tip--bottom').evaluate(n=>n.remove());
  await page.evaluate(()=>{LiuliQQ.loadedMessageSequence=()=>({entries:[{id:'84'}]});});
  await list.evaluate((n,html)=>n.insertAdjacentHTML('beforeend',html),row(84,now(),84));
  await settled(page);
  assert.equal(await page.locator('[id="84"].ll-enter').count(),1,'live-tail delivery lost its animation');
  await area.evaluate(el=>el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:-120})));
  assert.equal(await page.locator('.ml-item.ll-enter').count(),0,'upward input did not cancel running entry');
  await page.evaluate(()=>window.__liuliRowEntryMotion.dispose());
  report.cases.push('Delayed history prepends, native grid transitions, scrollbar drag, virtual tail and live-tail delivery');
}
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  const report = { scope: 'Production insertion controller and exact pre-fix closure in isolated Chromium; no QQ state writes or FPS claims', cases: [], passed: false };
  try {
    // This is an isolated reproduction of the pre-fix decision, not evidence
    // that the same transparent frame was captured in the running QQ window.
    const control = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await control.setContent(fixture()); await control.addScriptTag({ content: setup }); await control.addScriptTag({ content: motion });
    assert.equal(await control.evaluate(() => LiuliQQ.messageRecord(document.querySelector('.ml-item'))), null);
    assert(await control.evaluate(() => !!LiuliQQ.messageRecord(document.querySelector('.message'))));
    await control.addScriptTag({ content: legacy });
    await control.evaluate(html => document.querySelector('.ml-root').insertAdjacentHTML('beforeend', html), row(9999, now() - 600, 11));
    await settled(control);
    report.negativeControl = { oldHistoryEntered: await control.locator('.ml-item.ll-enter').count(),
      wrapperAnimations: await control.locator('[id="9999"] .message-content__wrapper').evaluate(node => node.getAnimations().length) };
    assert.equal(report.negativeControl.oldHistoryEntered, 1, 'Pre-fix history-tail mistake was not reproduced');
    report.cases.push('Unpatched legacy negative control incorrectly animates old history at DOM tail');
    await control.close();
    const chatKeyPage = await browser.newPage();
    await chatKeyPage.setContent(fixture());
    await chatKeyPage.addScriptTag({ content: setup });
    await chatKeyPage.addScriptTag({ content: `(()=>{window.chatKeyRecordReads=0;const original=LiuliQQ.messageRecord;LiuliQQ.messageRecord=(...args)=>{window.chatKeyRecordReads++;return original(...args)};${chatKeySource}window.testChatKey=llChatKey;})();` });
    await chatKeyPage.evaluate(() => document.querySelector('.recent-contact-item').classList.add('recent-contact-item--selected'));
    assert.equal(await chatKeyPage.evaluate(() => testChatKey()), 'c:a');
    assert.equal(await chatKeyPage.evaluate(() => chatKeyRecordReads), 0, 'A stable chat-key check should not scan message records');
    await chatKeyPage.evaluate(() => document.querySelector('.recent-contact-item--selected').classList.remove('recent-contact-item--selected'));
    assert.equal(await chatKeyPage.evaluate(() => testChatKey()), 'peer');
    assert.equal(await chatKeyPage.evaluate(() => chatKeyRecordReads), 0, 'The header fallback should not scan message records');
    report.cases.push('Chat-key checks use the selected contact or header without scanning mounted messages');
    await chatKeyPage.close();
    const historyPage=await browser.newPage();
    await checkHistory(historyPage,report);
    await historyPage.close();
    for (const mode of ['production', 'legacy-compatibility']) {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      const errors = []; page.on('pageerror', error => errors.push(error.message));
      await page.setContent(fixture());
      await page.evaluate(html => {
        document.body.insertAdjacentHTML('beforeend', `<div hidden><div class="chat-msg-area">${html}</div></div>`);
        document.querySelector('.ml-root').insertAdjacentHTML('beforeend', `<div class="viewport-list__measure" hidden>${html}</div>`);
      }, row(20000, now() + 1, 9999));
      await page.addScriptTag({ content: setup }); await page.addScriptTag({ content: motion });
      await page.addScriptTag({ content: readProbe });
      await page.evaluate(() => { window.originalContainsDescriptor=Object.getOwnPropertyDescriptor(DOMTokenList.prototype,'contains'); });
      if (mode === 'production') await page.addScriptTag({ content: runtime });
      else {
        await page.addScriptTag({ content: legacy });
        await page.evaluate(()=>{
          const row=document.querySelector('.recent-contact-item');
          function llRiseIn(row){row.__llRiseAt=performance.now();return row.animate([{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'none'}],{duration:460,fill:'backwards'});}
          window.preinstallEntry=llRiseIn(row);
          window.preinstallSelection=row.animate([{transform:'translateY(50px)'},{transform:'none'}],{duration:460,pseudoElement:'::before'});
          startEntryReads();
        });
        await page.addScriptTag({ content: require('./patch-row-entry-live.cjs')() });
        const installationReads=await page.evaluate(()=>stopEntryReads());
        assert.equal(installationReads.getAnimations,1,'In-flight legacy adoption should inspect only the one marked active row');
        await page.locator('.recent-contact-item').first().evaluate(node=>node.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:100})));
        assert.equal(await page.evaluate(()=>preinstallEntry.playState),'idle');
        assert.notEqual(await page.evaluate(()=>preinstallSelection.playState),'idle');
        report.cases.push('Compatibility adopts an already running legacy entry once; idle rows and selection pseudo animation remain untouched');
      }
      await page.evaluate(html => {
        document.querySelectorAll('[id="20000"]').forEach(node => { node.id='20001'; });
        document.querySelectorAll('.chat-msg-area')[1].insertAdjacentHTML('beforeend', html);
      }, row(20002, now() + 1, 10000, 'hidden-peer'));
      await settled(page);
      const append = async html => { await page.evaluate(html => document.querySelector('.ml-root').insertAdjacentHTML('beforeend', html), html); await settled(page); };
      const entering = () => page.locator('.ml-item.ll-enter').count();
      await page.evaluate(() => startEntryReads());
      await append(row(9999, now() - 600, 11));
      const historyReads = await page.evaluate(() => stopEntryReads());
      const { messageRecord: historyRecordReads = 0, ...historyLayoutReads } = historyReads;
      assert.deepEqual(historyLayoutReads, {}, mode + ' still reads row/tail layout for historical insertion');
      assert.equal(historyRecordReads, 1, mode + ' should reuse its first row metadata for history insertion');
      assert.equal(await entering(), 0, mode + ' animated history just because it was the DOM tail');
      report.cases.push(mode + ': old-time history performs one metadata lookup and no rect, width, scroll extent or animation queries');
      await page.evaluate(() => { document.querySelector('.ml-root').dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 120 })); startEntryReads(); });
      await append(row(10000, now(), 12)); assert.equal(await entering(), 0, mode + ' animated while user scrolling');
      const scrollingInsertReads=await page.evaluate(()=>stopEntryReads());
      if(mode==='production')assert.equal(scrollingInsertReads.messageRecord||0,0,'Virtual rows mounted during user scroll should not inspect message records');
      await page.waitForTimeout(270);
      await page.evaluate(() => { document.querySelector('.ml-root').scrollTop = -100; });
      await append(row(10001, now(), 13)); assert.equal(await entering(), 0, mode + ' animated away from reversed live tail');
      report.cases.push(mode + ': user wheel and negative reversed scroll suppress virtualization entry');
      await page.evaluate(() => { document.querySelector('.ml-root').scrollTop = 0; });
      await append(row(10002, now(), 14)); assert.equal(await entering(), 1, mode + ' failed to animate genuine live delivery');
      report.cases.push(mode + ': hidden areas and measurement copies cannot change active high-water marks during installation or later reuse');
      assert.equal(await page.locator('[id="10002"] .message-content__wrapper').evaluate(node => node.getAnimations().filter(a => a.effect.getTiming().duration > 0).length), 0, 'Second wrapper entry survived');
      await page.waitForTimeout(450); assert.equal(await entering(), 0);
      await page.evaluate(() => { const row=document.getElementById('10002');row.remove();document.querySelector('.ml-root').append(row); });
      await settled(page); assert.equal(await entering(), 0, mode + ' reinserted message replayed');
      report.cases.push(mode + ': live message enters exactly once, without delayed wrapper replay');
      await append(row(10003, now(), 15)); assert.equal(await entering(), 1);
      await page.evaluate(() => {const row=document.getElementById('10003');row.id='10004';row.dataset.seq='16';});
      await settled(page); assert.equal(await entering(), 0, 'Recycled row kept its animation');
      const contact = page.locator('.recent-contact-item').first();
      await contact.evaluate((node, mode) => {
        const frames=[{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'none'}];
        function llRiseIn(row) { row.__llRiseAt=performance.now();return row.animate(frames,{duration:460,fill:'backwards'}); }
        window.entry=mode==='production'?LiuliMotion.play(node,frames,{duration:460,rowEntry:true}):llRiseIn(node);
        window.unowned=node.animate(frames,{duration:460,fill:'backwards'});
        window.selection=node.animate([{transform:'translateY(50px)'},{transform:'none'}],{duration:460,pseudoElement:'::before'});
        node.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:100}));
      }, mode);
      assert.equal(await page.evaluate(() => window.entry.playState), 'idle');
      assert.notEqual(await page.evaluate(() => window.unowned.playState), 'idle');
      assert.notEqual(await page.evaluate(() => window.selection.playState), 'idle');
      await contact.evaluate(node => {
        window.replacedEntry=LiuliMotion.play(node,[{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'none'}],{duration:460,rowEntry:true});
        window.replacementSelection=LiuliMotion.play(node,[{transform:'translateY(50px)'},{transform:'none'}],{duration:460,pseudoElement:'::before'});
        LiuliMotion.cancelEntries(node);
      });
      assert.equal(await page.evaluate(() => window.replacedEntry.playState), 'idle');
      assert.notEqual(await page.evaluate(() => window.replacementSelection.playState), 'idle');
      report.cases.push(mode + ': scrolling cancels only contact row entry, preserving selection pseudo animation');
      await page.evaluate(() => startEntryReads());
      await contact.evaluate(node => {for(let i=0;i<16;i++)node.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:100}));});
      assert.equal((await page.evaluate(() => stopEntryReads())).getAnimations || 0, 0, mode + ' queries idle contact animations on each scroll');
      report.cases.push(mode + ': repeated wheel events do not query idle row animations');
      if(mode==='production'){
        await page.evaluate(()=>startEntryReads());
        await page.locator('.ml-root').evaluate(node=>{for(let i=0;i<16;i++)node.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:100}));});
        const chatScrollReads=await page.evaluate(()=>stopEntryReads());
        assert.equal((chatScrollReads.querySelectorAll||0)+(chatScrollReads.entryCollection||0),1,
          'The chat-wide entry scan should run only when a scroll burst begins');
        report.cases.push('Repeated chat wheel events cancel entries only once per scroll burst');
      }
      await page.evaluate(() => {const area=document.querySelector('.chat-msg-area');area.setAttribute('data-ll-switching','');window.coldEnter([...area.querySelectorAll('.ml-item')].slice(-2));});
      await settled(page); assert(await entering() > 0, mode + ' blocked the cold switch cascade');
      const cascade = await page.locator('.ml-item.ll-enter').evaluateAll(rows=>rows.map(row=>{
        const style=getComputedStyle(row);return {index:Number(row.style.getPropertyValue('--ll-enter-i')),duration:style.animationDuration,delay:Number.parseFloat(style.animationDelay),easing:style.animationTimingFunction};
      }));
      assert.equal(cascade.length,2);
      assert.deepEqual(cascade.map(row=>row.index).sort(),[0,1]);
      for(const row of cascade){assert.equal(row.duration,'0.26s');assert(Math.abs(row.delay-row.index*.028)<1e-6);assert.equal(row.easing,'cubic-bezier(0.22, 1, 0.36, 1)');}
      report.cases.push(mode + ': cold switch retains 260ms duration, 28ms cascade and original easing');
      await page.evaluate(() => document.querySelector('.chat-msg-area').removeAttribute('data-ll-switching'));
      if (mode === 'legacy-compatibility') {
        assert.deepEqual(await page.evaluate(() => {
          const row=document.querySelector('.ml-item'),contains=DOMTokenList.prototype.contains;
          let illegalReceiver=false;try{contains.call({});}catch(error){illegalReceiver=error instanceof TypeError;}
          return {borrowed:contains.call(row.classList,'ml-item'),extraArguments:contains.call(row.classList,'ml-item','ignored'),otherToken:contains.call(row.classList,'missing'),illegalReceiver};
        }), {borrowed:true,extraArguments:true,otherToken:false,illegalReceiver:true});
        await page.addScriptTag({ content: require('./patch-row-entry-live.cjs')() });
        await page.evaluate(() => __liuliRowEntryCompatibility.dispose());
        assert.equal(await page.evaluate(() => !!window.__liuliRowEntryMotion || !!window.__liuliRowEntryCompatibility), false);
        assert(await page.locator('.message-content__wrapper').evaluateAll(nodes => nodes.every(n => !Object.hasOwn(n, 'animate'))));
        assert(await contact.evaluate(node=>!Object.hasOwn(node,'animate')));
        assert(await page.evaluate(()=>{const d=Object.getOwnPropertyDescriptor(DOMTokenList.prototype,'contains'),o=window.originalContainsDescriptor;return d.value===o.value&&d.writable===o.writable&&d.enumerable===o.enumerable&&d.configurable===o.configurable;}));
        await page.addScriptTag({ content: require('./patch-row-entry-live.cjs')() });
        assert(await page.evaluate(()=>{const owned=DOMTokenList.prototype.contains,later=function(...args){return Reflect.apply(owned,this,args);};DOMTokenList.prototype.contains=later;__liuliRowEntryCompatibility.dispose();function llHandleAdded(){return owned.call(document.querySelector('.ml-item').classList,'ml-item');}const preserved=DOMTokenList.prototype.contains===later&&llHandleAdded();Object.defineProperty(DOMTokenList.prototype,'contains',window.originalContainsDescriptor);return preserved;}));
        report.cases.push('Compatibility guard preserves native receiver/argument semantics, descriptors, reinjection and later wrappers');
      }
      assert.deepEqual(errors, []); await page.close();
    }
    const page=await browser.newPage(); await page.setContent(fixture()); await page.addScriptTag({content:setup});await page.addScriptTag({content:background});
    await page.evaluate(()=>{window.testFocus=false;window.dispatchEvent(new Event('blur'));document.querySelector('.ml-root').lastElementChild.classList.add('ll-enter');});
    await page.waitForTimeout(80);
    const idle=await page.evaluate(()=>({finite:getComputedStyle(document.querySelector('.ll-enter')).animationPlayState,infinite:document.querySelector('.decoration').getAnimations()[0]?.playState,opacity:getComputedStyle(document.querySelector('.ll-enter')).opacity}));
    assert.equal(idle.finite,'running');assert.equal(idle.infinite,'paused');assert(Number(idle.opacity)>0);
    await page.waitForTimeout(250);assert.equal(await page.locator('.ll-enter').evaluate(node=>getComputedStyle(node).opacity),'1');
    await page.evaluate(()=>{window.testFocus=true;window.dispatchEvent(new Event('focus'));});
    assert.equal(await page.locator('.decoration').evaluate(node=>node.getAnimations()[0].playState),'running');
    report.cases.push('Unfocused visible window completes finite entry while continuous decoration pauses and resumes');
    report.background=idle;report.passed=true;await page.close();
  } catch(error) {report.error=error.stack;process.exitCode=1;}
  finally {await browser.close();fs.writeFileSync(path.join(output,'row-entry-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
})();
