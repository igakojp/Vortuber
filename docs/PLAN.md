# VorTuber plan

VorTuber is made by Claude (Anthropic) from the project owner's design.

Confirmed:

- The Vortex body is R6-style: head, torso, two arms, two legs; limbs do not bend.
- Vortex has `male.glb` and `female.glb`. `male.glb` (Blockbench export) has five parts,
  `R7Body_1`..`R7Body_5`: torso, two arms, two legs, each a tapered block; **no head**. It faces
  -Z, and its UVs use the same 512×512 clothing template as Vortex shirts and pants.
- Shirts and pants work like classic clothing: flat images wrapped on the body.
- Hats and accessories are 3D models, not flat images.
- A face is one flat image on the front of the head. Eyes and mouth are not separate,
  so animated faces need parts cut out of face images (section 6).
- Outfit by user ID: `https://playvortex.io/api/users/<id>/outfit` returns `shirt_id`,
  `pant_id`, `face_id`, `body_type`, six `body_colors`, `accessory_ids` and `items`
  (id, name, type).
- Shirt, pants and face pictures: `https://playvortex.io/api/clothing/image/<itemId>` (PNG).
  Shirts and pants are 512×512 on Vortex's own template (see `web/js/clothing.js`); faces are
  400×400 with a transparent background.
- Item thumbnails: `/api/catalog/thumbnail/<itemId>`. Full catalog: `/api/catalog/init`.
  Item types: shirt, pant, face, hat, hair, face/back/waist/neck/shoulder/front accessory.
- No web address was found for accessory 3D models or for the body models.

**Decision: personal use only for now.** Vortex's Terms of Service (6.2: no automated access
"other than a mechanism we expressly authorize"; 19.2: no use of the Vortex name without written
permission) mean the repository stays private and is not released until Vortex gives written
permission.

Status legend: ✅ done · 🧪 experimental · ⏳ planned · ❓ not confirmed

## 1. What it is

A local app that tracks your body and face with a webcam and mic, moves your Vortex
avatar in real time, and shows it in OBS.

Flow: camera + mic → tracking → 3D avatar → OBS Browser Source

- For personal use first, open source (MIT)
- English only
- Camera and mic data stay on your PC ✅

## 2. Tech

- Tracking: MediaPipe (face landmarker with blendshapes, pose landmarker lite), in the browser ✅
- Avatar rendering: three.js ✅
- Launcher: `run.py` local server (Python standard library), started by double-click ✅
- OBS: Browser Source with transparent background ✅
- Pose frames go from the VorTuber window to the OBS page through the local server
  (HTTP POST in, Server-Sent Events out) ✅

## 3. Setup flow

1. Download the ZIP and unzip it ✅
2. Double-click to start ✅
3. Allow camera and mic ✅
4. Type your user ID ✅ (outfit loads; item pictures and models are placeholders)
5. Avatar appears with the default face ✅ (built-in animated face until face images are available)
6. Add the local link to OBS as a Browser Source ✅

## 4. Tracking and movement

- Face, head, torso, arms ✅
- Wrist rotation (avatar has no hands or fingers) ✅
- Upper body by default, legs idle, full body optional ✅
- R6-style body (head, torso, two arms, two legs): each limb is one rigid part that turns at
  the shoulder or hip, like classic R6 animation. No elbow or knee joints, no toggle ✅
- Smoothing slider ✅
- Mirror mode ✅
- Idle animation (breathing, blinking), also when tracking is lost ✅
- Mouth uses camera and mic ✅
- One webcam by default ✅, optional second camera ⏳ (later)
- Calibration for your face and posture ✅

## 5. Avatar and outfits ⏳ (Stage 2)

- Import by user ID: everything except the face ✅ outfit, body colours, item list;
  ✅ shirt and pants images; 🧪 accessories drawn as placeholders; ⏳ accessory models
- Body colours: the order is assumed to be head, torso, left arm, right arm, left leg,
  right leg (`BODY_COLOR_PARTS` in `web/js/outfit.js`) ❓
- Add or remove items by item ID ❓
- Accessories, hats and hair are shown (🧪 for `.glb` models: they follow the nearest part)
- Only one shirt and one face at a time; everything else stacks, reorderable layers
- Unlimited saved outfits, custom names, auto-generated thumbnails
- One-click instant switching (no animation)
- Custom hotkey per outfit, works while other windows are focused
- Export and import outfits as small files (never including face data)

