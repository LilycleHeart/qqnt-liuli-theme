'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { selectWallpaper } = require('../we-library.cjs');

// Synthetic signatures only. Tests do not access Steam, the user's desktop,
// any live project, the network or Wallpaper Engine.
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const jpeg = Buffer.from('ffd8ffe000104a464946000101000001', 'hex');
const gif = Buffer.from('GIF89a0123456789');
const webp = Buffer.from('RIFF0000WEBPVP8 ');
const mp4 = Buffer.from('000000186674797069736f6d00000200', 'hex');
const webm = Buffer.from('1a45dfa39f4286810142f7810142f281', 'hex');
const chooseFirst = () => 0;

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'll-we-fixture-'));
  const realBase = await fs.realpath(base);
  t.after(async () => {
    const actual = await fs.realpath(base);
    if (actual !== realBase || path.dirname(actual) !== await fs.realpath(os.tmpdir()) ||
        !path.basename(actual).startsWith('ll-we-fixture-')) throw new Error('Unexpected test directory');
    await fs.rm(base, { recursive: true, force: true });
  });
  const root = path.join(realBase, 'Steam', 'steamapps', 'common', 'wallpaper_engine');
  const workshop = path.join(realBase, 'Steam', 'steamapps', 'workshop', 'content', '431960');
  const custom = path.join(root, 'projects', 'myprojects');
  const defaults = path.join(root, 'projects', 'defaultprojects');
  const info = { root, workshopRoots: [workshop], playlist: [], current: '' };
  async function project(parent, id, meta, files) {
    const folder = path.join(parent, id);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'project.json'), '\uFEFF' + JSON.stringify(meta));
    for (const [name, bytes] of Object.entries(files)) {
      const dest = path.join(folder, name);
      await fs.mkdir(path.dirname(dest), {recursive: true});
      await fs.writeFile(dest, bytes);
    }
    return folder;
  }
  const select = (mode = 'current', previous = '', random = chooseFirst) =>
    selectWallpaper(info, { mode, previous, random });
  return { base: realBase, info, workshop, custom, defaults, project, select };
}

test('current paths for packaged scenes, Web and nested video assets stay inside their project', async t => {
  const { info, workshop, defaults, custom, project, select } = await fixture(t);
  const scene = await project(workshop, '42', {type:'Scene',file:'forest.json',preview:'preview.gif'},
    { 'forest.pkg':'opaque', 'preview.gif':gif });
  info.current = path.join(scene, 'forest.pkg');
  const a = await select();
  assert.deepEqual(a, {id:a.id, type:'preview', file:path.join(scene, 'preview.gif'), preview:'', count:1});
  assert.match(a.id, /^[a-f0-9]{64}$/);
  for (const name of ['project.json', 'forest.json', '']) {
    info.current = path.join(scene, name);
    assert.equal((await select()).id, a.id);
  }
  const web = await project(defaults, 'local', {type:'web', file:'index.html', preview:'still.jpg'},
    { 'index.html':'<script>throw new Error()</script>', 'still.jpg':jpeg });
  info.current = path.join(web, 'index.html');
  assert.equal((await select()).file, path.join(web, 'still.jpg'));
  const folder = await project(custom, 'Project 123', {type:'VIDEO',file:'./videos/clip..MP4',preview:'p.webp'},
    {'videos/clip..MP4':mp4, 'p.webp':webp});
  info.current = path.join(folder, 'videos', 'clip..MP4');
  const result = await select();
  assert.equal(result.type, 'video');
  assert.equal(result.file, info.current);
  assert.equal(result.preview, path.join(folder, 'p.webp'));
  assert.notEqual(result.id, a.id);
  assert.equal((await select('library')).count, 2, 'Built-in default projects must not enter the random library');
});

