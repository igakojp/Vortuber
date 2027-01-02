// The Linux version of keys.ps1: tells server.js which keys and mouse buttons are used and where the mouse is,
// whichever window is in front. It prints the same lines, with the codes Windows uses for the same keys, and saves nothing.
// On X11 it asks the X server. Wayland keeps the keys of other windows to itself, so there it reads the devices in
// /dev/input, which only people in the group "input" may do. Otherwise it prints "permission" and stops with code 3.
// Reads "mouse 1" or "mouse 0" to turn the mouse part on or off. Stops by itself when the server does.
#include <X11/Xlib.h>
#include <X11/extensions/XInput2.h>
#include <X11/extensions/Xrandr.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/input.h>
#include <math.h>
#include <poll.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <time.h>
#include <unistd.h>

// Linux key number -> scan code. The numbers up to 88 are the scan codes themselves, apart from a few.
static const int SCAN[256] = {
  [KEY_ZENKAKUHANKAKU] = 0x29, [KEY_RO] = 0x73, [KEY_HENKAN] = 0x79, [KEY_KATAKANAHIRAGANA] = 0x70, [KEY_MUHENKAN] = 0x7b, [KEY_YEN] = 0x7d,
  [KEY_KPENTER] = 0xe01c, [KEY_RIGHTCTRL] = 0xe01d, [KEY_KPSLASH] = 0xe035, [KEY_SYSRQ] = 0xe037, [KEY_RIGHTALT] = 0xe038,
  [KEY_HOME] = 0xe047, [KEY_UP] = 0xe048, [KEY_PAGEUP] = 0xe049, [KEY_LEFT] = 0xe04b, [KEY_RIGHT] = 0xe04d, [KEY_END] = 0xe04f,
  [KEY_DOWN] = 0xe050, [KEY_PAGEDOWN] = 0xe051, [KEY_INSERT] = 0xe052, [KEY_DELETE] = 0xe053, [KEY_PAUSE] = 0xe11d,
  [KEY_MUTE] = 0xe020, [KEY_VOLUMEDOWN] = 0xe02e, [KEY_VOLUMEUP] = 0xe030, [KEY_KPEQUAL] = 0x59, [KEY_KPCOMMA] = 0x7e,
  [KEY_LEFTMETA] = 0xe05b, [KEY_RIGHTMETA] = 0xe05c, [KEY_COMPOSE] = 0xe05d,
  [KEY_NEXTSONG] = 0xe019, [KEY_PLAYPAUSE] = 0xe022, [KEY_PREVIOUSSONG] = 0xe010, [KEY_STOPCD] = 0xe024,
  [KEY_F13] = 0x64, [KEY_F14] = 0x65, [KEY_F15] = 0x66, [KEY_F16] = 0x67, [KEY_F17] = 0x68, [KEY_F18] = 0x69,
  [KEY_F19] = 0x6a, [KEY_F20] = 0x6b, [KEY_F21] = 0x6c, [KEY_F22] = 0x6d, [KEY_F23] = 0x6e, [KEY_F24] = 0x76,
};
static int scanOf(int key) {
  if (SCAN[key]) return SCAN[key];
  return key >= 1 && key <= KEY_F12 && key != 84 ? key : 0x39; // no place on the avatar's keyboard, but it was pressed
}

static int down[256]; // Linux key number -> the scan code that was sent for it
static bool pressed[6];
static bool mouse = false;
static double moveX = 0, moveY = 0, sentAt = 0;

static double now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (double)t.tv_sec + (double)t.tv_nsec / 1e9;
}

static void change(int key, bool isDown) {
  if (key < 1 || key > 255 || isDown == (down[key] != 0)) return; // held keys repeat
  if (isDown) { down[key] = scanOf(key); printf("d %x\n", down[key]); }
  else { printf("u %x\n", down[key]); down[key] = 0; }
}

static void button(int b, bool isDown) {
  if (b < 1 || b > 5 || pressed[b] == isDown) return;
  pressed[b] = isDown;
  printf("b %d %d\n", b, isDown ? 1 : 0);
}

static int part(double at, double from, double size) { return (int)fmax(0, fmin(1000, (at - from) * 1000 / fmax(1, size - 1))); }

static void place(int allX, int allY, int oneX, int oneY) {
  int dx = (int)moveX, dy = (int)moveY;
  printf("m %d %d %d %d %d %d\n", allX, allY, oneX, oneY, dx, dy);
  moveX -= dx;
  moveY -= dy;
  sentAt = now();
}

