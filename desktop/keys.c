// The Mac version of keys.ps1: tells server.js which keys and mouse buttons are used and where the mouse is,
// whichever window is in front. It prints the same lines, with the codes Windows uses for the same keys, and saves nothing.
// Instead of "ready" it prints "permission" and stops with code 3 while macOS doesn't allow it yet.
// Reads "mouse 1" or "mouse 0" to turn the mouse part on or off. Stops by itself when the server does.
#include <ApplicationServices/ApplicationServices.h>
#include <Carbon/Carbon.h>
#include <dispatch/dispatch.h>
#include <math.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

// Mac key number -> scan code
static const int SCAN[128] = {
  [0x00] = 0x1e, [0x01] = 0x1f, [0x02] = 0x20, [0x03] = 0x21, [0x04] = 0x23, [0x05] = 0x22, [0x06] = 0x2c, [0x07] = 0x2d,
  [0x08] = 0x2e, [0x09] = 0x2f, [0x0a] = 0x56, [0x0b] = 0x30, [0x0c] = 0x10, [0x0d] = 0x11, [0x0e] = 0x12, [0x0f] = 0x13,
  [0x10] = 0x15, [0x11] = 0x14, [0x12] = 0x02, [0x13] = 0x03, [0x14] = 0x04, [0x15] = 0x05, [0x16] = 0x07, [0x17] = 0x06,
  [0x18] = 0x0d, [0x19] = 0x0a, [0x1a] = 0x08, [0x1b] = 0x0c, [0x1c] = 0x09, [0x1d] = 0x0b, [0x1e] = 0x1b, [0x1f] = 0x18,
  [0x20] = 0x16, [0x21] = 0x1a, [0x22] = 0x17, [0x23] = 0x19, [0x24] = 0x1c, [0x25] = 0x26, [0x26] = 0x24, [0x27] = 0x28,
  [0x28] = 0x25, [0x29] = 0x27, [0x2a] = 0x2b, [0x2b] = 0x33, [0x2c] = 0x35, [0x2d] = 0x31, [0x2e] = 0x32, [0x2f] = 0x34,
  [0x30] = 0x0f, [0x31] = 0x39, [0x32] = 0x29, [0x33] = 0x0e, [0x35] = 0x01,
  // Command, Shift, Caps Lock, Option and Control
  [0x36] = 0xe05c, [0x37] = 0xe05b, [0x38] = 0x2a, [0x39] = 0x3a, [0x3a] = 0x38, [0x3b] = 0x1d, [0x3c] = 0x36, [0x3d] = 0xe038, [0x3e] = 0xe01d,
  // The number pad
  [0x41] = 0x53, [0x43] = 0x37, [0x45] = 0x4e, [0x47] = 0x45, [0x4b] = 0xe035, [0x4c] = 0xe01c, [0x4e] = 0x4a, [0x51] = 0x59,
  [0x52] = 0x52, [0x53] = 0x4f, [0x54] = 0x50, [0x55] = 0x51, [0x56] = 0x4b, [0x57] = 0x4c, [0x58] = 0x4d, [0x59] = 0x47, [0x5b] = 0x48, [0x5c] = 0x49,
  [0x48] = 0xe030, [0x49] = 0xe02e, [0x4a] = 0xe020, // volume
  [0x5d] = 0x7d, [0x5e] = 0x73, [0x5f] = 0x7e, [0x66] = 0x7b, [0x68] = 0x70, // Japanese keyboards
  // F1 to F20
  [0x7a] = 0x3b, [0x78] = 0x3c, [0x63] = 0x3d, [0x76] = 0x3e, [0x60] = 0x3f, [0x61] = 0x40, [0x62] = 0x41, [0x64] = 0x42, [0x65] = 0x43, [0x6d] = 0x44,
  [0x67] = 0x57, [0x6f] = 0x58, [0x69] = 0x64, [0x6b] = 0x65, [0x71] = 0x66, [0x6a] = 0x67, [0x40] = 0x68, [0x4f] = 0x69, [0x50] = 0x6a, [0x5a] = 0x6b,
  [0x6e] = 0xe05d, [0x72] = 0xe052, [0x73] = 0xe047, [0x74] = 0xe049, [0x75] = 0xe053, [0x77] = 0xe04f, [0x79] = 0xe051,
  [0x7b] = 0xe04b, [0x7c] = 0xe04d, [0x7d] = 0xe050, [0x7e] = 0xe048,
};

static int down[128]; // Mac key number -> the scan code that was sent for it
static bool pressed[6];
static bool mouse = false;
static double moveX = 0, moveY = 0, rolled = 0, sentAt = 0;
static CGPoint last = { -1e9, -1e9 };
static CFMachPortRef keyTap = NULL, mouseTap = NULL;

