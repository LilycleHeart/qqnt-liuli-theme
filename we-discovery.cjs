'use strict';

const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const path = require('node:path').win32;
const { fileURLToPath } = require('node:url');
const run = promisify(execFile);
const MAX_MONITORS = 64;
const TTL = 10000;

// Fixed PowerShell program, not a shell command assembled from renderer input.
// -control getWallpaper is the only supported operation. Some GUI releases
// write to CONOUT$ instead of the redirected stdout. In that case, inspect
// just the text written during the request in this private, hidden console.
const PROBE = String.raw`
$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\Modules"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$steam = (Get-ItemProperty -LiteralPath 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue).SteamPath
if (!$steam) {
  $steam = (Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam' -ErrorAction SilentlyContinue).InstallPath
}
$info = @{ steam = $steam; root = ''; running = $false; current = '' }
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
foreach ($we in (Get-Process -Name wallpaper64,wallpaper32 -ErrorAction SilentlyContinue)) {
  if ($we.SessionId -ne $session) { continue }
  try {
    $exe = $we.Path
    if ($exe -notmatch '^[A-Za-z]:\\.+\\wallpaper_engine\\wallpaper(32|64)\.exe$') { continue }
    $sig = Get-AuthenticodeSignature -LiteralPath $exe
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN=(Skutta Software GmbH|Kristjan Skutta)(,|$)') { continue }
    $we.Refresh()
    if ($we.HasExited -or $we.Path -ne $exe) { continue }
    $info.root = [IO.Path]::GetDirectoryName($exe)
    $info.running = $true
    if (!$env:LIULI_WE_MONITOR) { break }
    $index = [int]$env:LIULI_WE_MONITOR
    if ($index -lt 0 -or $index -ge 64) { break }
    $before = $Host.UI.RawUI.CursorPosition
    $start = [Diagnostics.ProcessStartInfo]::new($exe)
    $start.Arguments = '-control getWallpaper -monitor ' + $index
    $start.WorkingDirectory = $info.root
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    if ($we.HasExited) { break }
    $query = [Diagnostics.Process]::Start($start)
    try {
      $stdout = $query.StandardOutput.ReadToEndAsync()
      $stderr = $query.StandardError.ReadToEndAsync()
      if (!$query.WaitForExit(3500) -or $query.ExitCode -ne 0) { break }
      if ($stdout.Wait(200)) { $info.current = $stdout.Result.Trim() }
      if (!$info.current -and $before.X -eq 0 -and $before.Y -eq 0) {
        $after = $Host.UI.RawUI.CursorPosition
        $width = $Host.UI.RawUI.BufferSize.Width
        $count = $after.Y * $width + $after.X
        if ($count -gt 0 -and $count -le 32768 -and $width -gt 0 -and $width -le 32768) {
          $rect = [Management.Automation.Host.Rectangle]::new(0, 0, $width - 1, $after.Y)
          $cells = $Host.UI.RawUI.GetBufferContents($rect)
          $text = [Text.StringBuilder]::new()
          for ($i=0; $i -lt $count; $i++) {
            $cell = $cells[[int][Math]::Floor($i / $width), ($i % $width)]
            if ($cell.BufferCellType -ne 'Trailing') { [void]$text.Append($cell.Character) }
          }
          $info.current = $text.ToString().Trim()
        }
      }
    } finally { $query.Dispose() }
    break
  } catch { if ($info.running) { break } }
}
[Console]::WriteLine((ConvertTo-Json -Compress -InputObject $info))
`;

async function probeWindows(monitor) {
  if (process.platform !== 'win32') return {};
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await run(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', PROBE], {
    windowsHide: true, timeout: 8000, maxBuffer: 256 * 1024, encoding: 'utf8',
    env: { ...process.env, LIULI_WE_MONITOR: monitor == null ? '' : String(monitor) }
  });
  return JSON.parse(stdout.trim());
}