test('native resolution binds an exact key to a fresh explicit scene or web manifest', async t => {
  const { info, workshop, project } = await fixture(t);
  for (const kind of ['scene', 'web']) {
    const file = kind === 'web' ? 'page/index.html' : 'scene.json';
    const entry = kind === 'web' ? file : 'scene.pkg';
    const manifest = {type:kind, file, preview:'still.png'};
    const folder = await project(workshop, kind, manifest, { [entry]:'opaque', 'still.png':png });
    info.current = path.join(folder, 'project.json');
    const preview = await selectWallpaper(info, {includeMetadata:true});
    const exact = {mode:'library', projectKey:preview.projectKey, refresh:true};
    assert.equal(preview.native, undefined);
    assert.equal((await selectWallpaper(info, exact)).native, undefined);
    assert.equal((await selectWallpaper(info, {mode:'library', live:true})).native, undefined);
    const live = () => selectWallpaper(info, {...exact,live:true});
    const chosen = await live();
    assert.equal(chosen.id, preview.id);
    assert.equal(chosen.native.project, info.current);
    assert.match(chosen.native.manifestHash, /^[a-f0-9]{64}$/);
    await fs.writeFile(path.join(folder,entry),'new entry, unchanged preview');
    const updated = await live();
    assert.notEqual(updated.id, chosen.id);
    await fs.writeFile(info.current, JSON.stringify({...manifest,title:'updated'}));
    assert.notEqual((await live()).id, updated.id);
    await fs.writeFile(info.current, JSON.stringify({...manifest,type:'application'}));
    await assert.rejects(live(), /no-project|no-library/);
  }
});

test('playlists deduplicate projects and never repeat when another valid project is available', async t => {
  const { info, workshop, project, select } = await fixture(t);
  const first = await project(workshop, '1', {type:'video',file:'clip.webm'}, {'clip.webm':webm});
  const other = await project(workshop, '2', {type:'image',file:'photo.png'}, {'photo.png':png});
  info.playlist = [path.join(first,'clip.webm'), path.join(first,'project.json'), path.join(other,'photo.png')];
  const a = await select('playlist');
  assert.equal(a.type, 'video');
  assert.equal(a.count, 2);
  assert.equal(a.preview, '');
  const b = await select('playlist', a.id);
  assert.equal(b.type, 'image');
  assert.notEqual(b.id, a.id);
  info.playlist = [path.join(first,'clip.webm')];
  assert.equal((await select('playlist', a.id)).id, a.id, 'Only one available item may repeat');
});

test('presets use their own preview and require a valid non-application sibling dependency', async t => {
  const { info, workshop, project, select } = await fixture(t);
  await project(workshop, '1', {type:'web',file:'page.html',preview:'parent.jpg'},
    { 'page.html':'<div></div>', 'parent.jpg':jpeg });
  await project(workshop, '2', {type:'application',file:'run.exe',preview:'pic.jpg'},
    { 'run.exe':'MZ', 'pic.jpg':jpeg });
  for (const [id, target] of [['3','1'], ['4','2'], ['5','6'], ['6','5'], ['7','../1'], ['8','99']]) {
    const dir = await project(workshop, id, {preset:{version:1}, dependency:target, preview:'own.png'}, {'own.png':png});
    info.current = path.join(dir,'project.json');
    if (id === '3') {
      const chosen = await select();
      assert.equal(chosen.type, 'preview');
      assert.equal(chosen.file, path.join(dir,'own.png'));
    } else await assert.rejects(select(), {message:'unsupported'});
  }
  assert.equal((await select('library')).count, 2);
});

