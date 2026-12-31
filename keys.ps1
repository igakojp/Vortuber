# Tells server.js which keys and mouse buttons are used and where the mouse is, whichever window is in front.
# Prints one line per change, and saves nothing:
#   d 1e / u 1e          a key goes down / up, with its scan code
#   b 1 1 / b 1 0        a mouse button goes down / up (1 left, 2 right, 3 middle, 4 and 5 on the side)
#   w 1 / w -1           the wheel turns up / down
#   m X Y x y dx dy      the mouse moved: its place on all monitors together (X Y) and on the monitor it is on (x y),
#                        from 0 to 1000, and how far the mouse itself moved
# Reads "mouse 1" or "mouse 0" to turn the mouse part on or off. Stops by itself when the server does.
param([int]$Server)
$source = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

public class KeyReader : NativeWindow {
  [StructLayout(LayoutKind.Sequential)] struct Device { public ushort Page, Usage; public uint Flags; public IntPtr Window; }
  [StructLayout(LayoutKind.Sequential)] struct Spot { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Area { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Area All, Work; public uint Flags; }
  [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterRawInputDevices(Device[] list, uint count, uint size);
  [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr input, uint command, byte[] data, ref uint size, uint headerSize);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint key, uint kind);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short VkKeyScan(char c);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Spot p);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int which);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Spot p, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int message, IntPtr a, IntPtr b);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr kind);

  const int MouseSwitch = 0x8001;
  static readonly int Header = 8 + 2 * IntPtr.Size;
  static readonly int[] ButtonKeys = { 0, 1, 2, 4, 5, 6 }; // virtual keys of mouse buttons 1 to 5
  readonly Dictionary<int, int> down = new Dictionary<int, int>(); // scan code -> virtual key
  readonly bool[] pressed = new bool[6];
  readonly byte[] data = new byte[1024];
  readonly TextWriter output;
  bool mouse;
  int moveX, moveY, sentAt;
  Spot last;

  KeyReader() {
    output = new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true, NewLine = "\n" };
    CreateHandle(new CreateParams { Parent = (IntPtr)(-3) }); // a window that only receives messages
    Listen(6, true);
    // Windows doesn't report a key let go in an administrator window, so look for those now and then.
    var check = new System.Windows.Forms.Timer { Interval = 400 };
    check.Tick += delegate {
      foreach (var key in new List<KeyValuePair<int, int>>(down)) if (!IsDown(key.Value)) Change(key.Key, key.Value, false);
      for (int b = 1; b <= 5; b++) if (pressed[b] && !IsDown(ButtonKeys[b])) Button(b, false);
    };
    check.Start();
    // Sends the end of a movement, and movement that doesn't come from a mouse (a pen, a remote desktop).
    var follow = new System.Windows.Forms.Timer { Interval = 15 };
    follow.Tick += delegate { if (mouse) SendPlace(); };
    follow.Start();
    output.WriteLine("ready");
  }

  static bool IsDown(int key) { return (GetAsyncKeyState(key) & 0x8000) != 0; }

  // Usage 6 is every keyboard, 2 is every mouse. 0x100: also in the background, 1: stop.
  void Listen(ushort usage, bool on) {
    var device = new Device { Page = 1, Usage = usage, Flags = on ? 0x100u : 1u, Window = on ? Handle : IntPtr.Zero };
    if (!RegisterRawInputDevices(new[] { device }, 1, (uint)Marshal.SizeOf(typeof(Device))) && on)
      throw new Exception("Windows refused (" + Marshal.GetLastWin32Error() + ")");
  }

  void Change(int code, int key, bool isDown) {
    if (isDown == down.ContainsKey(code)) return; // held keys repeat
    if (isDown) down[code] = key; else down.Remove(code);
    output.WriteLine((isDown ? "d " : "u ") + code.ToString("x"));
  }

  void Button(int b, bool isDown) {
    if (pressed[b] == isDown) return;
    pressed[b] = isDown;
    output.WriteLine("b " + b + (isDown ? " 1" : " 0"));
  }

  static int Part(int at, int from, int size) { return Math.Max(0, Math.Min(1000, (at - from) * 1000 / Math.Max(1, size - 1))); }

  // The monitors are looked up every time, so they can be moved, added and removed meanwhile.
  void SendPlace() {
    Spot p;
    if (!GetCursorPos(out p)) p = last; // the lock screen
    if (p.X == last.X && p.Y == last.Y && moveX == 0 && moveY == 0) return;
    last = p;
    var info = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
    GetMonitorInfo(MonitorFromPoint(p, 2), ref info);
    output.WriteLine("m " + Part(p.X, GetSystemMetrics(76), GetSystemMetrics(78)) + " " + Part(p.Y, GetSystemMetrics(77), GetSystemMetrics(79))
      + " " + Part(p.X, info.All.Left, info.All.Right - info.All.Left) + " " + Part(p.Y, info.All.Top, info.All.Bottom - info.All.Top)
      + " " + moveX + " " + moveY);
    moveX = moveY = 0;
    sentAt = Environment.TickCount;
  }

  void Key() {
    int code = BitConverter.ToUInt16(data, Header), flags = BitConverter.ToUInt16(data, Header + 2);
    int key = BitConverter.ToUInt16(data, Header + 6);
    if (key == 0xFF) return; // filler, not a real key
    if (key == 0xE7) { // a program types a letter: find the key it is on
      int typed = VkKeyScan((char)code);
      code = typed == -1 ? 0x39 : (int)MapVirtualKey((uint)(typed & 0xFF), 4);
    } else if ((code & 0xFF) == 0) code = (int)MapVirtualKey((uint)key, 4); // media keys and keys sent by programs
    else {
      if ((flags & 2) != 0) code |= 0xE000;
      if ((flags & 4) != 0) code |= 0xE100;
    }
    if (code == 0) code = 0x39; // no place on any keyboard, but it was pressed
    Change(code, key, (flags & 1) == 0);
  }

  void Mouse() {
    int flags = BitConverter.ToUInt16(data, Header), buttons = BitConverter.ToUInt16(data, Header + 4);
    for (int b = 1; b <= 5; b++) {
      if ((buttons & (1 << (b * 2 - 2))) != 0) Button(b, true);
      if ((buttons & (2 << (b * 2 - 2))) != 0) Button(b, false);
    }
    if ((buttons & 0x400) != 0) output.WriteLine(BitConverter.ToInt16(data, Header + 6) > 0 ? "w 1" : "w -1");
    if ((flags & 1) == 0) { moveX += BitConverter.ToInt32(data, Header + 12); moveY += BitConverter.ToInt32(data, Header + 16); }
    if (Environment.TickCount - sentAt >= 15) SendPlace(); // mice report up to 8000 times a second
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == 0xFF) {
      uint size = (uint)data.Length;
      uint got = GetRawInputData(m.LParam, 0x10000003, data, ref size, (uint)Header);
      if (got != uint.MaxValue && got >= Header + 8) {
        if (data[0] == 1) Key(); else if (data[0] == 0 && mouse) Mouse();
      }
    } else if (m.Msg == MouseSwitch) {
      mouse = m.WParam != IntPtr.Zero;
      Listen(2, mouse);
      if (!mouse) for (int b = 1; b <= 5; b++) Button(b, false);
    }
    base.WndProc(ref m);
  }

  public static void Run(int server) {
    new Thread(delegate() {
      try { Process.GetProcessById(server).WaitForExit(); } catch { }
      Process.GetCurrentProcess().Kill();
    }) { IsBackground = true }.Start();
    try { SetThreadDpiAwarenessContext((IntPtr)(-4)); } catch { } // real pixels, also when monitors have different scaling
    var reader = new KeyReader();
    new Thread(delegate() {
      string line;
      while ((line = Console.In.ReadLine()) != null) PostMessage(reader.Handle, MouseSwitch, (IntPtr)(line == "mouse 1" ? 1 : 0), IntPtr.Zero);
    }) { IsBackground = true }.Start();
    Application.Run();
    GC.KeepAlive(reader);
  }
}
'@
try {
  Add-Type -TypeDefinition $source -ReferencedAssemblies System.Windows.Forms
  [KeyReader]::Run($Server)
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
