'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path').win32;

// One helper for the whole QQ process, only while Windows rules are needed.
// Its program never changes. Settings are JSON on stdin; stdout carries flags,
// a physical monitor rectangle and indexes into the user's own application list.
// No window text, paths, process identifiers or audio samples leave the helper.
const WATCH = String.raw`
$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\Modules"
Add-Type -ReferencedAssemblies System.dll,System.Core.dll,System.Web.Extensions.dll -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

public static class PlaybackSensor {
  public class Options {
    public int revision, owner;
    public bool window, audio, display;
    public string[] apps;
  }
  class Sample {
    public int revision, app = -1;
    public bool external, maximized, fullscreen, sleeping, otherAudio;
    public bool displayAvailable = true, audioAvailable = true;
    public int[] monitor;
    public List<int> audioApps = new List<int>();
  }

  [StructLayout(LayoutKind.Sequential)] struct Rect { public int l,t,r,b; }
  [StructLayout(LayoutKind.Sequential)] struct Point { public int x,y; }
  [StructLayout(LayoutKind.Sequential)] struct Info { public int size; public Rect bounds,work; public int flags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder name, int size);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out int pid);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr w, uint flags);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr m, ref Info info);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr w, out Rect r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr w, ref Point p);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder name, ref int size);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

  // -2 = QQ or Windows system audio, -1 = an unrelated app. Query just the
  // foreground owner and audible sessions, without enumerating processes.
  static int Match(int pid, Options o) {
    if (pid == 0 || pid == o.owner) return -2;
    IntPtr h = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
    if (h == IntPtr.Zero) return -1;
    try {
      int size = 1024;
      var name = new StringBuilder(size);
      if (!QueryFullProcessImageName(h, 0, name, ref size)) return -1;
      string exe = Path.GetFileName(name.ToString());
      if (String.Equals(exe, "QQ.exe", StringComparison.OrdinalIgnoreCase)) return -2;
      return Array.FindIndex(o.apps, a => String.Equals(a, exe, StringComparison.OrdinalIgnoreCase));
    } finally { CloseHandle(h); }
  }

  static void Foreground(Options o, Sample s) {
    IntPtr w = GetForegroundWindow();
    if (w == IntPtr.Zero || IsIconic(w)) return;
    var cls = new StringBuilder(128);
    GetClassName(w, cls, cls.Capacity);
    switch (cls.ToString()) {
      case "Progman": case "WorkerW": case "Shell_TrayWnd":
      case "Shell_SecondaryTrayWnd": case "NotifyIconOverflowWindow": return;
    }
    int pid;
    if (GetWindowThreadProcessId(w, out pid) == 0) return;
    int match = Match(pid, o);
    if (match == -2) return;
    s.external = true;
    s.app = match;
    s.maximized = IsZoomed(w);
    var info = new Info { size = Marshal.SizeOf(typeof(Info)) };
    if (!GetMonitorInfo(MonitorFromWindow(w, 2), ref info)) return;
    Rect b = info.bounds, r;
    s.monitor = new[] { b.l, b.t, b.r - b.l, b.b - b.t };
    // Use the client area, not invisible resize borders of a maximized window.
    var p = new Point();
    if (GetClientRect(w, out r) && ClientToScreen(w, ref p)) {
      s.fullscreen = p.x <= b.l+1 && p.y <= b.t+1 && p.x+r.r >= b.r-1 && p.y+r.b >= b.b-1;
      if (s.fullscreen) s.maximized = false;
    }
  }

  // GUID_SESSION_DISPLAY_STATUS: Windows delivers the initial state as well
  // as changes. 0 = off, 1 = on, 2 = dimmed (not off).
  delegate uint PowerCallback(IntPtr context, uint type, IntPtr setting);
  [StructLayout(LayoutKind.Sequential)] struct Subscription { public PowerCallback callback; public IntPtr context; }
  [DllImport("powrprof.dll")] static extern uint PowerSettingRegisterNotification(ref Guid key, uint flags, ref Subscription recipient, out IntPtr handle);
  [DllImport("powrprof.dll")] static extern uint PowerSettingUnregisterNotification(IntPtr handle);
  static Subscription recipient = new Subscription { callback = PowerChanged };
  static IntPtr subscription;
  static volatile bool off;
  static uint PowerChanged(IntPtr context, uint type, IntPtr data) {
    if (type == 0x8013 && data != IntPtr.Zero && Marshal.ReadInt32(data, 16) == 4) {
      off = Marshal.ReadInt32(data, 20) == 0;
      wake.Set();
    }
    return 0;
  }
  static void WatchDisplay(bool enabled) {
    if (enabled && subscription == IntPtr.Zero) {
      var key = new Guid("2B84C20E-AD23-4DDF-93DB-05FFBD7EFCA5");
      try {
        if (PowerSettingRegisterNotification(ref key, 2, ref recipient, out subscription) != 0) subscription = IntPtr.Zero;
      } catch (EntryPointNotFoundException) { }
    } else if (!enabled && subscription != IntPtr.Zero) {
      PowerSettingUnregisterNotification(subscription);
      subscription = IntPtr.Zero;
      off = false;
    }
  }

  // Core Audio COM methods must keep native vtable order. Unused methods
  // are placeholders. Only render sessions are examined, never microphones.
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Devices {}
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevices { void EnumAudioEndpoints(int direction, uint mask, out ICollection devices); }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ICollection { void GetCount(out uint count); void Item(uint i, out IDevice device); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice { void Activate(ref Guid iid, uint context, IntPtr options, out IManager manager); }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IManager { void GetAudioSessionControl(); void GetSimpleAudioVolume(); void GetSessionEnumerator(out ISessions sessions); }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISessions { void GetCount(out int count); void GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object session); }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISession {
    void GetState(out int state);
    void GetName(); void SetName(); void GetIcon(); void SetIcon(); void GetGroup(); void SetGroup();
    void Register(); void Unregister(); void GetID(); void GetInstanceID(); void GetProcessId(out int pid);
  }
  [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMeter { void GetPeakValue(out float peak); }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IVolume { void SetVolume(); void GetMasterVolume(out float level); void SetMute(); void GetMute(out bool muted); }

  static void Release(object obj) { if (obj != null) Marshal.ReleaseComObject(obj); }
  static readonly Dictionary<int, long> audible = new Dictionary<int, long>();
  static readonly Stopwatch clock = Stopwatch.StartNew();
  static void CheckSessions(IDevice device, Options o) {
    var iid = typeof(IManager).GUID;
    IManager manager = null;
    ISessions sessions = null;
    try {
      device.Activate(ref iid, 23, IntPtr.Zero, out manager);
      manager.GetSessionEnumerator(out sessions);
      int count;
      sessions.GetCount(out count);
      for (int i=0; i<count; ++i) {
        object obj = null;
        try {
          sessions.GetSession(i, out obj);
          var session = (ISession)obj;
          int state, pid;
          session.GetState(out state);
          if (state != 1) continue;
          float peak, level;
          bool muted;
          ((IMeter)obj).GetPeakValue(out peak);
          if (peak < 0.0001f) continue;
          ((IVolume)obj).GetMute(out muted);
          ((IVolume)obj).GetMasterVolume(out level);
          if (muted || level <= 0) continue;
          session.GetProcessId(out pid);
          int match = Match(pid, o);
          // Avoid rapid toggles during short gaps in speech and music.
          if (match != -2) audible[match] = clock.ElapsedMilliseconds + 1650;
        } catch (COMException) { } catch (InvalidCastException) { }
        finally { Release(obj); }
      }
    } finally { Release(sessions); Release(manager); }
  }

  static void Playback(Options o, Sample s) {
    IDevices devices = null;
    ICollection active = null;
    s.audioAvailable = false;
    try {
      devices = (IDevices)new Devices();
      devices.EnumAudioEndpoints(0, 1, out active);
      uint count;
      active.GetCount(out count);
      for (uint i=0; i<count; ++i) {
        IDevice device = null;
        try {
          active.Item(i, out device);
          CheckSessions(device, o);
          s.audioAvailable = true;
        } catch (COMException) { } catch (InvalidCastException) { }
        finally { Release(device); }
      }
    } catch (COMException) { } catch (InvalidCastException) { }
    finally { Release(active); Release(devices); }
    foreach (var entry in audible) {
      if (entry.Value < clock.ElapsedMilliseconds) continue;
      if (entry.Key < 0) s.otherAudio = true;
      else s.audioApps.Add(entry.Key);
    }
    s.audioApps.Sort();
  }

  // Blocking pipe reads use a separate thread. EOF wakes the sampler and
  // closes it even if the parent exited without running JS cleanup.
  static readonly AutoResetEvent wake = new AutoResetEvent(false);
  static volatile bool eof;
  static string pending;
  static void ReadOptions() {
    try {
      using (var input = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8)) {
        string line;
        while ((line = input.ReadLine()) != null) {
          Interlocked.Exchange(ref pending, line);
          wake.Set();
        }
      }
    } catch (IOException) {}
    finally { eof = true; wake.Set(); }
  }
  public static void Run() {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) {}
    new Thread(ReadOptions) { IsBackground=true }.Start();
    var json = new JavaScriptSerializer();
    var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush=true };
    Options opt = null;
    string last = null;
    try {
      while (!eof) {
        string config = Interlocked.Exchange(ref pending, null);
        if (config != null) {
          opt = json.Deserialize<Options>(config);
          audible.Clear();
          WatchDisplay(opt.display);
        }
        if (opt != null) {
          var s = new Sample { revision=opt.revision, sleeping=off && opt.display,
            displayAvailable=!opt.display || subscription!=IntPtr.Zero };
          if (opt.window) Foreground(opt, s);
          if (opt.audio) Playback(opt, s);
          string message = json.Serialize(s);
          if (message != last) output.WriteLine(message);
          last = message;
        }
        wake.WaitOne(opt == null || (!opt.audio && !opt.window) ? Timeout.Infinite : 600);
      }
    } finally { WatchDisplay(false); }
  }
}
'@
[PlaybackSensor]::Run()
`;