function localPath(raw) {
  if (typeof raw !== 'string' || raw.length > 32768) return '';
  let value = raw.trim().replace(/^"(.*)"$/, '$1');
  if (/^file:/i.test(value)) {
    try { value = fileURLToPath(value, { windows: true }); } catch { return ''; }
  }
  if (!/^[a-z]:[\\/]/i.test(value) || /[:<>"|?*\x00-\x1f]/.test(value.slice(2))) return '';
  return path.normalize(value);
}

async function readSmall(filename, limit) {
  let handle;
  try {
    handle = await fs.open(filename, 'r');
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) return '';
    const data = Buffer.alloc(info.size);
    const { bytesRead } = await handle.read(data, 0, data.length, 0);
    return data.toString('utf8', 0, bytesRead).replace(/^\uFEFF/, '');
  } catch { return ''; }
  finally { await handle?.close().catch(() => {}); }
}

function unique(paths) {
  const seen = new Set();
  return paths.filter(p => {
    if (!p || seen.has(p.toLowerCase())) return false;
    seen.add(p.toLowerCase());
    return true;
  });
}

function playlistFiles(items) {
  if (!Array.isArray(items)) return [];
  return unique(items.slice(0, 5000).map(v => localPath(typeof v === 'string' ? v : v?.file)));
}

function namedPlaylists(source) {
  if (!source || typeof source !== 'object') return [];
  const lists = [], duplicates = new Map();
  let remaining = 50000;
  for (const [slot, row] of Object.entries(source)) {
    if (lists.length >= 256 || remaining <= 0) break;
    if (!Array.isArray(row?.items)) continue;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    const token = typeof row.id === 'string' && row.id ? row.id : name || slot;
    const index = duplicates.get(token) || 0;
    duplicates.set(token, index + 1);
    // Track edits and reordering without hashing the playlist's changing contents.
    const id = createHash('sha256').update(JSON.stringify([token, index])).digest('hex');
    const files = playlistFiles(row.items.slice(0, remaining));
    remaining -= Math.min(5000, row.items.length);
    lists.push({ id, name, files });
  }
  return lists;
}

function profileSettings(raw) {
  let config;
  try { config = JSON.parse(raw); } catch { return {}; }
  // Ignore recent history and screensavers. The profile key is installation-
  // specific; some versions put the active profile name at the top level.
  const accounts = Object.values(config || {});
  const profiles = [...accounts.filter(v => typeof v === 'string').map(key => config[key]), config, ...accounts];
  for (const profile of profiles) {
    const general = profile?.general;
    const selected = general?.wallpaperconfig?.selectedwallpapers;
    const slots = Object.entries(selected && typeof selected === 'object' ? selected : {})
      .filter(([, item]) => localPath(item?.file))
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .slice(0, MAX_MONITORS).map(([, item]) => item);
    const playlists = namedPlaylists(general?.playlists);
    if (slots.length || playlists.length) return { slots, playlists };
  }
  return {};
}

function createDiscovery({
  probe = probeWindows, read = readSmall, now = Date.now,
  stat = name => fs.stat(name), defaultSteam = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam')
} = {}) {
  let last, pending, primary;
  const info = async name => {
    if (!name) return null;
    try { return await stat(name); } catch { return null; }
  };
  const isFile = async name => (await info(name))?.isFile() || false;
  const isDir = async name => (await info(name))?.isDirectory() || false;

  async function locate(data) {
    let root = localPath(data.root);
    if (!(await isDir(root))) root = '';
    const libraries = unique([localPath(data.steam), localPath(defaultSteam)]);
    if (root && /\\steamapps\\common\\wallpaper_engine$/i.test(root))
      libraries.push(path.resolve(root, '..', '..', '..'));
    for (const base of unique(libraries)) {
      const vdf = await read(path.join(base, 'steamapps', 'libraryfolders.vdf'), 2 * 1024 * 1024);
      for (const [, value] of vdf.matchAll(/^\s*"(?:path|\d+)"\s+"([^"\r\n]+)"/gmi))
        libraries.push(localPath(value.replace(/\\\\/g, '\\')));
    }
    const workshopRoots = [];
    for (const base of unique(libraries).slice(0, 64)) {
      const steamapps = path.join(base, 'steamapps');
      if (!root) {
        const candidate = path.join(steamapps, 'common', 'wallpaper_engine');
        if (await isFile(path.join(candidate, 'config.json'))) root = candidate;
      }
      const workshop = path.join(steamapps, 'workshop', 'content', '431960');
      if (await isDir(workshop)) workshopRoots.push(workshop);
    }
    return { root, workshopRoots };
  }

  async function scan(monitor, needCurrent) {
    let data;
    try { data = await probe(needCurrent ? monitor : null); } catch { data = {}; }
    const { root, workshopRoots } = await locate(data);
    const running = data.running === true && !!root && root === localPath(data.root);
    const configFile = root && path.join(root, 'config.json');
    const mtime = (await info(configFile))?.mtimeMs;
    const { slots = [], playlists = [] } = profileSettings(configFile ? await read(configFile, 16 * 1024 * 1024) : '');
    const valid = (await Promise.all(slots.map(async item => {
      const file = localPath(item.file);
      return await isFile(file) ? { file, items: item.playlist?.items } : null;
    }))).filter(Boolean);
    const answer = running && needCurrent ? localPath(data.current) : '';
    let api = await isFile(answer) ? answer : '';
    const slot = valid[monitor];
    if (!monitor && api) primary = { root, mtime, api, at: now() };
    // Some 2.8 builds return the primary project for every -monitor index,
    // even while the two displays have separate saved projects. With a
    // playlist the API result can also be newer than either saved path.
    if (api && monitor && slot && slot.file.toLowerCase() !== api.toLowerCase() &&
        slot.file.toLowerCase() !== valid[0].file.toLowerCase()) {
      if (primary?.root !== root || primary.mtime !== mtime || now() - primary.at >= TTL) {
        try {
          const first = await probe(0);
          if (first.running && localPath(first.root) === root)
            primary = { root, mtime, api: localPath(first.current), at: now() };
        } catch { /* An unconfirmed secondary result must not override the saved selection. */ }
      }
      if (primary?.root !== root || !primary.api || primary.mtime !== mtime ||
          now() - primary.at >= TTL || primary.api.toLowerCase() === api.toLowerCase()) api = '';
    }
    if (api && monitor > 0 && !slot && valid.length) api = '';
    const current = api || slot?.file || '';
    const source = api ? 'api' : current ? 'config' : 'none';
    const currentFiles = valid.map(s => s.file);
    if (api && monitor <= currentFiles.length) currentFiles[monitor] = api;
    const playlist = [];
    if (Array.isArray(slot?.items)) {
      const paths = playlistFiles(slot.items);
      for (let i = 0; i < paths.length; i += 32) {
        const batch = paths.slice(i, i + 32);
        const ok = await Promise.all(batch.map(isFile));
        playlist.push(...batch.filter((_, index) => ok[index]));
      }
    }
    const result = { running, root, workshopRoots, current, source, currentFiles, playlist, playlists, monitorCount: currentFiles.length };
    last = { result, monitor, needCurrent, configFile, mtime, time: now() };
    return result;
  }

  return async function discover({ monitor = 0, needCurrent = true, refresh = false } = {}) {
    if (!Number.isInteger(monitor) || monitor < 0 || monitor >= MAX_MONITORS) throw new Error('monitor');
    const cached = last;
    if (!refresh && cached && cached.monitor === monitor && (cached.needCurrent || !needCurrent) &&
        now() - cached.time < TTL && (await info(cached.configFile))?.mtimeMs === cached.mtime)
      return cached.result;
    if (pending?.monitor === monitor && (pending.needCurrent || !needCurrent)) return pending.work;
    const job = { monitor, needCurrent, work: scan(monitor, needCurrent) };
    pending = job;
    try { return await job.work; } finally { if (pending === job) pending = null; }
  };
}

module.exports = { createDiscovery };