// What the server asks for. The end of it means that the server stopped.
static void readServer(void (*onMouse)(bool)) {
  static char line[64];
  static size_t length = 0;
  char text[256];
  ssize_t got = read(STDIN_FILENO, text, sizeof text);
  if (got < 0 && errno == EINTR) return;
  if (got <= 0) _exit(0);
  for (ssize_t i = 0; i < got; i++) {
    if (text[i] != '\n') { if (length < sizeof line - 1) line[length++] = text[i]; continue; }
    line[length] = 0;
    length = 0;
    bool on = !strcmp(line, "mouse 1");
    if ((!on && strcmp(line, "mouse 0")) || on == mouse) continue;
    mouse = on;
    moveX = moveY = 0;
    if (!on) for (int b = 1; b <= 5; b++) button(b, false);
    if (onMouse) onMouse(on);
  }
}

// ---------- X11 ----------
static Display *screen;
static Window root;

static void listenX(bool withMouse) {
  unsigned char bits[XIMaskLen(XI_LASTEVENT)] = { 0 };
  XISetMask(bits, XI_RawKeyPress);
  XISetMask(bits, XI_RawKeyRelease);
  if (withMouse) { XISetMask(bits, XI_RawButtonPress); XISetMask(bits, XI_RawButtonRelease); XISetMask(bits, XI_RawMotion); }
  XIEventMask mask = { .deviceid = XIAllMasterDevices, .mask_len = sizeof bits, .mask = bits };
  XISelectEvents(screen, root, &mask, 1);
  XFlush(screen);
}

// Tablets and touch screens tell where they are, and not how far they moved.
static bool isRelative(int device) {
  static signed char known[256];
  if (device < 0 || device > 255) return false;
  if (!known[device]) {
    int count = 0;
    known[device] = 1;
    XIDeviceInfo *info = XIQueryDevice(screen, device, &count);
    for (int i = 0; info && i < count; i++) for (int c = 0; c < info[i].num_classes; c++) {
      if (info[i].classes[c]->type != XIValuatorClass) continue;
      XIValuatorClassInfo *v = (XIValuatorClassInfo *)info[i].classes[c];
      if (v->number < 2 && v->mode == XIModeAbsolute) known[device] = -1;
    }
    if (info) XIFreeDeviceInfo(info);
  }
  return known[device] > 0;
}

// The monitors are looked up again every second, so they can be moved, added and removed meanwhile.
static void sendPlaceX(void) {
  static int lastX = -99999, lastY = -99999, count = 0;
  static double lookedAt = -10;
  static XRRMonitorInfo *list = NULL;
  Window a, b;
  int x, y, c, d;
  unsigned int held;
  if (!XQueryPointer(screen, root, &a, &b, &x, &y, &c, &d, &held)) return;
  if (x == lastX && y == lastY && !(int)moveX && !(int)moveY) return;
  lastX = x;
  lastY = y;
  if (now() - lookedAt > 1) {
    if (list) XRRFreeMonitors(list);
    list = XRRGetMonitors(screen, root, True, &count);
    lookedAt = now();
  }
  int left = 0, top = 0, right = DisplayWidth(screen, DefaultScreen(screen)), bottom = DisplayHeight(screen, DefaultScreen(screen));
  int l = left, t = top, w = right, h = bottom;
  for (int i = 0; list && i < count; i++) {
    XRRMonitorInfo *m = &list[i];
    if (!i) { left = m->x; top = m->y; right = m->x + m->width; bottom = m->y + m->height; }
    if (m->x < left) left = m->x;
    if (m->y < top) top = m->y;
    if (m->x + m->width > right) right = m->x + m->width;
    if (m->y + m->height > bottom) bottom = m->y + m->height;
    if (x >= m->x && x < m->x + m->width && y >= m->y && y < m->y + m->height) { l = m->x; t = m->y; w = m->width; h = m->height; }
  }
  place(part(x, left, right - left), part(y, top, bottom - top), part(x, l, w), part(y, t, h));
}

