param([long]$Handle)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CaptureBounds {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int left, top, right, bottom; }
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out Rect r, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int value, int size);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static string Measure(IntPtr h) {
    Rect r; uint pid; int cloaked;
    if (!IsWindowVisible(h) || IsIconic(h) ||
        GetWindowThreadProcessId(h, out pid) == 0 ||
        DwmGetWindowAttribute(h, 14, out cloaked, 4) != 0 || cloaked != 0 ||
        DwmGetWindowAttribute(h, 9, out r, 16) != 0) return "hidden";
    return pid + " " + (r.right-r.left) + " " + (r.bottom-r.top);
  }
}
'@
while ($true) {
  [Console]::WriteLine([CaptureBounds]::Measure([IntPtr]$Handle))
  Start-Sleep -Milliseconds 250
}
