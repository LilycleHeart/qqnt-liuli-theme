'use strict';

// Live QQ only. See SCROLL-TESTING.md. Capture timing and counters, never
// contact identifiers, message text, screenshots or complete DOM records.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { setTimeout: sleep } = require('node:timers/promises');
const profile = Object.freeze({ delta:1200, interval:16, seconds:15 });
const minimumPixelsPerSecond = 40000;
const bridge = 'http://127.0.0.1:9333';

async function rpc(route, body) {
  const response = await fetch(bridge + route, {
    redirect:'error', signal:AbortSignal.timeout(12000),
    ...(body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {})
  });
  const data = await response.json();
  if (!response.ok || data.ok === false) throw Error('QQ bridge failed at '+route);
  return data;
}

// Serialized into the QQ renderer alongside bind(). Keep all row keys, DOM
// identities and event objects private to one run. Only numbers leave the page.
function createProgressTracker() {
  let index, first, last;
  const keys = new Set(), nodes = new WeakSet(), pending = [];

  // QQ's loaded sequence is oldest first, even in the column-reverse scroller.
  // A shared row moves from i to i+k when k older rows are prepended. Check
  // every overlapping key before accepting k, including after tail eviction.
  function advance(entries) {
    const count = entries?.length;
    const head = entries?.[0]?.id, tail = entries?.[count-1]?.id;
    if (!count || !head || !tail) return null;
    if (index?.size === count && first === head && last === tail) return 0;
    const next = new Map();
    let shift, shared = 0;
    for (let i = 0; i < count; i++) {
      const key = entries[i]?.id;
      if (!key || next.has(key)) return null;
      next.set(key, i);
      const prior = index?.get(key);
      if (prior === undefined) continue;
      if (shift !== undefined && i-prior !== shift) return null;
      shift = i-prior;
      shared++;
    }
    if (index) {
      if (shared < 2) return null;
      const overlap = Math.min(count, index.size+shift) - Math.max(0, shift);
      if (shared !== overlap) return null;
    }
    first = head;
    last = tail;
    index = next;
    return shift ?? 0;
  }

  function changes(records) {
    let distinct = 0, rebuilt = 0, moved = 0, missing = 0, removed = 0;
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!node.classList?.contains('ml-item')) continue;
        const key = node.id;
        if (!key) missing++;
        else if (!keys.has(key)) distinct++;
        else if (nodes.has(node)) moved++;
        else rebuilt++;
        if (key) keys.add(key);
        nodes.add(node);
      }
      for (const node of record.removedNodes) if (node.classList?.contains('ml-item')) removed++;
    }
    return [distinct, rebuilt, moved, missing, removed];
  }

  // A capture listener runs before other handlers can preventDefault(). Read
  // their final decision after dispatch and release the references each frame.
  function wheel(event, sample) { pending.push([event, sample]); }
  function flush() {
    for (const [event, sample] of pending) sample[3] = Number(event.defaultPrevented);
    pending.length = 0;
  }
  return {advance, changes, wheel, flush};
}

