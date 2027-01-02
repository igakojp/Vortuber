# Tells server.js where the VR headset, controllers and trackers are, through the SteamVR that is installed on this PC.
# It only looks along in the background: it never starts SteamVR, and never shows anything in the headset.
# Prints one line at a time, and saves nothing:
#   s none / waiting / headset / on     SteamVR isn't installed / isn't running / has no headset / works
#   n 3 3 0 1 vive_tracker_waist LHR-1 80   device 3: its kind (1 headset, 2 controller, 3 tracker), hand (1 left, 2 right),
#                                       1 while it is in use or 0 when it was put down, what SteamVR calls it, its serial
#                                       number, and its battery in percent or -1
#   f 0 1 x y z a b c d 3 1 x y z ...   where every device is: its number, 1 while it is tracked or 0 when it's out of sight,
#                                       place in mm, and rotation (a quaternion, times 10000)
# Stops by itself when the server does.
param([int]$Server)
$source = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

public static class VrReader {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryEx(string file, IntPtr zero, uint flags);
  [DllImport("kernel32.dll", CharSet = CharSet.Ansi)] static extern IntPtr GetProcAddress(IntPtr module, string name);
  [DllImport("kernel32.dll")] static extern bool FreeLibrary(IntPtr module);

  // The start of SteamVR, as in Valve's ivrclientcore.h. The first argument is the object itself.
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate IntPtr Factory([MarshalAs(UnmanagedType.LPStr)] string name, out int error);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int Init(IntPtr core, int kind, IntPtr info);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void Cleanup(IntPtr core);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate IntPtr GetInterface(IntPtr core, [MarshalAs(UnmanagedType.LPStr)] string name, out int error);