static void onEventX(int type, XIRawEvent *e) {
  static const int BUTTON[10] = { [1] = 1, [2] = 3, [3] = 2, [8] = 4, [9] = 5 };
  switch (type) {
    case XI_RawKeyPress: change(e->detail - 8, true); break;
    case XI_RawKeyRelease: change(e->detail - 8, false); break;
    case XI_RawButtonPress:
      if (e->detail == 4) printf("w 1\n");
      else if (e->detail == 5) printf("w -1\n");
      else if (e->detail < 10) button(BUTTON[e->detail], true);
      break;
    case XI_RawButtonRelease: if (e->detail < 10) button(BUTTON[e->detail], false); break;
    case XI_RawMotion: {
      if (isRelative(e->sourceid)) {
        double *v = e->raw_values;
        if (XIMaskIsSet(e->valuators.mask, 0)) moveX += *v++;
        if (XIMaskIsSet(e->valuators.mask, 1)) moveY += *v;
      }
      if (now() - sentAt >= 0.015) sendPlaceX();
    }
  }
}

static int onError(Display *d, XErrorEvent *e) { (void)d; (void)e; return 0; } // such as a mouse that was just unplugged
static int onClosed(Display *d) { (void)d; _exit(1); }

static bool runX(void) {
  screen = XOpenDisplay(NULL);
  if (!screen) return false;
  int opcode, event, error, major = 2, minor = 2;
  if (!XQueryExtension(screen, "XInputExtension", &opcode, &event, &error) || XIQueryVersion(screen, &major, &minor) != Success) { XCloseDisplay(screen); return false; }
  XSetErrorHandler(onError);
  XSetIOErrorHandler(onClosed);
  root = DefaultRootWindow(screen);
  listenX(false);
  printf("ready\n");
  struct pollfd on[2] = { { .fd = STDIN_FILENO, .events = POLLIN }, { .fd = ConnectionNumber(screen), .events = POLLIN } };
  for (double checkedAt = now();;) {
    while (XPending(screen)) {
      XEvent e;
      XNextEvent(screen, &e);
      if (e.type == GenericEvent && e.xcookie.extension == opcode && XGetEventData(screen, &e.xcookie)) {
        onEventX(e.xcookie.evtype, e.xcookie.data);
        XFreeEventData(screen, &e.xcookie);
      }
    }
    if (mouse) sendPlaceX(); // the end of a movement
    if (now() - checkedAt > 0.4) { // keys that were let go without a word, such as while the screen was locked
      char held[32];
      checkedAt = now();
      XQueryKeymap(screen, held);
      for (int key = 1; key < 248; key++) if (down[key] && !(held[(key + 8) / 8] & (1 << ((key + 8) % 8)))) change(key, false);
    }
    if (XPending(screen)) continue;
    if (poll(on, 2, mouse ? 15 : 400) > 0 && on[0].revents) readServer(listenX);
  }
}

// ---------- The devices themselves ----------
#define MOST 32
static struct { int fd, number; bool pad, touching; int lastX, lastY, wide; } device[MOST];
static int devices = 0;

static bool has(const unsigned long *bits, int n) { return bits[n / (8 * sizeof(long))] >> (n % (8 * sizeof(long))) & 1; }

// Opens keyboards and mice that weren't there before. Gives false when there are devices, but none may be read.
static bool lookForDevices(void) {
  DIR *folder = opendir("/dev/input");
  bool refused = false;
  for (struct dirent *f; folder && (f = readdir(folder));) {
    int number;
    if (sscanf(f->d_name, "event%d", &number) != 1 || devices >= MOST) continue;
    bool known = false;
    for (int i = 0; i < devices; i++) if (device[i].number == number) known = true;
    if (known) continue;
    char path[64];
    snprintf(path, sizeof path, "/dev/input/event%d", number);
    int fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) { if (errno == EACCES || errno == EPERM) refused = true; continue; }
    unsigned long keys[KEY_MAX / (8 * sizeof(long)) + 1] = { 0 }, moves[REL_MAX / (8 * sizeof(long)) + 1] = { 0 }, places[ABS_MAX / (8 * sizeof(long)) + 1] = { 0 };
    ioctl(fd, EVIOCGBIT(EV_KEY, sizeof keys), keys);
    ioctl(fd, EVIOCGBIT(EV_REL, sizeof moves), moves);
    ioctl(fd, EVIOCGBIT(EV_ABS, sizeof places), places);
    bool pad = has(keys, BTN_TOOL_FINGER) && has(places, ABS_X);
    if (!has(keys, KEY_A) && !(has(keys, BTN_LEFT) && has(moves, REL_X)) && !pad) { close(fd); continue; }
    struct input_absinfo range = { 0 };
    if (pad) ioctl(fd, EVIOCGABS(ABS_X), &range);
    device[devices].fd = fd;
    device[devices].number = number;
    device[devices].pad = pad;
    device[devices].touching = false;
    device[devices].lastX = device[devices].lastY = -1;
    device[devices].wide = range.maximum > range.minimum ? range.maximum - range.minimum : 1000;
    devices++;
  }
  if (folder) closedir(folder);
  return devices || !refused;
}