function conversationTarget(targets, detached) {
  const route = detached ? '#/chat' : '#/main/message';
  const matches = targets.filter(t => {
    if (!t.visible || !/^app:\/\/\.\/renderer\/index\.html(?:\?|#)/.test(t.url)) return false;
    return new URL(t.url).hash.split(/[?&]/, 1)[0] === route;
  });
  if (matches.length !== 1) throw Error('Expected one visible QQ window on ' + route);
  return matches[0].id;
}

function bind(token, visibleOnly, latest, scrollPositions, detached, createProgressTracker) {
  const el = document.querySelector('.chat-msg-area #ml-root');
  const list = el?.querySelector('.ml-list');
  const entries = () => window.LiuliQQ?.loadedMessageSequence?.(el)?.entries;
  // Detached windows have no contact list and QQ can reuse the same DOM for
  // another group. Keep the peer only inside this renderer's closure.
  function detachedGroup() {
    if (location.hash.split(/[?&]/, 1)[0] !== '#/chat') return null;
    const record = entries()?.find(e => e.record?.peerUid || e.record?.peerUin)?.record;
    return Number(record?.chatType) === 2 ? String(record.peerUid || record.peerUin) : null;
  }
  const selected = detached ? () => el : () =>
    document.querySelector('.recent-contact .viewport-list__inner .recent-contact-item--selected') ||
    document.querySelector('.recent-contact-item--selected');
  const target = selected();
  if (!target || !list || !el.clientHeight || document.hidden || (!visibleOnly && !document.hasFocus()) || window.__liuliExtreme)
    return 'Open a visible, focused conversation with loaded history';
  const identity = () => detached ? detachedGroup() : target.getAttribute('data-contact-id');
  const contact = identity();
  if (detached && !contact) return 'Open a detached read group with loaded history';
  const empty = () => ![...document.querySelectorAll('.chat-input-area [contenteditable=true]')].some(e =>
    e.innerText.trim() || e.querySelector('img:not(.ProseMirror-separator),audio,video'));
  if (!empty() || [...document.querySelectorAll('dialog[open],[aria-modal=true],.q-dialog,.q-context-menu')]
    .some(n => n.offsetHeight && getComputedStyle(n).visibility === 'visible')) return 'Unsaved draft or modal';
  const focused = document.hasFocus();
  const top = el.scrollTop;
  const unread = () => detached
    ? !!el.closest('.chat-msg-area')?.querySelector('.chat-msg-area__tip [class*=unread],.chat-msg-area__tip [class*=at-me]')
    : !!target.querySelector('.q-badge-sub,[class*=unread],[class*=badge-num],[class*=badge-dot],[class*=at-me],[class*=draft]');
  const toLatest = () => el.closest('.chat-msg-area')?.querySelector('.chat-msg-area__tip--bottom .downward');
  // Chromium can report 0.6666666865 CSS px at the bottom at 150% DPI.
  // Allow one device pixel of rounding. Still verify the visible rows.
  if (latest && (Math.abs(top)*devicePixelRatio>1.01 || toLatest() || unread() ||
      (!detached && window.LiuliQQ?.contactType?.(target)!==2)))
    return 'Start at the latest message of a read group for --latest';
  const rect = el.getBoundingClientRect();
  const x = Math.round((rect.left + rect.right) / 2), y = Math.round((rect.top + rect.bottom) / 2);
  if (!el.contains(document.elementFromPoint(x,y))) return 'The message area is obstructed';
  const video = document.getElementById('liuli-video-wallpaper');
  const policy = window.LiuliPlayback;
  const player = window.LiuliVideoWallpaper;
  const original = policy?.decision;
  const originalStorage = localStorage.getItem('liuli-video-playback');
  const reverse = getComputedStyle(el).flexDirection === 'column-reverse';
  const names = new Map();
  function ordinal(node) {
    if (!node?.id) return null;
    if (!names.has(node.id)) names.set(node.id,names.size+1);
    return names.get(node.id);
  }
  function position() {
    const rows = list.querySelectorAll('.ml-item');
    // QQ varies the off-screen overscan independently of the visible rows.
    const inView = [...rows].filter(row=>{
      const r=row.getBoundingClientRect();
      return r.height && r.bottom>rect.top+1 && r.top<rect.bottom-1;
    });
    const history = entries();
    const visibleKey = inView[0]?.id;
    const visibleIndex = history?.findIndex(entry => entry.id === visibleKey);
    return {top:el.scrollTop, rows:rows.length, first:ordinal(inView[0]), last:ordinal(inView.at(-1)),
      history:history?.length??null, visibleIndex:visibleIndex>=0 ? visibleIndex : null};
  }
  const initial = position();
  const controller = new AbortController();
  const opts = { capture:true, passive:true, signal:controller.signal };
  let gone = '', takeover = false, frame, data, monitor, longFrames, override, lease, preflight, tracker;
  function valid() {
    return !gone && el.isConnected && list.isConnected && target === selected() &&
      identity()===contact && !document.hidden && document.hasFocus()===focused;
  }
  function restorePolicy() {
    if (policy && override && policy.decision === override) {
      policy.decision = original; player.syncPlayback();
    }
    override = null;
  }
  function reset() {
    cancelAnimationFrame(frame);
    monitor?.disconnect();
    longFrames?.disconnect();
    data = tracker = null;
    restorePolicy();
    if (!takeover && el.isConnected && selected() === target && identity()===contact) el.scrollTop = top;
  }
  function close() {
    reset();
    clearTimeout(lease);
    controller.abort();
    if (window.__liuliExtreme?.token === token) delete window.__liuliExtreme;
  }
  function abort(e) {
    if(!e.isTrusted||(['focus','blur'].includes(e.type)&&e.target!==window))return;
    gone = e.type;
    takeover ||= e.type === 'pointerdown' || e.type === 'keydown';
    reset();
  }
  for (const type of ['pointerdown','keydown','blur','focus','resize','pagehide','visibilitychange'])
    window.addEventListener(type,abort,opts);
  function renew() {
    clearTimeout(lease);
    lease = setTimeout(close,30000);
  }
  renew();
  function guard() {
    if (!valid()) return gone || 'window or conversation changed';
    if (latest && unread()) return 'unread messages or a draft appeared';
    if (localStorage.getItem('liuli-video-playback') !== originalStorage) return 'playback settings changed';
    // While recording, check the trusted event target instead of forcing a
    // synchronous hit test (and possibly layout) on every guard poll.
    if (!data && !el.contains(document.elementFromPoint(x,y))) return 'message area obstructed';
    if (video && video !== document.getElementById('liuli-video-wallpaper')) return 'video replaced';
    if (video?.error) return 'video playback error '+video.error.code;
    if (data && override && original().action!=='play') data.independentPause=true;
    renew();
    return '';
  }
  function finish() {
    const reason=guard();
    if(reason)return reason;
    // scrollTop = 0 alone cannot recover rows evicted by the virtual list.
    // QQ's own return-to-latest arrow reloads the original history window.
    const tip=latest&&toLatest();
    restorePolicy();
    if(!empty())return 'draft appeared';
    if(tip&&tip.getBoundingClientRect().width)tip.closest('.q-notification')?.click();
    else if(!takeover)el.scrollTop=top;
    return '';
  }
  function prepare(pause) {
    const reason=guard();
    if(reason)return reason;
    reset();
    if(pause!==null) {
      if(!policy||!player||!video||!video.videoWidth)return 'video not eligible for A/B';
      if(original().action!=='play')return 'independent pause rule active';
      // Change only the live scroll flag. All real playback and scroll
      // handlers stay in place. Do not write to localStorage or IndexedDB.
      override=()=>({...original(),scroll:pause});
      policy.decision=override;
      player.syncPlayback();
      preflight=media();
    }
    return '';
  }
  function media() {
    if(!video)return null;
    const q=video.getVideoPlaybackQuality();
    return {time:video.currentTime,total:q.totalVideoFrames,dropped:q.droppedVideoFrames,
      decoded:video.webkitDecodedFrameCount??null,paused:video.paused,ready:video.readyState};
  }
  function start(pause) {
    const reason=guard();
    if(reason)return reason;
    if(pause!==null&&(video.paused||video.readyState<2||media().total===preflight.total))
      return 'No video frame progress before capture';
    const before=position();
    if(!before.rows||Math.abs(before.top-top)>4)return 'starting position was not restored';
    if(latest&&(!initial.first||!initial.last||before.first!==initial.first||before.last!==initial.last))
      return 'Visible rows changed before measurement';
    tracker = createProgressTracker();
    if (tracker.advance(entries()) === null || before.visibleIndex === null)
      return 'Loaded history or initial visible anchor unavailable';
    const now=performance.now();
    data={wallStart:Date.now(),before,mediaBefore:media(),wheel:[],scroll:[],frames:[],
      steps:[],rowChanges:[],blank:0,playing:0,paused:0,activePlaying:0,activePaused:0};
    const d=data;
    if (window.PerformanceObserver?.supportedEntryTypes?.includes('long-animation-frame')) {
      // Keep only timings. Source URLs, function names and event targets
      // can contain private information and must not enter the report.
      d.long=[];
      longFrames=new PerformanceObserver(batch=>{
        for(const e of batch.getEntries()) {
          if(e.startTime<now)continue;
          const sum=key=>e.scripts.reduce((s,v)=>s+(v[key]||0),0);
          d.long.push([e.startTime-now,e.duration,sum('duration'),sum('forcedStyleAndLayoutDuration'),
            e.styleAndLayoutStart?Math.max(0,e.startTime+e.duration-e.styleAndLayoutStart):0,e.blockingDuration]);
        }
      });
      longFrames.observe({type:'long-animation-frame'});
    }
    monitor=new MutationObserver(records=>{
      if(data!==d||!d.wheel.length)return;
      const counts = tracker.changes(records);
      if (counts.some(Boolean)) {
        d.rowChanges.push([Math.round(performance.now()-now), ...counts]);
        sampleHistory();
      }
    });
    monitor.observe(list,{childList:true});
    const tick=t=>{
      if(data!==d)return;
      if(!valid()){gone=gone||'conversation or focus changed';reset();return}
      tracker.flush();
      sampleHistory();
      d.frames.push(Math.round((t-now)*10)/10);
      if(!list.childElementCount)d.blank++;
      if(video&&d.wheel.length)video.paused?d.activePaused++:d.activePlaying++;
      frame=requestAnimationFrame(tick);
    };
    d.zero=now;
    frame=requestAnimationFrame(tick);
    return '';
  }
  function sampleHistory() {
    // After losing the overlap we cannot reconstruct the omitted distance.
    if (data.steps.at(-1)?.[1] === null) return;
    const delta = tracker.advance(entries());
    if (delta !== 0) data.steps.push([Math.round(performance.now()-data.zero), delta]);
  }
  window.addEventListener('wheel',e=>{
    if(!data||!e.isTrusted)return;
    if(!el.contains(e.target)||e.deltaY>=0||e.deltaMode!==0){gone='unexpected wheel direction or target';takeover=true;reset();return}
    const event = [Math.round(performance.now()-data.zero),Math.round(-e.deltaY),Math.max(0,Math.round(performance.now()-e.timeStamp))];
    // Only score playback between trusted wheel events. The tail used for
    // anchor verification can include intentional video resumption.
    if(video){
      data.mediaAfter=media();
      if(!data.wheel.length)data.mediaBefore=data.mediaAfter;
      data.paused=data.activePaused;
      data.playing=data.activePlaying;
    }
    data.wheel.push(event);
    tracker.wheel(e,event);
  },opts);
  el.addEventListener('scroll',e=>{
    if(!data||!e.isTrusted||e.target!==el)return;
    data.scroll.push([Math.round(performance.now()-data.zero),scrollPositions?Math.round(el.scrollTop):null]);
  },opts);
  function end() {
    const reason=guard();
    if(reason||!data)throw Error(reason||'missing capture');
    const d=data;
    cancelAnimationFrame(frame);monitor.disconnect();longFrames?.disconnect();
    tracker.flush();
    sampleHistory();
    d.after=position();
    d.mediaAfter??=media();
    d.wallEnd=Date.now();
    data=tracker=null;
    return d;
  }
  const env={detached,focused,policy:original?.().reason,qq:window.LiuliHost?.info?.versions?.qqnt,theme:window.LiuliHost?.info?.themeVersion,
    width:innerWidth,height:innerHeight,dpr:devicePixelRatio,viewport:[rect.width,rect.height],
    video:video&&[video.videoWidth,video.videoHeight,video.playbackRate],reverse,x,y,initial};
  window.__liuliExtreme={token,guard,prepare,start,end,finish,position,media,close};
  return env;
}

const pct=(a,p)=>a.length?a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1]:null;
const round=n=>Number.isFinite(n)?Math.round(n*100)/100:null;
function resources(rows,from,to){
  const samples=rows.filter(x=>x.t>=from&&x.t<=to);
  const a=samples[0],b=samples.at(-1);
  if(samples.length<3||b.t-a.t<(to-from)*.75||b.t<=a.t||b.cpu<a.cpu||!b.threads||
     !a.count||samples.some(s=>s.count!==a.count||s.threads!==a.threads))return null;
  const stat={samples:samples.length,cpu:round(100*(b.cpu-a.cpu)/(b.t-a.t)/b.threads)};
  if(b.gpuClock>a.gpuClock)for(const k of ['3D','VideoDecode','Copy']){
    const busy=b.engines[k]-a.engines[k];
    if(busy>=0)stat[k]=round(100*busy/(b.gpuClock-a.gpuClock));
  }
  return stat;
}
function summary(d,pause,inputs,environment,counters,secondsRequested=profile.seconds) {
  const {wheel,scroll,before,after,mediaBefore,mediaAfter}=d;
  const first=wheel[0]?.[0]??0,end=wheel.at(-1)?.[0]??0;
  const ms=Math.max(1,end-first);
  const frames=d.frames.filter(t=>t>=first&&t<=end);
  const gaps=frames.slice(1).map((t,i)=>t-frames[i]);
  const delivered=wheel.reduce((n,w)=>n+w[1],0);
  const cancelled=wheel.filter(w=>w[3]);
  const seconds=Array.from({length:Math.ceil(ms/1000)},()=>({
    wheels:0,scrolls:0,px:0,historyRows:0,addedRows:0,distinctRows:0,repeatedRows:0
  }));
  const bin=t=>seconds[Math.min(seconds.length-1,Math.floor((t-first)/1000))];
  for (const [t,px] of wheel) {
    const sec=bin(t);
    sec.wheels++;
    sec.px+=px;
  }
  const rows={distinct:0,sameKeyNewNode:0,sameNode:0,missingKey:0};
  let adds=0,removes=0;
  for (const [t,distinct,rebuilt,moved,missing,removed] of d.rowChanges) {
    if (t<first || t>end) continue;
    const sec=bin(t), count=distinct+rebuilt+moved+missing;
    adds+=count;
    removes+=removed;
    sec.addedRows+=count;
    sec.distinctRows+=distinct;
    sec.repeatedRows+=rebuilt;
    rows.distinct+=distinct;
    rows.sameKeyNewNode+=rebuilt;
    rows.sameNode+=moved;
    rows.missingKey+=missing;
  }
  const history={advanced:0,retreated:0,net:0,peak:0,longestStallMs:0,
    discontinuities:0,beforeInput:0,afterInput:0,visibleAdvance:null};
  let lastProgress=first;
  for (const [t,delta] of d.steps) {
    if (delta===null) { history.discontinuities++; continue; }
    if (t<first) { history.beforeInput+=delta; continue; }
    if (t>end) { history.afterInput+=delta; continue; }
    if (delta>0) history.advanced+=delta;
    else history.retreated-=delta;
    history.net+=delta;
    // A → B → A must not repeatedly earn credit for revisiting the same page.
    if (history.net>history.peak) {
      bin(t).historyRows+=history.net-history.peak;
      history.peak=history.net;
      history.longestStallMs=Math.max(history.longestStallMs,t-lastProgress);
      lastProgress=t;
    }
  }
  history.longestStallMs=Math.max(history.longestStallMs,end-lastProgress);
  if (!history.discontinuities && before.visibleIndex!=null && after.visibleIndex!=null) {
    history.visibleAdvance=before.visibleIndex+history.beforeInput+history.net+history.afterInput-after.visibleIndex;
  }
  const positions=scroll[0]?.[1]!=null;
  let advanced=0,adjusted=0,last=before.top;
  for(const [t,top] of scroll) {
    if(t<first||t>end)continue;
    bin(t).scrolls++;
    if(!positions)continue;
    if(last>=top)advanced+=last-top;
    else adjusted+=top-last;
    last=top;
  }
  const whole=seconds.slice(0,Math.floor(ms/1000));
  const fps=gaps.length?1000*gaps.length/(frames.at(-1)-frames[0]):0;
  const decoded=mediaAfter?.decoded!=null&&mediaBefore?.decoded!=null?mediaAfter.decoded-mediaBefore.decoded:null;
  const stats=resources(counters,d.wallStart+first,d.wallStart+end);
  let longFrames=null;
  if(d.long){
    const batch=d.long.filter(e=>e[0]>=first&&e[0]<end);
    const sum=i=>round(batch.reduce((n,e)=>n+e[i],0));
    longFrames={count:batch.length,duration:sum(1),scriptTime:sum(2),forcedStyleAndLayout:sum(3),
      fromStyleToEnd:sum(4),blocking:sum(5)};
  }
  const why=[];
  if(!wheel.length||wheel.some(w=>w[1]<=0)||delivered<inputs*profile.delta*.9)why.push('wheel delivery');
  if(cancelled.length)why.push('wheel cancelled');
  if(ms<secondsRequested*1000-100||delivered*1000/ms<minimumPixelsPerSecond||
    whole.some(s=>s.px<minimumPixelsPerSecond))why.push('insufficient sustained input');
  if(scroll.length<10||(positions&&advanced<environment.viewport[1]*10)||
    whole.some(s=>!s.wheels||!s.scrolls))why.push('boundary or stalled scrolling');
  if(!adds||whole.some(s=>!s.distinctRows))why.push('no fresh virtualized rows');
  if(history.discontinuities)why.push('history discontinuity');
  if(history.net<=0||history.longestStallMs>1000||whole.some(s=>!s.historyRows))why.push('stalled history');
  if(history.visibleAdvance===null||history.visibleAdvance<=0)why.push('no visible history advance');
  if(!gaps.length)why.push('no rendering callbacks');
  if(pause!==null) {
    if(d.independentPause)why.push('independent pause rule active');
    const samples=d.playing+d.paused;
    if(!samples||!mediaBefore||!mediaAfter||decoded===null||decoded<0 ||
        (pause ? d.paused<.9*samples||decoded>ms/1000*5 : d.playing<.9*samples||decoded<ms/1000*5))
      why.push('video state');
  }
  return {pause,valid:!why.length,why,ms,inputs,wheels:wheel.length,delivered,scrolls:scroll.length,
    cancelledWheels:cancelled.length,cancelledPixels:cancelled.reduce((n,w)=>n+w[1],0),
    deliveredPerSecond:Math.round(delivered*1000/ms),net:Math.round(before.top-after.top),
    advanced:positions?Math.round(advanced):null,adjusted:positions?Math.round(adjusted):null,
    adds,removes,rows,history,
    before,after,seconds,decoded,videoDrop:mediaAfter&&mediaAfter.dropped-mediaBefore.dropped,
    frames:gaps.length,rafHz:round(fps),p50:round(pct(gaps,.5)),p95:round(pct(gaps,.95)),p99:round(pct(gaps,.99)),
    worst:round(Math.max(0,...gaps)),wheelP95:pct(wheel.map(w=>w[2]),.95),
    over16:gaps.filter(g=>g>16.7).length,over33:gaps.filter(g=>g>33.4).length,over50:gaps.filter(g=>g>=50).length,
    over100:gaps.filter(g=>g>=100).length,emptyRoot:d.blank,playing:d.playing,paused:d.paused,resources:stats,longFrames};
}
function meter(){
  const rows=[];
  if(process.platform!=='win32')return {rows,close(){}};
  const ps=spawn('pwsh.exe',['-NoProfile','-NonInteractive','-File',path.join(__dirname,'qq-scroll-counters.ps1'), String(process.pid)],{
    windowsHide:true,stdio:['pipe','pipe','ignore']});
  ps.on('error',()=>{});ps.stdin.on('error',()=>{});
  createInterface({input:ps.stdout}).on('line',line=>{
    try{rows.push(JSON.parse(line))}catch{}
  });
  return {rows,close(){ps.stdin.end(); if(ps.pid&&ps.exitCode===null)ps.kill()}};
}

async function main(){
  const ab=process.argv.includes('--video-ab');
  const seconds=Number(process.argv.find(x=>x.startsWith('--seconds='))?.split('=')[1]??profile.seconds);
  if(!Number.isInteger(seconds)||seconds<profile.seconds||seconds>60)throw Error('Use --seconds=15 to --seconds=60');
  const visibleOnly=process.argv.includes('--visible');
  const scrollPositions=process.argv.includes('--scroll-positions');
  const latest=process.argv.includes('--latest');
  const warm=process.argv.includes('--warmup');
  const pairs=Number(process.argv.find(x=>x.startsWith('--pairs='))?.split('=')[1]??4);
  if(!Number.isInteger(pairs)||pairs<1||pairs>4)throw Error('Use --pairs=1 to --pairs=4');
  const firstPlay=process.argv.includes('--play-first');
  const detached=process.argv.includes('--detached');
  if(detached&&!latest)throw Error('Use --detached with --latest in a read group');
  const target=conversationTarget((await rpc('/targets')).targets,detached);
  const token=randomUUID(),slot='window.__liuliExtreme';
  const ev=async code=>(await rpc('/eval',{target,code,timeout:9000})).value;
  const call=(name,arg)=>ev(slot+'?.token==='+JSON.stringify(token)+' ? '+slot+'.'+name+'('+JSON.stringify(arg??null)+') : null');
  const report={profile:{...profile,seconds,scrollPositions},at:new Date().toISOString(),runs:[]};
  const out=path.resolve(process.argv.find(x=>x.startsWith('--out='))?.slice(6)||('qq-extreme-'+token+'.json'));
  if(fs.existsSync(out))throw Error('Choose a new output path');
  const log=()=>fs.writeFileSync(out,JSON.stringify(report,null,2));
  const stats=meter();
  let cancelled=false, restoring=null;
  const cancel=()=>{cancelled=true};
  process.once('SIGINT',cancel);
  try{
    for(let i=0;i<50&&!stats.rows.length;i++)await sleep(200);
    if(!visibleOnly&&!(await rpc('/activate',{target})).focused)throw Error('QQ conversation did not focus');
    await sleep(650);
    const args=[token,visibleOnly,latest,scrollPositions,detached].map(v=>JSON.stringify(v));
    const environment=await ev('('+bind.toString()+')('+args.join(',')+','+createProgressTracker.toString()+')');
    if(!environment||typeof environment==='string')throw Error(environment||'No bridge');
    report.environment=environment;
    console.log('Extreme upward scroll',JSON.stringify(environment));
    if(ab&&!environment.video)throw Error('Use an active video wallpaper for --video-ab');
    const phases=ab?[true,false,false,true,false,true,true,false].slice(0,pairs*2)
      .map(pause=>firstPlay?!pause:pause):[null];
    if(warm)phases.unshift(null);
    for(let index=0;index<phases.length;index++){
      const pause=phases[index];
      const prepared=await call('prepare',pause);
      if(prepared!=='')throw Error(prepared||'interrupted');
      await sleep(850);
      const armed=await call('start',pause);
      if(armed!=='')throw Error(armed||'interrupted');
      const started=performance.now();
      let inputs=0, interrupted='', checking=null, nextCheck=started;
      const check=async()=>{
        try { interrupted=await call('guard')??'lost window'; }
        catch { interrupted='lost window'; }
        finally { checking=null; }
      };
      const {x,y}=environment;
      while(!cancelled&&performance.now()-started<seconds*1000+100){
        // A blocking guard request would lower wheel frequency whenever QQ
        // drops frames. Keep at most one focus/target probe in flight.
        if(interrupted)throw Error(interrupted);
        const now=performance.now();
        if(!checking&&now>=nextCheck){nextCheck=now+250;checking=check()}
        const events=[];
        // Windows timer granularity can stretch setTimeout(16) to ~31 ms.
        // Use sub-quantum waits, then pace each small batch against the clock.
        for(let i=0;i<5;i++){
          events.push({type:'mouseWheel',x,y,deltaX:0,deltaY:profile.delta},{wait:12});
          inputs++;
        }
        await rpc('/input',{target,events});
        const slack=started+inputs*profile.interval-performance.now();
        if(slack>0)await sleep(slack);
      }
      if(checking)await checking;
      if(interrupted)throw Error(interrupted);
      if(cancelled)throw Error('Interrupted by user');
      await sleep(160);
      const raw=await call('end');
      if(!raw)throw Error('Lost capture');
      const s=summary(raw,pause,inputs,environment,stats.rows,seconds);
      s.warmup=warm&&index===0;
      report.runs.push(s);
      restoring=s;
      if(latest)await sleep(350);
      const finish=await call('finish');
      if(finish!=='')throw Error(finish||'lost conversation');
      await sleep(600);
      for(let n=0;n<36;n++){
        report.restored=await call('position');
        if(!report.restored)throw Error('Lost conversation during restore');
        if(report.restored?.first===environment.initial.first&&report.restored.last===environment.initial.last)break;
        if(latest&&(n===2||n===11)){
          const blocked=await call('guard');
          if(blocked!=='')throw Error(blocked||'lost conversation');
          // QQ can hide the return arrow until it sees a downward wheel
          // at the virtual bottom. This is strictly outside capture.
          await rpc('/input',{target,events:[{type:'mouseWheel',x,y,deltaX:0,deltaY:-profile.delta}]});
        }
        if(latest&&(n===5||n===14)){
          const reason=await call('finish');
          if(reason!=='')throw Error(reason||'lost conversation');
        }
        await sleep(120);
      }
      s.sameStartRows=!!environment.initial.first&&!!environment.initial.last&&
        s.before.first===environment.initial.first&&s.before.last===environment.initial.last;
      s.restoredPosition=report.restored;
      s.restoredRows=!!environment.initial.first&&!!environment.initial.last&&
        report.restored?.first===environment.initial.first&&report.restored?.last===environment.initial.last;
      const restoredGuard=await call('guard');
      if(restoredGuard!=='')throw Error(restoredGuard||'lost conversation during restore');
      if(Math.abs(report.restored?.top-environment.initial.top)>4)throw Error('Chat position did not reset');
      if(latest&&!s.restoredRows)throw Error('Original visible rows could not be restored');
      if(pause!==null){
        const initial=await call('media');
        for(let tries=0;tries<8;tries++){
          await sleep(250);
          const reason=await call('guard');
          if(reason!=='')throw Error(reason||'lost conversation');
          const current=await call('media');
          if(current&&!current.paused&&current.total>initial?.total){s.resumed=true;break}
        }
        if(!s.resumed)throw Error('Wallpaper playback did not resume after scroll');
      }
      restoring=null;
      log();
      console.log(index+1,JSON.stringify({...s,seconds:undefined}));
    }
  }catch(error){
    if(restoring){
      restoring.valid=false;
      restoring.why.push('restore incomplete');
    }
    report.interrupted=error.message;
    throw error;
  }finally{
    stats.close();
    try{await call('close')}finally{log();process.removeListener('SIGINT',cancel)}
  }
  console.log(out);
  if(report.runs.some(s=>!s.valid&&!s.warmup))process.exitCode=2;
}
module.exports={profile,summary,resources,createProgressTracker,conversationTarget,bind};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
