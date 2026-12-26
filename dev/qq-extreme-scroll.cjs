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

function bind(token, visibleOnly, latest) {
  const el = document.querySelector('.chat-msg-area #ml-root');
  const list = el?.querySelector('.ml-list');
  const selected = () => document.querySelector('.recent-contact .viewport-list__inner .recent-contact-item--selected') ||
    document.querySelector('.recent-contact-item--selected');
  const target = selected();
  const contact = target?.getAttribute('data-contact-id');
  if (!target || !list || !el.clientHeight || document.hidden || (!visibleOnly && !document.hasFocus()) || window.__liuliExtreme)
    return 'Open a visible, focused conversation with loaded history';
  const empty = () => ![...document.querySelectorAll('.chat-input-area [contenteditable=true]')].some(e =>
    e.innerText.trim() || e.querySelector('img:not(.ProseMirror-separator),audio,video'));
  if (!empty() || [...document.querySelectorAll('dialog[open],[aria-modal=true],.q-dialog,.q-context-menu')]
    .some(n => n.offsetHeight && getComputedStyle(n).visibility === 'visible')) return 'Unsaved draft or modal';
  const focused = document.hasFocus();
  const top = el.scrollTop;
  const unread = () => !!target.querySelector('.q-badge-sub,[class*=unread],[class*=badge-num],[class*=badge-dot],[class*=at-me],[class*=draft]');
  const toLatest = () => el.closest('.chat-msg-area')?.querySelector('.chat-msg-area__tip--bottom .downward');
  if (latest && (top!==0 || toLatest() || unread() || window.LiuliQQ?.contactType?.(target)!==2))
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
    return {top:el.scrollTop, rows:rows.length, first:ordinal(inView[0]), last:ordinal(inView.at(-1)),
      history:window.LiuliQQ?.loadedMessageSequence?.(el)?.entries?.length??null};
  }
  const initial = position();
  const controller = new AbortController();
  const opts = { capture:true, passive:true, signal:controller.signal };
  let gone = '', takeover = false, frame, data, monitor, longFrames, override, lease, preflight;
  function valid() {
    return !gone && el.isConnected && list.isConnected && target === selected() &&
      target.getAttribute('data-contact-id')===contact && !document.hidden && document.hasFocus()===focused;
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
    data = null;
    restorePolicy();
    if (!takeover && el.isConnected && selected() === target) el.scrollTop = top;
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
    if (!el.contains(document.elementFromPoint(x,y))) return 'message area obstructed';
    if (video && video !== document.getElementById('liuli-video-wallpaper')) return 'video replaced';
    if (video?.error) return 'video playback error '+video.error.code;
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
    const now=performance.now();
    data={wallStart:Date.now(),before,mediaBefore:media(),wheel:[],scroll:[],frames:[],adds:0,removes:0,blank:0,playing:0,paused:0};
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
      for(const r of records) {
        for(const node of r.addedNodes)if(node.classList?.contains('ml-item'))d.adds++;
        for(const node of r.removedNodes)if(node.classList?.contains('ml-item'))d.removes++;
      }
    });
    monitor.observe(list,{childList:true,subtree:true});
    const tick=t=>{
      if(data!==d)return;
      if(!valid()){gone=gone||'conversation or focus changed';reset();return}
      d.frames.push(Math.round((t-now)*10)/10);
      if(!list.childElementCount)d.blank++;
      if(video)video.paused?d.paused++:d.playing++;
      frame=requestAnimationFrame(tick);
    };
    d.zero=now;
    frame=requestAnimationFrame(tick);
    return '';
  }
  window.addEventListener('wheel',e=>{
    if(!data||!e.isTrusted)return;
    if(!el.contains(e.target)||e.deltaY>=0||e.deltaMode!==0){gone='unexpected wheel direction or target';takeover=true;reset();return}
    data.wheel.push([Math.round(performance.now()-data.zero),Math.round(-e.deltaY),Math.max(0,Math.round(performance.now()-e.timeStamp))]);
  },opts);
  el.addEventListener('scroll',e=>{
    if(!data||!e.isTrusted||e.target!==el)return;
    data.scroll.push([Math.round(performance.now()-data.zero),Math.round(el.scrollTop)]);
  },opts);
  function end() {
    const reason=guard();
    if(reason||!data)throw Error(reason||'missing capture');
    const d=data;
    cancelAnimationFrame(frame);monitor.disconnect();longFrames?.disconnect();
    d.after=position();
    d.mediaAfter=media();
    d.wallEnd=Date.now();
    data=null;
    return d;
  }
  const env={focused,policy:original?.().reason,qq:window.LiuliHost?.info?.versions?.qqnt,theme:window.LiuliHost?.info?.themeVersion,
    width:innerWidth,height:innerHeight,dpr:devicePixelRatio,viewport:[rect.width,rect.height],
    video:video&&[video.videoWidth,video.videoHeight,video.playbackRate],reverse,x,y,initial};
  window.__liuliExtreme={token,guard,prepare,start,end,finish,position,close};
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
  const seconds=Array.from({length:Math.ceil(ms/1000)},(_,i)=>{
    const inBin=t=>t[0]>=first+i*1000&&t[0]<first+(i+1)*1000;
    const events=scroll.filter(inBin),w=wheel.filter(inBin);
    return {wheels:w.length,scrolls:events.length,px:w.reduce((n,v)=>n+v[1],0)};
  });
  const whole=seconds.slice(0,Math.floor(ms/1000));
  let advanced=0,adjusted=0,last=before.top;
  for(const [,top] of scroll) {
    if(last>=top)advanced+=last-top;
    else adjusted+=top-last;
    last=top;
  }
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
  if(ms<secondsRequested*1000-100||delivered*1000/ms<minimumPixelsPerSecond||
    whole.some(s=>s.px<minimumPixelsPerSecond))why.push('insufficient sustained input');
  if(scroll.length<10||advanced<environment.viewport[1]*10||whole.some(s=>!s.wheels||!s.scrolls))why.push('boundary or stalled scrolling');
  if(d.adds===0&&d.removes===0)why.push('no virtualized row changes');
  if(!gaps.length)why.push('no rendering callbacks');
  if(pause!==null) {
    if(!mediaBefore||!mediaAfter||decoded===null||decoded<0 ||
        (pause ? d.paused<.9*d.frames.length||decoded>ms/1000*5 : d.playing<.9*d.frames.length||decoded<ms/1000*5))
      why.push('video state');
  }
  return {pause,valid:!why.length,why,ms,inputs,wheels:wheel.length,delivered,scrolls:scroll.length,
    deliveredPerSecond:Math.round(delivered*1000/ms),net:Math.round(before.top-after.top),
    advanced:Math.round(advanced),adjusted:Math.round(adjusted),adds:d.adds,removes:d.removes,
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
  const latest=process.argv.includes('--latest');
  const warm=process.argv.includes('--warmup');
  const pairs=Number(process.argv.find(x=>x.startsWith('--pairs='))?.split('=')[1]??4);
  if(!Number.isInteger(pairs)||pairs<1||pairs>4)throw Error('Use --pairs=1 to --pairs=4');
  const firstPlay=process.argv.includes('--play-first');
  const names=(await rpc('/targets')).targets.filter(t=>t.visible&&/^app:\/\/\.\/renderer\/index\.html.*#\/main\/message/.test(t.url));
  if(names.length!==1)throw Error('Expected one visible QQ conversation');
  const target=names[0].id,token=randomUUID(),slot='window.__liuliExtreme';
  const ev=async code=>(await rpc('/eval',{target,code,timeout:9000})).value;
  const call=(name,arg)=>ev(slot+'?.token==='+JSON.stringify(token)+' ? '+slot+'.'+name+'('+JSON.stringify(arg??null)+') : null');
  const report={profile:{...profile,seconds},at:new Date().toISOString(),runs:[]};
  const out=path.resolve(process.argv.find(x=>x.startsWith('--out='))?.slice(6)||('qq-extreme-'+token+'.json'));
  if(fs.existsSync(out))throw Error('Choose a new output path');
  const log=()=>fs.writeFileSync(out,JSON.stringify(report,null,2));
  const stats=meter();
  let cancelled=false;
  const cancel=()=>{cancelled=true};
  process.once('SIGINT',cancel);
  try{
    for(let i=0;i<50&&!stats.rows.length;i++)await sleep(200);
    if(!visibleOnly&&!(await rpc('/activate',{target})).focused)throw Error('QQ main window did not focus');
    await sleep(650);
    const environment=await ev('('+bind.toString()+')('+[token,visibleOnly,latest].map(v=>JSON.stringify(v)).join(',')+')');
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
      console.log(index+1,JSON.stringify({...s,seconds:undefined}));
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
      s.restoredRows=!!environment.initial.first&&!!environment.initial.last&&
        report.restored?.first===environment.initial.first&&report.restored?.last===environment.initial.last;
      log();
      if(Math.abs(report.restored?.top-environment.initial.top)>4)throw Error('Chat position did not reset');
      if(latest&&!s.restoredRows)throw Error('Original visible rows could not be restored');
    }
  }catch(error){
    report.interrupted=error.message;
    throw error;
  }finally{
    stats.close();
    try{await call('close')}finally{log();process.removeListener('SIGINT',cancel)}
  }
  console.log(out);
  if(report.runs.some(s=>!s.valid&&!s.warmup))process.exitCode=2;
}
module.exports={profile,summary,resources};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