test('local libraries share scans briefly but selected assets are checked again and changes get a new id', async t => {
  const { base, info, workshop, project, select } = await fixture(t);
  const second = path.join(base, 'D', 'workshop', 'content', '431960');
  info.workshopRoots.push(workshop, second);
  await project(workshop, '1', {type:'image', file:'a.png'}, {'a.png':png});
  await project(second, '88', {type:'image', file:'b.jpg'}, {'b.jpg':jpeg});
  const scan = t.mock.method(fs, 'readdir');
  const first = await select('library');
  const scans = scan.mock.callCount();
  assert.equal(scans, 2);
  await fs.appendFile(first.file, 'changed');
  const changed = await select('library');
  assert.notEqual(first.id, changed.id);
  assert.equal(changed.count, 2);
  assert.notEqual((await select('library', changed.id)).file, first.file);
  await fs.writeFile(first.file, 'MZnot the original image');
  const fallback = await select('library');
  assert.equal(fallback.file, path.join(second, '88', 'b.jpg'));
  assert.equal(fallback.count, 1);
  assert.equal(scan.mock.callCount(), scans);
  await fs.unlink(fallback.file);
  await assert.rejects(select('library'), {message: 'no-library'});
});

test('skips applications, missing assets, bad metadata, paths outside projects and disguised files', async t => {
  const { info, base, workshop, project, select } = await fixture(t);
  const outside = path.join(base,'outside.png');
  await fs.writeFile(outside, png);
  const cases = [
    [{type:'application',file:'run.exe', preview:'p.png'}, {'run.exe':'MZ', 'p.png':png}],
    [{type:'image',file:outside}, {}],
    [{type:'image',file:'../1/p.png'}, {}],
    [{type:'scene',file:'../1/run.exe',preview:'p.png'}, {'p.png':png}],
    [{type:'image',file:'x.png:foo.png'}, {}],
    [{type:'image',file:'NUL.jpg'}, {}],
    [{type:'image',file:'\\\\server\\share\\image.jpg'}, {}],
    [{type:'video',file:'movie.mp4'}, {'movie.mp4':jpeg}],
    [{type:'image',file:'mask.jpg'}, {'mask.jpg':'MZ disguised file'}],
    [{type:'scene',file:'scene.json',preview:'missing.gif'}, {'scene.pkg':'x'}],
    [{type:'web',file:'index.html',preview:'p.png'}, {'p.png':png}],
    [{type:'scene',file:'scene.json',preview:'file.svg'}, {'scene.json':'{}','file.svg':'<svg />'}],
    [{preview:'p.png'}, {'p.png':png}],
    [{type:'image',file:'a.png'}, {'project.json':'{broken','a.png':png}],
    [{type:'image',file:'a.png'}, {'project.json':' '.repeat(1024 * 1024 + 1),'a.png':png}]
  ];
  for (let i=0; i<cases.length; ++i)
    info.playlist.push(path.join(await project(workshop,String(i+1),...cases[i]),'project.json'));
  await assert.rejects(select(), {message:'no-current'});
  await assert.rejects(select('library'), {message:'no-library'});
  await assert.rejects(select('playlist'), {message:'no-playlist'});
  for (const p of [outside, '\\\\server\\share\\file.png', '\\\\?\\C:\\bad.png',
    path.join(workshop, '1', 'p.png'), workshop + path.sep + '1' + path.sep + '..' + path.sep + 'p.png']) {
    info.current = p;
    await assert.rejects(select(), {message:'unsupported'});
  }
});

test('refuses project junctions, linked media and private targets hidden behind a nested folder', async t => {
  const { info, base, workshop, project, select } = await fixture(t);
  const external = await project(base, 'external', {type:'image',file:'p.png'}, {'p.png':png});
  const projectDir = await project(workshop,'1',{type:'image',file:'folder/p.png'},{});
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  await fs.symlink(external, path.join(workshop,'2'), kind);
  await fs.symlink(external, path.join(projectDir,'folder'), kind);
  const hard = await project(workshop,'3',{type:'image',file:'p.png'},{});
  await fs.writeFile(path.join(base,'private.png'), png);
  await fs.link(path.join(base,'private.png'), path.join(hard,'p.png'));
  for (const i of ['1','2','3']) {
    info.current = path.join(workshop, i, 'project.json');
    await assert.rejects(select(), {message:'unsupported'});
  }
  await assert.rejects(select('library'), {message:'no-library'});
});