static double now(void) { return CFAbsoluteTimeGetCurrent(); }

static void change(int key, bool isDown, int code) {
  if (key < 0 || key > 127 || isDown == (down[key] != 0)) return; // held keys repeat
  if (isDown) { down[key] = code; printf("d %x\n", code); }
  else { printf("u %x\n", down[key]); down[key] = 0; }
}

static void button(int b, bool isDown) {
  if (b < 1 || b > 5 || pressed[b] == isDown) return;
  pressed[b] = isDown;
  printf("b %d %d\n", b, isDown ? 1 : 0);
}

static int part(double at, double from, double size) {
  double v = (at - from) * 1000 / fmax(1, size - 1);
  return (int)fmax(0, fmin(1000, v));
}

// The monitors are looked up every time, so they can be moved, added and removed meanwhile.
static void sendPlace(void) {
  CGEventRef e = CGEventCreate(NULL);
  if (!e) return;
  CGPoint p = CGEventGetLocation(e);
  CFRelease(e);
  int dx = (int)moveX, dy = (int)moveY;
  if (p.x == last.x && p.y == last.y && !dx && !dy) return;
  last = p;
  CGDirectDisplayID list[16];
  uint32_t count = 0;
  if (CGGetActiveDisplayList(16, list, &count) != kCGErrorSuccess || !count) return;
  CGRect all = CGDisplayBounds(list[0]), one = all;
  for (uint32_t i = 0; i < count; i++) {
    CGRect r = CGDisplayBounds(list[i]);
    all = CGRectUnion(all, r);
    if (CGRectContainsPoint(r, p)) one = r;
  }
  printf("m %d %d %d %d %d %d\n", part(p.x, all.origin.x, all.size.width), part(p.y, all.origin.y, all.size.height),
    part(p.x, one.origin.x, one.size.width), part(p.y, one.origin.y, one.size.height), dx, dy);
  moveX -= dx;
  moveY -= dy;
  sentAt = now();
}

// With natural scrolling, macOS reports the wheel the other way around.
static int wheelSide(void) {
  Boolean set = false;
  Boolean natural = CFPreferencesGetAppBooleanValue(CFSTR("com.apple.swipescrolldirection"), kCFPreferencesCurrentApplication, &set);
  return !set || natural ? -1 : 1;
}

static void wheel(CGEventRef e) {
  double by;
  if (CGEventGetIntegerValueField(e, kCGScrollWheelEventIsContinuous)) { // a trackpad: many small steps
    rolled += (double)CGEventGetIntegerValueField(e, kCGScrollWheelEventPointDeltaAxis1);
    if (fabs(rolled) < 40) return;
    by = rolled;
    rolled = 0;
  } else by = (double)CGEventGetIntegerValueField(e, kCGScrollWheelEventDeltaAxis1);
  if (by == 0) return;
  printf("w %d\n", (by > 0 ? 1 : -1) * wheelSide());
}

// Each modifier has its own bit, so that left and right are told apart.
static bool modifierDown(int key, CGEventFlags flags) {
  switch (key) {
    case 0x3b: return flags & 0x1;
    case 0x38: return flags & 0x2;
    case 0x3c: return flags & 0x4;
    case 0x37: return flags & 0x8;
    case 0x36: return flags & 0x10;
    case 0x3a: return flags & 0x20;
    case 0x3d: return flags & 0x40;
    case 0x3e: return flags & 0x2000;
    default: return false;
  }
}

static CGEventRef onKey(CGEventTapProxy proxy, CGEventType type, CGEventRef e, void *info) {
  if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) { CGEventTapEnable(keyTap, true); return e; }
  int key = (int)CGEventGetIntegerValueField(e, kCGKeyboardEventKeycode);
  if (key < 0 || key > 127) return e;
  if (type == kCGEventFlagsChanged) {
    if (key == 0x39) { // Caps Lock only reports that it changed
      change(key, true, SCAN[key]);
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 120 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ change(0x39, false, 0); });
    } else if (SCAN[key]) change(key, modifierDown(key, CGEventGetFlags(e)), SCAN[key]);
    return e;
  }
  int code = SCAN[key] ? SCAN[key] : 0x39; // no place on the avatar's keyboard, but it was pressed
  // On European keyboards, macOS swaps the key under Escape and the one next to the left Shift.
  if ((key == 0x0a || key == 0x32) && KBGetLayoutType((SInt16)CGEventGetIntegerValueField(e, kCGKeyboardEventKeyboardType)) == kKeyboardISO) code = key == 0x0a ? 0x29 : 0x56;
  change(key, type == kCGEventKeyDown, code);
  return e;
}