function normalize(options) {
  const names = Array.isArray(options?.apps) ? options.apps : [];
  const apps = [...new Set(names.slice(0, 32)
    .filter(x => typeof x === 'string' && x.length <= 255 && !/[<>:"/\\|?*\x00-\x1f]/.test(x))
    .map(x => x.trim().toLowerCase()).filter(x => /^.+\.exe$/u.test(x)))].sort();
  return { window: options?.window === true, audio: options?.audio === true,
    display: options?.display === true, apps };
}

function decode(data, options) {
  const match = index => Number.isInteger(index) && index >= 0 ? options.apps[index] || '' : '';
  const external = options.window && data.external === true;
  const rect = data.monitor;
  const monitor = external && Array.isArray(rect) && rect.length === 4 && rect.every(Number.isSafeInteger) &&
    rect[2] > 0 && rect[3] > 0 ? { x: rect[0], y: rect[1], width: rect[2], height: rect[3] } : null;
  const audioApps = options.audio && Array.isArray(data.audioApps)
    ? [...new Set(data.audioApps.map(match).filter(Boolean))] : [];
  const otherAudio = options.audio && data.otherAudio === true;
  return {
    available: true, external, maximized: external && data.maximized === true,
    fullscreen: external && data.fullscreen === true, monitor, app: external ? match(data.app) : '',
    audio: otherAudio || audioApps.length > 0, audioApps, otherAudio,
    sleeping: options.display && data.sleeping === true,
    audioAvailable: !options.audio || data.audioAvailable === true,
    displayAvailable: !options.display || data.displayAvailable === true
  };
}

module.exports = function createSensor({ onSample, onError, launch = spawn, platform = process.platform,
  timeoutMs = 12000, retries = [1500, 5000, 20000] } = {}) {
  let worker, options, retry, watchdog, disposed = false, revision = 0, failures = 0;
  function stop() {
    clearTimeout(retry);
    clearTimeout(watchdog);
    const old = worker;
    worker = null;
    if (!old || old.exitCode != null || old.signalCode != null) return;
    // A normal shutdown releases the display subscription and COM interfaces.
    // Terminate only this child if a broken COM provider blocks its exit.
    const grace = setTimeout(() => {
      if (old.exitCode == null && old.signalCode == null) old.kill();
    }, 1200);
    grace.unref();
    old.once('exit', () => clearTimeout(grace));
    old.stdin?.end();
  }
  function fail(reason) {
    stop();
    if (options && !disposed && failures < retries.length) {
      retry = setTimeout(start, retries[failures++]);
      retry.unref();
    }
    onError?.(new Error('playback-sensor-' + reason));
  }
  function configure() {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => fail('timeout'), timeoutMs);
    watchdog.unref();
    worker.stdin.write(JSON.stringify({ ...options, owner: process.pid, revision: ++revision }) + '\n');
  }
  function start() {
    let child;
    try {
      const exe = path.join(process.env.SystemRoot || 'C:\\Windows',
        'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      child = launch(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Mta', '-Command', WATCH], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], shell: false
      });
    } catch { return fail('launch'); }
    worker = child;
    const failed = () => { if (worker === child) fail('unavailable'); };
    child.on('error', failed);
    child.once('exit', failed);
    child.stdin.on('error', failed);
    child.stdout.on('error', failed);
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (worker !== child) return;
      buffer += chunk;
      if (buffer.length > 65536) return fail('output');
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let data;
        try { data = JSON.parse(line); } catch { return fail('output'); }
        if (worker !== child || data?.revision !== revision) continue;
        clearTimeout(watchdog);
        onSample?.(decode(data, options));
      }
    });
    configure();
  }
  function update(input) {
    if (disposed) return;
    const next = normalize(input);
    if (!next.window && !next.audio && !next.display) {
      options = null;
      stop();
      return;
    }
    if (JSON.stringify(options) === JSON.stringify(next)) return;
    options = next;
    failures = 0;
    if (platform !== 'win32') {
      onError?.(new Error('playback-sensor-unsupported'));
      return;
    }
    clearTimeout(retry);
    if (worker) configure();
    else start();
  }
  function dispose() {
    disposed = true;
    options = null;
    stop();
  }
  return { update, dispose };
};