  // The parts of IVRSystem_022 that are used. Newer versions of SteamVR still have it, and its order never changes.
  const string SystemName = "FnTable:IVRSystem_022";
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Pose {
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 12)] public float[] M; // 3 rows of 4
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 6)] public float[] Speed;
    public int Result;
    [MarshalAs(UnmanagedType.I1)] public bool Valid;
    [MarshalAs(UnmanagedType.I1)] public bool Connected;
  }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void GetPoses(int origin, float ahead, IntPtr poses, uint count); // 11
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int OfDevice(uint device); // 15 activity, 18 hand, 19 kind
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate float GetNumber(uint device, int property, out int error); // 22
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate uint GetText(uint device, int property, byte[] text, uint size, out int error); // 27
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] [return: MarshalAs(UnmanagedType.I1)] delegate bool NextEvent(IntPtr data, uint size); // 29
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void Leaving(); // 43

  const int Devices = 64, Background = 3, Standing = 1, ControllerType = 7000, Serial = 1002, Battery = 1012, NoHeadset = 108, QuitEvent = 700;
  const float Ahead = 0.015f; // seconds: about as long as it takes until the avatar is drawn
  static TextWriter output;
  static string said = "";

  static T Call<T>(IntPtr table, int index) where T : class {
    return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(table, index * IntPtr.Size), typeof(T));
  }
  static void Say(string state) { if (said == state) return; said = state; output.WriteLine("s " + state); }

  // Where SteamVR is installed. It writes this down itself.
  static string Folder() {
    string set = Environment.GetEnvironmentVariable("VR_OVERRIDE");
    if (!string.IsNullOrEmpty(set)) return set;
    try {
      string text = File.ReadAllText(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "openvr\\openvrpaths.vrpath"));
      Match list = Regex.Match(text, "\"runtime\"\\s*:\\s*\\[([^\\]]*)\\]");
      foreach (Match m in Regex.Matches(list.Groups[1].Value, "\"((?:[^\"\\\\]|\\\\.)*)\"")) {
        string dir = Regex.Unescape(m.Groups[1].Value.Replace("\\/", "/"));
        if (File.Exists(Path.Combine(dir, "bin\\vrclient_x64.dll"))) return dir;
      }
    } catch (IOException) { } catch (UnauthorizedAccessException) { }
    return null;
  }

  static bool Running() {
    Process[] all = Process.GetProcessesByName("vrserver");
    foreach (Process p in all) p.Dispose();
    return all.Length > 0;
  }

  // Reads until SteamVR closes.
  static void Watch(string folder) {
    IntPtr module = LoadLibraryEx(Path.Combine(folder, "bin\\vrclient_x64.dll"), IntPtr.Zero, 8);
    if (module == IntPtr.Zero) throw new Exception("SteamVR couldn't be loaded (" + Marshal.GetLastWin32Error() + ").");
    try {
      IntPtr start = GetProcAddress(module, "VRClientCoreFactory");
      int error = 0;
      IntPtr core = start == IntPtr.Zero ? IntPtr.Zero : ((Factory)Marshal.GetDelegateForFunctionPointer(start, typeof(Factory)))("IVRClientCore_003", out error);
      if (core == IntPtr.Zero) throw new Exception("This version of SteamVR isn't supported. Update it in Steam.");
      IntPtr table = Marshal.ReadIntPtr(core);
      error = Call<Init>(table, 0)(core, Background, IntPtr.Zero);
      if (error != 0) { Say(error == NoHeadset ? "headset" : "waiting"); return; } // it is still starting, or closing
      try {
        IntPtr system = Call<GetInterface>(table, 3)(core, SystemName, out error);
        if (system == IntPtr.Zero) throw new Exception("This version of SteamVR isn't supported. Update it in Steam.");
        Read(system);
      } finally { Call<Cleanup>(table, 1)(core); }
    } finally { FreeLibrary(module); }
  }

  static void Read(IntPtr system) {
    var getPoses = Call<GetPoses>(system, 11);
    var activity = Call<OfDevice>(system, 15);
    var hand = Call<OfDevice>(system, 18);
    var kind = Call<OfDevice>(system, 19);
    var getNumber = Call<GetNumber>(system, 22);
    var getText = Call<GetText>(system, 27);
    var nextEvent = Call<NextEvent>(system, 29);
    var leaving = Call<Leaving>(system, 43);
    int size = Marshal.SizeOf(typeof(Pose));
    IntPtr poses = Marshal.AllocHGlobal(size * Devices), news = Marshal.AllocHGlobal(256);
    var names = new string[Devices];
    var places = new float[Devices][]; // where each was last
    var text = new byte[256];
    Func<uint, int, string> word = delegate(uint device, int property) {
      int error;
      uint length = getText(device, property, text, (uint)text.Length, out error);
      return error == 0 && length > 1 && length <= text.Length ? Regex.Replace(Encoding.UTF8.GetString(text, 0, (int)length - 1), "[^\\w.-]", "_") : "-";
    };
    var line = new StringBuilder();
    int lookedAt = Environment.TickCount - 1000;
    try {
      while (true) {
        while (nextEvent(news, 64)) if (Marshal.ReadInt32(news) == QuitEvent) { leaving(); return; }
        getPoses(Standing, Ahead, poses, Devices);
        bool look = Environment.TickCount - lookedAt >= 500;
        if (look) lookedAt = Environment.TickCount;
        line.Length = 0;
        line.Append('f');
        for (int i = 0; i < Devices; i++) {
          var p = (Pose)Marshal.PtrToStructure(new IntPtr(poses.ToInt64() + i * size), typeof(Pose));
          if (!p.Connected) { places[i] = null; continue; }
          if (p.Valid) places[i] = p.M;
          if (places[i] == null) continue;
          if (look || names[i] == null) {
            int what = kind((uint)i), busy = activity((uint)i), error;
            float full = getNumber((uint)i, Battery, out error);
            int battery = error == 0 && full >= 0 && full <= 1 ? (int)Math.Round(full * 100) : -1;
            string name = what + " " + hand((uint)i) + " " + (busy == 3 || busy == 4 ? 0 : 1) + " " + word((uint)i, ControllerType) + " " + word((uint)i, Serial) + " " + battery;
            if (names[i] != name) { names[i] = name; output.WriteLine("n " + i + " " + name); }
          }
          if (names[i][0] < '1' || names[i][0] > '3') continue; // base stations and the like
          line.Append(' ').Append(i).Append(p.Valid && p.Result != 101 && p.Result != 201 ? " 1" : " 0"); // those mean out of range
          Place(places[i], line);
        }
        Say("on");
        output.WriteLine(line.ToString());
        Thread.Sleep(10); // about 60 times a second
      }
    } finally { Marshal.FreeHGlobal(poses); Marshal.FreeHGlobal(news); }
  }

  static void Place(float[] m, StringBuilder line) {
    foreach (int i in new[] { 3, 7, 11 }) line.Append(' ').Append((long)Math.Round(m[i] * 1000.0));
    // The rotation as a quaternion, worked out from its biggest part so that it stays exact.
    double a = m[0], b = m[5], c = m[10], x, y, z, w, s;
    if (a + b + c > 0) { s = Math.Sqrt(a + b + c + 1) * 2; w = s / 4; x = (m[9] - m[6]) / s; y = (m[2] - m[8]) / s; z = (m[4] - m[1]) / s; }
    else if (a > b && a > c) { s = Math.Sqrt(1 + a - b - c) * 2; w = (m[9] - m[6]) / s; x = s / 4; y = (m[1] + m[4]) / s; z = (m[2] + m[8]) / s; }
    else if (b > c) { s = Math.Sqrt(1 + b - a - c) * 2; w = (m[2] - m[8]) / s; x = (m[1] + m[4]) / s; y = s / 4; z = (m[6] + m[9]) / s; }
    else { s = Math.Sqrt(1 + c - a - b) * 2; w = (m[4] - m[1]) / s; x = (m[2] + m[8]) / s; y = (m[6] + m[9]) / s; z = s / 4; }
    foreach (double v in new[] { x, y, z, w }) line.Append(' ').Append((long)Math.Round(v * 10000));
  }

  public static void Run(int server) {
    output = new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true, NewLine = "\n" };
    new Thread(delegate() {
      try { Process.GetProcessById(server).WaitForExit(); } catch { }
      Process.GetCurrentProcess().Kill();
    }) { IsBackground = true }.Start();
    bool test = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("VR_OVERRIDE"));
    while (true) {
      string folder = Folder();
      if (folder == null) Say("none");
      else if (!test && !Running()) Say("waiting");
      else { Watch(folder); if (said == "on") Say("waiting"); }
      Thread.Sleep(3000);
    }
  }
}
'@
try {
  Add-Type -TypeDefinition $source
  [VrReader]::Run($Server)
} catch {
  $why = $_.Exception
  while ($why.InnerException) { $why = $why.InnerException }
  [Console]::Error.WriteLine($why.Message)
  exit 1
}