static CGEventRef onMouse(CGEventTapProxy proxy, CGEventType type, CGEventRef e, void *info) {
  if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) { if (mouse) CGEventTapEnable(mouseTap, true); return e; }
  if (!mouse) return e;
  int other = (int)CGEventGetIntegerValueField(e, kCGMouseEventButtonNumber) + 1;
  switch (type) {
    case kCGEventLeftMouseDown: button(1, true); break;
    case kCGEventLeftMouseUp: button(1, false); break;
    case kCGEventRightMouseDown: button(2, true); break;
    case kCGEventRightMouseUp: button(2, false); break;
    case kCGEventOtherMouseDown: button(other, true); break;
    case kCGEventOtherMouseUp: button(other, false); break;
    case kCGEventScrollWheel: wheel(e); break;
    default:
      moveX += (double)CGEventGetIntegerValueField(e, kCGMouseEventDeltaX);
      moveY += (double)CGEventGetIntegerValueField(e, kCGMouseEventDeltaY);
      if (now() - sentAt >= 0.015) sendPlace();
  }
  return e;
}

static CFMachPortRef listenTo(CGEventMask mask, CGEventTapCallBack onEvent) {
  CFMachPortRef tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionListenOnly, mask, onEvent, NULL);
  if (!tap) return NULL;
  CFRunLoopSourceRef source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0);
  CFRunLoopAddSource(CFRunLoopGetMain(), source, kCFRunLoopCommonModes);
  CFRelease(source);
  return tap;
}

static void setMouse(bool on) {
  if (on == mouse) return;
  mouse = on;
  CGEventTapEnable(mouseTap, on);
  if (!on) for (int b = 1; b <= 5; b++) button(b, false);
}

static dispatch_source_t every(int ms, dispatch_block_t what) {
  dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
  dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, 0), (uint64_t)ms * NSEC_PER_MSEC, NSEC_PER_MSEC);
  dispatch_source_set_event_handler(timer, what);
  dispatch_resume(timer);
  return timer;
}

int main(int argc, char **argv) {
  setvbuf(stdout, NULL, _IOLBF, 0);
  if (argc > 1 && !strcmp(argv[1], "--check")) { printf("ok\n"); return 0; } // for the build: it runs on this Mac

  if (!CGPreflightListenEventAccess()) {
    if (!(argc > 1 && !strcmp(argv[1], "--again"))) CGRequestListenEventAccess(); // macOS asks only once
    printf("permission\n");
    return 3;
  }
  keyTap = listenTo(CGEventMaskBit(kCGEventKeyDown) | CGEventMaskBit(kCGEventKeyUp) | CGEventMaskBit(kCGEventFlagsChanged), onKey);
  mouseTap = listenTo(CGEventMaskBit(kCGEventLeftMouseDown) | CGEventMaskBit(kCGEventLeftMouseUp) | CGEventMaskBit(kCGEventRightMouseDown) | CGEventMaskBit(kCGEventRightMouseUp)
    | CGEventMaskBit(kCGEventOtherMouseDown) | CGEventMaskBit(kCGEventOtherMouseUp) | CGEventMaskBit(kCGEventMouseMoved) | CGEventMaskBit(kCGEventLeftMouseDragged)
    | CGEventMaskBit(kCGEventRightMouseDragged) | CGEventMaskBit(kCGEventOtherMouseDragged) | CGEventMaskBit(kCGEventScrollWheel), onMouse);
  if (!keyTap || !mouseTap) { printf("permission\n"); return 3; }
  CGEventTapEnable(mouseTap, false);

  // What the server asks for. The end of it means that the server stopped.
  static char line[64];
  static size_t length = 0;
  dispatch_source_t input = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, STDIN_FILENO, 0, dispatch_get_main_queue());
  dispatch_source_set_event_handler(input, ^{
    char text[256];
    ssize_t got = read(STDIN_FILENO, text, sizeof text);
    if (got <= 0) _exit(0);
    for (ssize_t i = 0; i < got; i++) {
      if (text[i] != '\n') { if (length < sizeof line - 1) line[length++] = text[i]; continue; }
      line[length] = 0;
      length = 0;
      if (!strcmp(line, "mouse 1")) setMouse(true);
      else if (!strcmp(line, "mouse 0")) setMouse(false);
    }
  });
  dispatch_resume(input);

  // The end of a movement, and keys that were let go while macOS kept them to itself, such as in a password box.
  static dispatch_source_t follow, check;
  follow = every(15, ^{ if (mouse) sendPlace(); });
  check = every(400, ^{
    for (int key = 0; key < 128; key++) if (down[key] && key != 0x39 && !CGEventSourceKeyState(kCGEventSourceStateCombinedSessionState, (CGKeyCode)key)) change(key, false, 0);
  });
  (void)follow; (void)check;
  printf("ready\n");
  CFRunLoopRun();
  return 0;
}
