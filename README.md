# VorTuber

Move a Vortex avatar with your webcam and show it in OBS with no background.

## Start

1. Run `VorTuber-Setup.exe` once. It installs VorTuber, puts it on your desktop and opens it.
2. In **Setup**, search for your Vortex name and pick your webcam and mic.
3. Click **Camera** and **Mic** under the avatar to turn them on.
4. Click **Calibrate** under the camera picture and look straight ahead until it's done.

The tracking files download the first time you turn the camera on (about 50 MB) and are kept on your PC.

Closing the window leaves VorTuber running in the background, with its icon next to the clock. Click the icon to open it again, or right-click it to quit.

Every time VorTuber opens, it gets the newest version from this GitHub repo. Without internet it opens the version you have.

## Expressions

In **Faces**, click **Add an expression** and pick a Vortex face. Click **Set a shortcut** and press the keys you want.
The shortcut works in any window (Windows only) while VorTuber is running. Press it once to change your face and again to go back.
You can also pick a face for while you talk. Without one, the expression keeps its normal face when you talk.

Other programs still get the keys too, so pick ones they don't use.

## Keyboard

Click **Keyboard** under the avatar and the avatar presses the keys you press on your real keyboard, in any window (Windows only).
A hand the camera can see moves as usual, and a hand it can't see types. The **Keyboard** tab has ready-made styles, and settings for the size, the language on the keys, the lighting and the colors.

Viewers could read what you type. Turn the keyboard off or tick **Hide which keys I press** before you type a password.
Windows hides keys and clicks in programs that run as administrator. To show those too, quit VorTuber, right-click its icon on the desktop and pick **Run as administrator**.

The avatar also uses a mouse, with every button and the wheel. Its hand stays on the mouse until that hand types something or the camera sees it. It follows your pointer over all your monitors, or only the one you're on, and it keeps moving in games that hold the pointer still. Turn it off under **Mouse** in the **Keyboard** tab.

## OBS

Add a **Browser** source, paste `http://localhost:7420/overlay.html` and set it to your canvas size, such as 1920x1080.
Keep VorTuber running while you stream. Its window can be closed.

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

## Privacy

Your camera and mic are only used on your PC. OBS gets the movement, never the picture or the sound.
The camera box only shows lines, unless you hold **Hold to show me**.
The mouse is only read while **Keyboard** is on. Key presses are read while it's on or an expression has a shortcut, and with only shortcuts they never leave the server. They only go to VorTuber's own pages on this PC and are never saved.

When it opens, the desktop app asks GitHub if there is a new version. It sends nothing about you.

## Making the .exe

You need [Node.js](https://nodejs.org) 18 or newer for this. Run `desktop\build.ps1` in PowerShell. It makes `dist\VorTuber-Setup.exe`. Changes to the pages, the server or `desktop\app.js` don't need a new .exe: push them to `main` and everyone gets them the next time they open VorTuber.

## Credits

3D by three.js (MIT). Desktop app by Electron (MIT). Tracking by MediaPipe (Apache 2.0). Avatars, clothes and faces come from Vortex.
