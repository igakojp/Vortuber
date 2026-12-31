# VorTuber

Move a Vortex avatar with your webcam and show it in OBS with no background.

## Start

You need [Node.js](https://nodejs.org) 18 or newer.

1. Double-click `Start VorTuber.bat`. The control page opens at http://localhost:7420/ (use Chrome or Edge).
2. In **Setup**, search for your Vortex name and pick your webcam and mic.
3. Click **Camera** and **Mic** under the avatar to turn them on.
4. Click **Calibrate** under the camera picture and look straight ahead until it's done.

The tracking files download the first time you turn the camera on (about 50 MB) and are kept in `cache`.

## Keyboard

Click **Keyboard** under the avatar and the avatar presses the keys you press on your real keyboard, in any window (Windows only).
A hand the camera can see moves as usual, and a hand it can't see types. The **Keyboard** tab has ready-made styles, and settings for the size, the language on the keys, the lighting and the colors.

Viewers could read what you type. Turn the keyboard off or tick **Hide which keys I press** before you type a password.
Keys pressed in a program that runs as administrator don't show.

## OBS

Add a **Browser** source, paste `http://localhost:7420/overlay.html` and set it to your canvas size, such as 1920x1080.
Keep the control page in its own window while you stream, and don't minimize it or switch it to another tab. Browsers
pause pages you can't see, and that stops the tracking.

You can add these to the end of the link:

- `?user=123` always shows that player
- `?framing=upper` or `?framing=full`
- `?zoom=1.3`

Use `&` between them if you want more than one: `overlay.html?user=123&zoom=1.3`

## If something is off

- **Camera is busy:** most webcams only work in one app at a time. Remove the webcam from OBS or pick another one.
- **Face changes when you're quiet:** raise the mic trigger in **Voice**.
- **Avatar leans when you sit normally:** click **Calibrate** again, or lower **Lean, turn and bounce** in **Movement**.
- **Low fps:** the camera box says what is slow. For a slow PC, leave **Tracking quality** on **Automatic** or pick **Fast**. For a slow webcam, add light.
- **No camera handy:** open http://localhost:7420/?demo=1 to make the avatar move by itself.

## Privacy

Your camera and mic are only used on your PC. OBS gets the movement, never the picture or the sound.
The camera box only shows lines, unless you hold **Hold to show me**.
Key presses are only read while **Keyboard** is on. They only go to VorTuber's own pages on this PC and are never saved.

## Credits

3D by three.js (MIT). Tracking by MediaPipe (Apache 2.0). Avatars, clothes and faces come from Vortex.
