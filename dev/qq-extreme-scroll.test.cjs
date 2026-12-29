'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { profile, summary, resources, createProgressTracker, conversationTarget, bind } = require('./qq-extreme-scroll.cjs');

test('A detached run only accepts one visible QQ chat and ignores pooled windows', () => {
  const page = 'app://./renderer/index.html';
  const main = { id: 1, visible: true, url: page + '#/main/message?view=1' };
  const chat = { id: 2, visible: true, url: page + '?chatPoolWin=1#/chat?from=pool' };
  const other = [
    { ...chat, id: 3, visible: false },
    { ...chat, id: 4, url: page + '#/chat-history' },
    { ...chat, id: 5, url: 'https://example.org/renderer/index.html#/chat' },
    { ...chat, id: 6, url: page + '#/blank?next=#/chat' }
  ];
  assert.equal(conversationTarget([main, chat, ...other], false), 1);
  assert.equal(conversationTarget([main, chat, ...other], true), 2);
  assert.throws(() => conversationTarget([main, ...other], true), /one visible/);
  assert.throws(() => conversationTarget([chat, { ...chat, id: 7 }], true), /one visible/);
  assert.throws(() => conversationTarget([chat], false), /one visible/);
});

test('A pooled chat changing group must stop input and skip restoration on the new group', () => {
  let peer = 'private-group', chatType = 2, pending = false;
  const list = { isConnected: true, querySelectorAll: () => [] };
  const area = { querySelector: selector => pending && selector.includes('unread') ? {} : null };
  const root = {
    clientHeight: 300, scrollTop: 0, isConnected: true, contains: () => true,
    closest: () => area, querySelector: () => list, addEventListener() {},
    getBoundingClientRect: () => ({ top: 0, bottom: 300, left: 0, right: 400, width: 400, height: 300 })
  };
  const window = { addEventListener() {}, LiuliQQ: { loadedMessageSequence: () => ({
    entries: [{ id: 'private-message', record: { chatType, peerUid: peer } }]
  }) } };
  const document = { querySelector: () => root, querySelectorAll: () => [], hidden: false,
    hasFocus: () => true, elementFromPoint: () => root, getElementById: () => null };
  const start = runInNewContext('(' + bind.toString() + ')', {
    window, document, location: { hash: '#/chat?from=pool' }, localStorage: { getItem: () => null },
    devicePixelRatio: 1, innerWidth: 800, innerHeight: 500, AbortController,
    setTimeout() {}, clearTimeout() {}, cancelAnimationFrame() {},
    getComputedStyle: () => ({ flexDirection: 'column-reverse' })
  });
  const open = () => start('test', true, true, false, true, createProgressTracker);
  chatType = 1;
  assert.match(open(), /read group/);
  chatType = 2;
  pending = true;
  assert.match(open(), /latest message/);
  pending = false;
  const env = open();
  assert.equal(env.detached, true);
  assert(!JSON.stringify(env).includes('private-'));
  const session = window.__liuliExtreme;
  assert.equal(session.guard(), '');
  peer = 'another-group';
  root.scrollTop = -123;
  assert.match(session.guard(), /conversation changed/);
  session.close();
  assert.equal(root.scrollTop, -123);
  assert.equal(window.__liuliExtreme, undefined);
});