static void onEvent(int i, const struct input_event *e) {
  if (e->type == EV_KEY && e->code < 256) { if (e->value < 2) change(e->code, e->value); return; }
  if (e->type == EV_KEY && e->code == BTN_TOUCH) { device[i].touching = e->value; device[i].lastX = device[i].lastY = -1; return; }
  if (!mouse) return;
  if (e->type == EV_KEY) {
    switch (e->code) {
      case BTN_LEFT: button(1, e->value); break;
      case BTN_RIGHT: button(2, e->value); break;
      case BTN_MIDDLE: button(3, e->value); break;
      case BTN_SIDE: case BTN_BACK: button(4, e->value); break;
      case BTN_EXTRA: case BTN_FORWARD: button(5, e->value); break;
    }
  } else if (e->type == EV_REL) {
    if (e->code == REL_X) moveX += e->value;
    else if (e->code == REL_Y) moveY += e->value;
    else if (e->code == REL_WHEEL && e->value) printf("w %d\n", e->value > 0 ? 1 : -1);
  } else if (e->type == EV_ABS && device[i].pad && device[i].touching && (e->code == ABS_X || e->code == ABS_Y)) { // a touchpad
    int *last = e->code == ABS_X ? &device[i].lastX : &device[i].lastY;
    double by = *last < 0 ? 0 : (double)(e->value - *last) * 900 / device[i].wide;
    if (e->code == ABS_X) moveX += by; else moveY += by;
    *last = e->value;
  }
}

static int runDevices(void) {
  if (!lookForDevices()) { printf("permission\n"); return 3; }
  printf("ready\n");
  double x = 0.5, y = 0.5; // Wayland tells nobody where the mouse is, so it's followed from how it moves
  double lookedAt = now();
  for (;;) {
    struct pollfd on[MOST + 1] = { { .fd = STDIN_FILENO, .events = POLLIN } };
    for (int i = 0; i < devices; i++) on[i + 1] = (struct pollfd){ .fd = device[i].fd, .events = POLLIN };
    int count = devices;
    bool moving = mouse && ((int)moveX || (int)moveY);
    poll(on, (nfds_t)count + 1, moving ? 15 : 1000);
    if (on[0].revents) readServer(NULL);
    for (int i = count - 1; i >= 0; i--) {
      if (!on[i + 1].revents) continue;
      struct input_event list[64];
      ssize_t got = read(device[i].fd, list, sizeof list);
      if (got < 0 && errno != EAGAIN && errno != EINTR) { // unplugged
        close(device[i].fd);
        device[i] = device[--devices];
        for (int key = 1; key < 256; key++) change(key, false);
        for (int b = 1; b <= 5; b++) button(b, false);
      }
      for (ssize_t n = 0; n < got / (ssize_t)sizeof *list; n++) onEvent(i, &list[n]);
    }
    if (mouse && ((int)moveX || (int)moveY) && now() - sentAt >= 0.015) {
      x = fmax(0, fmin(1, x + moveX / 1920));
      y = fmax(0, fmin(1, y + moveY / 1080));
      place((int)(x * 1000), (int)(y * 1000), (int)(x * 1000), (int)(y * 1000));
    }
    if (now() - lookedAt > 3) { lookedAt = now(); lookForDevices(); }
  }
}

int main(int argc, char **argv) {
  setvbuf(stdout, NULL, _IOLBF, 0);
  if (argc > 1 && !strcmp(argv[1], "--check")) { printf("ok\n"); return 0; } // for the build: it runs here
  const char *kind = getenv("XDG_SESSION_TYPE");
  bool wayland = (kind && !strcmp(kind, "wayland")) || (getenv("WAYLAND_DISPLAY") && *getenv("WAYLAND_DISPLAY"));
  if (!wayland && getenv("DISPLAY")) runX(); // only comes back when that doesn't work
  return runDevices();
}
