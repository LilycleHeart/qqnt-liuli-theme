# Run only for a single, signed Wallpaper Engine pop-out. Stdin is its lease.
$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\Modules"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Runtime.InteropServices;
public static class LiuliPopout {
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int id);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder b, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out int pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out Rect rect);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w, int n);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr w, int n, int value);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr w, int n);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w, IntPtr after, int x, int y, int width, int height, int flags);

  const int ExStyle = -20, AppWindow = 0x40000, ToolNoActivate = 0x08000080;
  const string Class = "WPEOverlappedWallpaper";
  static readonly ManualResetEvent stop = new ManualResetEvent(false);
  static readonly Stopwatch clock = Stopwatch.StartNew();
  static long last;
  static int Right() { return GetSystemMetrics(76) + GetSystemMetrics(78); }
  public static int Begin() {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var input = new Thread(() => {
      try {
        while (Console.ReadLine() == "keep") Interlocked.Exchange(ref last, clock.ElapsedMilliseconds);
      } catch (System.IO.IOException) {
        // Windows named pipes can throw when the renderer host terminates.
      } catch (ObjectDisposedException) {
      } finally { stop.Set(); }
    });
    input.IsBackground = true;
    input.Start();
    return Right() + 320;
  }
  public static bool Done() { return stop.WaitOne(0) || clock.ElapsedMilliseconds - Interlocked.Read(ref last) > 20000; }
  static bool Own(IntPtr w, string title, int pid) {
    if (w == IntPtr.Zero || w != FindWindow(Class, title)) return false;
    int owner;
    GetWindowThreadProcessId(w, out owner);
    var text = new StringBuilder(96);
    GetWindowText(w, text, text.Capacity);
    return pid == owner && text.ToString() == title;
  }
  public static bool Safe(IntPtr w, string title, int pid) {
    Rect rect;
    return Own(w, title, pid) && GetWindowRect(w, out rect) && rect.left >= Right() &&
      IsWindowVisible(w) && !IsIconic(w) && (GetWindowLong(w, ExStyle) & (AppWindow | ToolNoActivate)) == ToolNoActivate;
  }
  public static IntPtr WaitForWindow(string title, int pid, int x, int width, int height) {
    var start = clock.ElapsedMilliseconds;
    while (clock.ElapsedMilliseconds - start < 5500) {
      var w = FindWindow(Class, title);
      if (Own(w, title, pid)) {
        Rect r;
        if (!GetWindowRect(w, out r) || r.left < Right()) break;
        // Shell requires hide -> change style -> show without activation for
        // an already-visible unowned window to leave the taskbar and Alt+Tab.
        if (IsWindowVisible(w)) ShowWindow(w, 0);
        if (!Own(w, title, pid)) break;
        SetWindowLong(w, ExStyle, (GetWindowLong(w, ExStyle) & ~AppWindow) | ToolNoActivate);
        if (!SetWindowPos(w, IntPtr.Zero, x, 64, width, height, 0x34)) break;
        ShowWindow(w, 8);
        return Safe(w, title, pid) ? w : IntPtr.Zero;
      }
      Thread.Sleep(2);
    }
    return IntPtr.Zero;
  }
  public static bool Wait() { return !stop.WaitOne(500) && !Done(); }
  public static bool Gone(string title, int pid) { return !Own(FindWindow(Class, title), title, pid); }
}
'@
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$owner = $null
foreach ($player in (Get-Process -Name wallpaper64,wallpaper32 -ErrorAction SilentlyContinue)) {
  if ($player.SessionId -ne $session) { continue }
  $exe = $player.Path
  if ($exe -notmatch '^[a-z]:\\.+\\wallpaper_engine\\wallpaper(32|64)\.exe$' -or
      [IO.Path]::GetDirectoryName($exe) -ne $env:LIULI_WE_ROOT) { continue }
  $sig = Get-AuthenticodeSignature -LiteralPath $exe
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN=(Skutta Software GmbH|Kristjan Skutta)(,|$)') { continue }
  $version = $player.MainModule.FileVersionInfo
  if ($version.FileMajorPart -lt 2 -or ($version.FileMajorPart -eq 2 -and $version.FileMinorPart -lt 8)) { continue }
  $owner = $player
  break
}
if (!$owner) { exit 2 }
$title = $env:LIULI_WE_TITLE
$file = $env:LIULI_WE_PROJECT
if ($title -cnotmatch '^LiuliWE-[a-f0-9-]{36}$' -or $file -notmatch '^[a-z]:\\[^"\r\n]+\\project\.json$') { exit 3 }
function Send-Control([string]$line) {
  $owner.Refresh()
  if ($owner.HasExited -or $owner.Path -ne $exe) { throw 'Player exited' }
  $start = [Diagnostics.ProcessStartInfo]::new($exe)
  $start.WorkingDirectory = $env:LIULI_WE_ROOT
  $start.Arguments = '-control ' + $line
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  return [Diagnostics.Process]::Start($start)
}
$x = [LiuliPopout]::Begin()
$width = [int]$env:LIULI_WE_WIDTH
$height = [int]$env:LIULI_WE_HEIGHT
if ([LiuliPopout]::Done() -or $x -lt 320 -or $x + $width -gt 32767 -or
    !(Test-Path -LiteralPath $file -PathType Leaf)) { exit 4 }
# Reject a Workshop replacement between selection and player startup. Share
# read access only while handing the validated manifest to Wallpaper Engine.
$manifest = [IO.File]::Open($file, 'Open', 'Read', 'Read')
try {
  if ($manifest.Length -gt 1048576) { exit 4 }
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $digest = [BitConverter]::ToString($sha.ComputeHash($manifest)).Replace('-', '') }
  finally { $sha.Dispose() }
  if ($digest -ne $env:LIULI_WE_HASH -or [LiuliPopout]::Done()) { exit 4 }
} catch { $manifest.Dispose(); throw }
try {
  $open = Send-Control ('openWallpaper -file "' + $file + '" -playInWindow "' + $title + '" -width ' + $width + ' -height ' + $height + ' -x ' + $x + ' -y 64 -borderless')
  $handle = [LiuliPopout]::WaitForWindow($title,$owner.Id,$x,$width,$height)
  $manifest.Dispose()
  if ($handle -eq [IntPtr]::Zero -or [LiuliPopout]::Done() -or $owner.HasExited) { return }
  [Console]::WriteLine('ready ' + $handle.ToInt64())
  [Console]::Out.Flush()
  while ([LiuliPopout]::Wait() -and !$owner.HasExited -and [LiuliPopout]::Safe($handle,$title,$owner.Id)) {}
} finally {
  $manifest.Dispose()
  if ($open) { [void]$open.WaitForExit(2000); $open.Dispose() }
  for ($n = 0; $n -lt 2 -and !$owner.HasExited; $n++) {
    $close = Send-Control ('closeWallpaper -location "' + $title + '"')
    [void]$close.WaitForExit(2000)
    $close.Dispose()
    for ($i=0; $i -lt 30 -and ![LiuliPopout]::Gone($title,$owner.Id); $i++) { Start-Sleep -Milliseconds 50 }
    if ([LiuliPopout]::Gone($title,$owner.Id)) { [Console]::WriteLine('closed'); break }
  }
}