const environment = { viewport: [1080, 738] };
const sequence = (length, f) => Array.from({length}, (_, i) => f(i));
function capture() {
  return {
    wheel: sequence(945, i => [i * 16, 1200, 7]),
    // Virtual history rebases by 19,000px at each batch boundary.
    scroll: sequence(300, i => [i * 50, -(i % 20) * 1000]),
    before: {top:0,visibleIndex:10}, after:{top:-19000,visibleIndex:0}, wallStart:1000,
    frames:sequence(302, i => i * 50), paused:302, playing:0,
    mediaBefore:{decoded:7,dropped:2}, mediaAfter:{decoded:7,dropped:2},
    blank:0, steps:sequence(30, i => [250+i*500, 9]),
    rowChanges:sequence(300, i=>[i*50,2,4,0,0,6]),
    long:[[100,135,30,10,20,60],[550,101,42,7,12,51],[17000,800,52,22,20,670]]
  };
}
function run(overrides={}, pause=true) {
  return summary({...capture(), ...overrides}, pause, 945, environment, []);
}
test('The standard profile is sustained high-speed upward input for at least 15s', () => {
  assert.deepEqual(profile,{ delta:1200, interval:16, seconds:15 });
  const s=run();
  assert.deepEqual(s.why,[]);
  assert.equal(s.valid,true);
  assert.equal(s.delivered,1134000);
  assert.equal(s.net,19000);
  assert.equal(s.advanced-s.adjusted,s.net);
  assert.equal(s.p95,50);
  assert.equal(s.over50,301);
  assert.equal(s.over100,0);
  assert.equal(s.wheelP95,7);
  assert.deepEqual(s.longFrames,{count:2,duration:236,scriptTime:72,forcedStyleAndLayout:17,fromStyleToEnd:32,blocking:111});
});
test('Insufficient duration, missing wheels, blocked scrolling and empty lists fail', () => {
  const { wheel, scroll }=capture();
  assert.equal(run({wheel:wheel.slice(0,900)}).valid,false);
  assert.equal(run({wheel:wheel.filter((_,i)=>i%2)}).valid,false);
  assert.equal(run({wheel:wheel.filter(([t])=>t<3000||t>=4000)}).valid,false);
  assert.equal(run({wheel:wheel.filter(([t])=>t<3000||t>=3800)}).valid,false);
  assert.equal(run({scroll:scroll.filter(([t])=>t<6000||t>=7000)}).valid,false);
  assert.equal(run({scroll:scroll.map(([t])=>[t,0])}).valid,false);
  assert.equal(run({rowChanges:[]}).valid,false);
  assert.equal(run({frames:[]}).valid,false);
  assert.equal(summary(capture(),true,945,environment,[],30).valid,false);
});
test('Tracking a capped sequence detects prepends, tail recycling and reversals without retaining IDs in results', () => {
  const page=(start,size=300)=>sequence(size,i=>({id:'row-'+(i+start)}));
  const tracker=createProgressTracker();
  assert.equal(tracker.advance(page(0,18)),0);
  assert.equal(tracker.advance(page(-17,35)),17);
  assert.equal(tracker.advance(page(-17,36)),0,'appending a new message cannot count as older history');
  assert.equal(tracker.advance(page(-281)),264);
  assert.equal(tracker.advance(page(-298)),17);
  assert.equal(tracker.advance(page(-281)),-17);
  assert.equal(tracker.advance(page(-281)),0);
  assert.equal(tracker.advance(page(-999)),null,'no overlap');
  const reordered=page(-300);
  [reordered[40],reordered[41]]=[reordered[41],reordered[40]];
  assert.equal(tracker.advance(reordered),null,'inconsistent overlap');
  assert.equal(tracker.advance([...page(-282,299),{id:'row-0'}]),null,'duplicate key');
  assert.equal(tracker.advance(null),null);
  assert(run({steps:[[30,null]]}).why.includes('history discontinuity'));
});
test('History high water, visible progress and repeated rows reject churn and exclude settling', () => {
  const s=run();
  assert.deepEqual(s.history,{advanced:270,retreated:0,net:270,peak:270,longestStallMs:500,
    discontinuities:0,beforeInput:0,afterInput:0,visibleAdvance:280});
  assert.deepEqual(s.rows,{distinct:600,sameKeyNewNode:1200,sameNode:0,missingKey:0});
  assert.equal(s.seconds[0].historyRows,18);
  assert.equal(s.seconds[0].distinctRows,40);
  assert.equal(s.seconds[0].repeatedRows,80);
  const repeated=run({steps:sequence(30,i=>[i*500,i%2?-10:10])});
  assert.equal(repeated.history.peak,10);
  assert.equal(repeated.history.net,0);
  assert(repeated.why.includes('stalled history'));
  const {steps,rowChanges,scroll}=capture();
  const blocked=run({steps:steps.filter(([t])=>t<4000||t>=5000)});
  assert.equal(blocked.history.longestStallMs,1500);
  assert.equal(blocked.valid,false);
  assert(run({after:{top:0,visibleIndex:280}}).why.includes('no visible history advance'));
  assert(run({rowChanges:rowChanges.map(([t])=>[t,0,4,0,0,4])}).why.includes('no fresh virtualized rows'));
  const lean=run({scroll:scroll.map(([t])=>[t,null]), steps:[...steps,[15150,23]],
    rowChanges:[...rowChanges,[15150,8,0,0,0,0]]});
  assert.equal(lean.valid,true);
  assert.equal(lean.advanced,null);
  assert.equal(lean.adjusted,null);
  assert.equal(lean.history.peak,270);
  assert.equal(lean.history.afterInput,23);
  assert.equal(lean.adds,1800);
});
test('Row counts distinguish new nodes from moves and wheel cancellation is sampled after dispatch', () => {
  const tracker=createProgressTracker();
  const row=id=>({id,classList:{contains:cls=>cls==='ml-item'}});
  const a=row('private-id');
  assert.deepEqual(tracker.changes([{addedNodes:[a],removedNodes:[]}]),[1,0,0,0,0]);
  assert.deepEqual(tracker.changes([{addedNodes:[a,row(a.id),row(''),{}],removedNodes:[a]}]),[0,1,1,1,1]);
  const {wheel}=capture();
  const event={defaultPrevented:false};
  tracker.wheel(event,wheel[2]);
  event.defaultPrevented=true;
  tracker.flush();
  event.defaultPrevented=false;
  tracker.flush();
  const s=run({wheel});
  assert.equal(s.cancelledWheels,1);
  assert.equal(s.cancelledPixels,1200);
  assert(s.why.includes('wheel cancelled'));
});
test('A/B requires the actual video state and frame decode progress', () => {
  const playing={playing:302,paused:0};
  assert.equal(run(playing,true).valid,false);
  assert(run({independentPause:true}).why.includes('independent pause rule active'));
  assert.equal(run({playing:0,paused:0},true).valid,false);
  assert.equal(run({playing:1,paused:200},true).valid,true,'settling frames after the final wheel are excluded');
  assert.equal(run({mediaAfter:{decoded:890,dropped:0}},true).valid,false);
  assert.equal(run(playing,false).valid,false);
  assert.equal(run({mediaBefore:null,mediaAfter:null},true).valid,false);
  assert.equal(run({...playing,mediaAfter:{decoded:901,dropped:3}},false).valid,true);
  assert.equal(run({mediaBefore:null,mediaAfter:null},null).valid,true);
});
test('Windows counters normalize by logical CPUs and keep GPU engines separate', () => {
  const rows=sequence(5,i=>({t:1000+i*1000, threads:16, count:10, cpu:1000+2000*i,
    gpuClock:500+i*1000, engines:{'3D':25*i,VideoDecode:134*i,Copy:0}}));
  assert.deepEqual(resources(rows,1000,5000),{samples:5,cpu:12.5,'3D':2.5,VideoDecode:13.4,Copy:0});
  assert.equal(resources(rows,1000,9000),null);
  assert.equal(resources([],1000,5000),null);
  rows[4].count--;
  assert.equal(resources(rows,1000,5000),null);
});
