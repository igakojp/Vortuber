# Tells server.js which keys go down and up, whichever window is in front.
# Prints one line per change: "d 1e" (down) or "u 1e" (up), with the key's scan code. Nothing is saved.
# Stops by itself when the server does.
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
  [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterRawInputDevices(Device[] list, uint count, uint size);
  [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr input, uint command, byte[] data, ref uint size, uint headerSize);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);

  static readonly int Header = 8 + 2 * IntPtr.Size;
  readonly Dictionary<int, int> down = new Dictionary<int, int>(); // scan code -> virtual key
  readonly TextWriter output;

  KeyReader() {
    output = new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true, NewLine = "\n" };
    CreateHandle(new CreateParams { Parent = (IntPtr)(-3) }); // a window that only receives messages
    var keyboard = new Device { Page = 1, Usage = 6, Flags = 0x100, Window = Handle }; // 0x100: also in the background
    if (!RegisterRawInputDevices(new[] { keyboard }, 1, (uint)Marshal.SizeOf(typeof(Device))))
      throw new Exception("Windows refused (" + Marshal.GetLastWin32Error() + ")");
    // Windows doesn't report a key let go in an administrator window, so look for those now and then.
    var check = new System.Windows.Forms.Timer { Interval = 400 };
    check.Tick += delegate {
      foreach (var key in new List<KeyValuePair<int, int>>(down))
        if ((GetAsyncKeyState(key.Value) & 0x8000) == 0) Change(key.Key, key.Value, false);
    };
    check.Start();
    output.WriteLine("ready");
  }

  void Change(int code, int key, bool isDown) {
    if (isDown == down.ContainsKey(code)) return; // held keys repeat
    if (isDown) down[code] = key; else down.Remove(code);
    output.WriteLine((isDown ? "d " : "u ") + code.ToString("x"));
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == 0xFF) {
      uint size = 0;
      GetRawInputData(m.LParam, 0x10000003, null, ref size, (uint)Header);
      var data = new byte[size];
      if (size >= Header + 8 && GetRawInputData(m.LParam, 0x10000003, data, ref size, (uint)Header) == size && data[0] == 1) {
        int code = BitConverter.ToUInt16(data, Header), flags = BitConverter.ToUInt16(data, Header + 2);
        int key = BitConverter.ToUInt16(data, Header + 6);
        if ((flags & 2) != 0) code |= 0xE000;
        if ((flags & 4) != 0) code |= 0xE100;
        if (key != 0xFF && (code & 0xFF) != 0) Change(code, key, (flags & 1) == 0); // 0xFF: filler, not a real key
      }
    }
    base.WndProc(ref m);
  }

  public static void Run(int server) {
    new Thread(delegate() {
      try { Process.GetProcessById(server).WaitForExit(); } catch { }
      Process.GetCurrentProcess().Kill();
    }) { IsBackground = true }.Start();
    var reader = new KeyReader();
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
