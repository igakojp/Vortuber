# VorTuber

A free, open source VTuber app for Vortex avatars. Your webcam and microphone move
your avatar in real time, and you show it in OBS. Everything runs on your own PC.

**Made by Claude**, an AI by Anthropic, from the project owner's design and directions.

```
Camera + mic  ->  tracking (MediaPipe, in the browser)  ->  3D avatar (three.js)  ->  OBS Browser Source
```

> **Status: early development (Stage 1), personal use only.** Tracking, the OBS output and
> loading your outfit by Vortex user ID work: body colours, shirt, pants and face. Hats, hair and
> accessories show as placeholder shapes. See the [plan](docs/PLAN.md).

> **Not for public release yet.** The Vortex Terms of Service (sections 6.2 and 19.2) do not
> allow automated access to the platform or use of the Vortex name without Vortex's permission.
> This repository stays private until Vortex gives written permission.

## Privacy

- Camera and microphone data stay on your PC. Tracking runs inside the VorTuber window.
- The local server only listens on `127.0.0.1`, so other devices cannot connect to it.
- The only outside requests read your public outfit and its shirt, pants and face pictures from
  `playvortex.io`. They are saved in `user-data/cache` so they work offline.
  No login, cookies or tokens are used.
- Only pose numbers (angles, blink, mouth) are passed from the VorTuber window to the OBS page.
- No video, audio or pictures are saved. Settings and calibration are saved in `user-data/`.
- VorTuber never asks for, and the code never contains, passwords, login cookies or tokens.

## Setup

You need **Python 3.9 or newer** ([python.org](https://www.python.org/downloads/); on Windows,
tick "Add python.exe to PATH") and Microsoft Edge or Google Chrome.

1. Download the ZIP (green **Code** button > **Download ZIP**) and unzip it.
2. Double-click **`start.bat`** (Windows) or run `./start.sh` (macOS/Linux).
   The first start downloads the tracking libraries (about 25 MB) into `vendor/`.
   Every file is checked against a fixed SHA-256 hash. After that, VorTuber works offline.
3. The VorTuber window opens. Allow the camera and microphone.
4. Type your Vortex user ID and press **Load outfit**. Sit normally and press **Calibrate**.
5. In OBS: **Sources > + > Browser**, URL `http://127.0.0.1:8787/obs`,
   width 1920, height 1080. The background is already transparent.

Keep the black launcher window open while you stream; closing it stops VorTuber.

### Tips

- **Mirror mode** (on by default) makes the avatar move like your reflection.
- **Smoothing** removes jitter. Higher is smoother but slower to react.
- **Panic** hides or freezes the avatar on stream (choose which in the settings).
- If the avatar freezes when the VorTuber window is behind other windows, start it with
  `start.bat` so it opens in its own app window, which is not slowed down.
- Use OBS **Start Virtual Camera** to use your avatar in Discord calls.

## What works now (Stage 1)

- Face: head rotation, blinking, eyebrows, pupils, mouth (camera, mic, or both)
- Body: torso, arms, wrist rotation, optional full body (legs). The avatar is R6-style:
  like classic R6 animation, each arm and leg is one rigid part that turns at the shoulder
  or hip, aimed at your wrist or ankle
- Face parts are swapped, never stretched (eyes open/closed; mouth closed/smile/half/open)
- Idle animation (breathing, blinking) that also takes over when tracking is lost
- Calibration, smoothing, mirror mode, camera views (close-up, half body, full body)
- Transparent OBS Browser Source page, panic button, auto-saved settings
- Outfit by Vortex user ID (from `playvortex.io/api/users/<id>/outfit`), with an offline copy:
  body colours, shirt and pants wrapped on the body, item list, placeholder shapes for hats,
  hair and accessories
- Face: the built-in animated face (blinks and talks), or your Vortex face picture (still)
- Experimental `.glb` avatars (Vortex `male.glb` / `female.glb`) from the `avatars` folder;
  the one matching the outfit's body type is picked automatically (see [avatars/README.md](avatars/README.md))

Outfits, face editor, hotkeys, face learning, props, phone remote and the rest are planned;
see the [build order](docs/PLAN.md#15-build-order).

## Project layout

```
run.py              local server + launcher (Python standard library only)
start.bat/start.sh  double-click launchers
web/index.html      VorTuber window (tracking, preview, settings)
web/obs.html        OBS output (avatar only, transparent)
web/js/solver.js    MediaPipe results -> avatar pose (unit tested)
web/js/avatar.js    built-in block avatar and .glb avatar
web/js/face.js      face drawing (swappable parts)
avatars/            your models (never committed)
vendor/             downloaded libraries and models (never committed)
user-data/          your settings and calibration (never committed)
```

## Development

```bash
npm install   # only needed for the JavaScript tests
npm test      # JavaScript and Python tests
```

```bash
python3 run.py --no-browser   # start the server without opening a window
```

Rules for contributions:

- No Vortex files (models, textures, item files) in the repository.
- No cookies, tokens, passwords or other secrets in the code or in commits.
- Enable two-factor authentication on your GitHub account.

See [SECURITY.md](SECURITY.md) for reporting security problems.

## Licence

[MIT](LICENSE). Third-party libraries downloaded on first start keep their own licences:
[three.js](https://github.com/mrdoob/three.js) (MIT) and
[MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0).

VorTuber was made by Claude (Anthropic). It is a fan-made project and is not affiliated with
or endorsed by Vortex.
