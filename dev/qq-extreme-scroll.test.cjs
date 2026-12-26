'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { profile, summary, resources } = require('./qq-extreme-scroll.cjs');

const environment = { viewport: [1080, 738] };
const sequence = (length, f) => Array.from({length}, (_, i) => f(i));
function capture() {
  return {
    wheel: sequence(945, i => [i * 16, 1200, 7]),
    // Virtual history rebases by 19,000px at each batch boundary.
    scroll: sequence(300, i => [i * 50, -(i % 20) * 1000]),
    before: {top:0}, after:{top:-19000}, wallStart:1000,
    frames:sequence(302, i => i * 50), paused:302, playing:0,
    mediaBefore:{decoded:7,dropped:2}, mediaAfter:{decoded:7,dropped:2},
    blank:0, adds:1800, removes:1802,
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
  assert.equal(run({adds:0,removes:0}).valid,false);
  assert.equal(run({frames:[]}).valid,false);
  assert.equal(summary(capture(),true,945,environment,[],30).valid,false);
});
test('A/B requires the actual video state and frame decode progress', () => {
  const playing={playing:302,paused:0};
  assert.equal(run(playing,true).valid,false);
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