## 6. Face system

- Swappable parts: eyes, mouth (nothing gets stretched) ✅ (built-in parts)
- Eyebrows and pupils slide ✅
- Missing expressions fall back to the normal version ✅ (falls back to built-in part)
- Default face loaded by item ID ✅ (shown as a still picture; cut-out parts for animation ⏳)
- Borrow parts from marketplace faces by item ID ❓
- Upload your own images ⏳ (renderer already accepts images per part)
- Cut out, drag and resize parts (proportions kept) ⏳
- No drawing tool
- Each outfit has its own face, or uses your default ⏳
- Reset part button ⏳

## 7. Learning your face (local only) ⏳ (Stage 3)

- Guided session: normal, blink, smile, open mouth, eyebrows
- Your own emotions (smug, surprised, wink, ...)
- Teach from different angles: front, left, right, up, down
- Add more examples any time
- Per emotion: sensitivity, hold time, priority, hotkey, face parts, props
- Live match meter
- Saves measurements, not video

## 8. Props ⏳ (Stage 3)

- Import your own 3D models (GLB)
- Attach to a body part or place in the scene
- Move, rotate, resize in a 3D editor
- Apply to all outfits or just one

## 9. Effects and animations (made by users) ⏳ (Stage 5)

- Effects: shape or image, color, amount, size, speed, direction, duration
- Animations: pose on a timeline, or record your own movement
- Combine motion, effects and sound (for example, a magic spell)
- Trigger by hotkey, gesture or phone
- Export and import

## 10. Camera and look

- Presets: close-up, half body, full body ✅; your own angles ⏳
- Camera hotkeys ⏳
- Lighting and outlines (off by default) ⏳
- Look at mouse (on/off) ⏳

## 11. Controls

- Settings panel ✅
- Panic: hide or freeze the avatar, your choice ✅ (button); global hotkey ⏳
- Configurable hotkeys ⏳
- Gesture triggers (raise arms, tilt head, ...) ⏳
- Phone remote over Wi-Fi (iPhone and Android): off by default, pair by QR code,
  remove paired phones ⏳
- Undo: Ctrl+Z. Redo: Ctrl+Y or Ctrl+Shift+Z ⏳

## 12. Extras (all off by default) ⏳ (Stage 4)

- Pet companion (your own model)
- Typing mimic (does not record which keys)
- Gamepad mimic
- Hold-up sign with your own text
- Stream entrance and exit (your own effects)
- Random idle actions
- Photo mode (transparent picture)

## 13. App features

- Auto-save ✅
- Tracking preview ✅
- Performance settings: tracking frame rate ✅, quality ⏳
- Offline cache for downloaded libraries ✅ (with SHA-256 check); for downloaded items ⏳
- Virtual camera through OBS (for Discord calls) ✅ (use OBS "Start Virtual Camera")
- Backup to one ZIP: asks about face data every time, "No" preselected ⏳
- Update check, can be turned off ⏳
- One-click update: official GitHub releases only, file integrity check, user data kept
  separate, rollback if it fails, confirms before restarting ⏳

## 14. Open source rules

- No Vortex files in the repo (`avatars/` is ignored) ✅
- No cookies, tokens or passwords in the code ✅
- License: MIT ✅
- Turn on two-factor authentication on GitHub

## 15. Build order

- **Stage 1:** avatar loading, tracking, OBS output — ✅ (except fetching by user ID ❓)
- **Stage 2:** outfits, face setup, hotkeys
- **Stage 3:** face learning, props, camera presets, phone remote
- **Stage 4:** backup, updater, extras
- **Stage 5:** effect and animation editor
- **Later:** second camera

## 16. Not decided

- Hair and accessory physics
- Away mode (sleeping pose)

## 17. Not confirmed yet

- Web addresses for accessory models and the body models (if there are any)
- The order of `body_colors`

## 18. Still needed to continue

1. `male.glb` and `female.glb` (kept locally in `avatars/`, never committed)
2. Accessory models (hats, hair, ...) if they can be downloaded
3. Written permission from Vortex before any public release
4. Default face item ID
5. Face item IDs with closed eyes, open mouth, smile

Target: Windows (any recent version), any GPU (developed on AMD Radeon), iPhone and Android
for the phone remote.
