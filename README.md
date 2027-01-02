# VorTuber

Move a Vortex avatar with your webcam or your VR headset and show it in OBS with no background, or record it in 4K.

**[Download VorTuber for Windows](https://github.com/igakojp/Vortuber/releases/latest/download/VorTuber-Setup.exe)**

**[Download VorTuber for Mac](https://github.com/igakojp/Vortuber/releases/download/mac/VorTuber-Mac.dmg)** (new, and not tried on many Macs yet)

**[Download VorTuber for Linux](https://github.com/igakojp/Vortuber/releases/download/linux/VorTuber-Linux.AppImage)** (new, and not tried on many PCs yet)

You need a 64-bit Windows or Linux PC (Intel or AMD) or a Mac with macOS 12 or newer, a webcam or a VR headset, and [OBS](https://obsproject.com). A microphone is optional.

## Setup

### 1. Install it

On Windows:

1. Download `VorTuber-Setup.exe` from the link above and open it.
2. Windows may say it protected your PC, because the app isn't signed. Click **More info**, then **Run anyway**.
3. VorTuber installs, puts an icon on your desktop and opens.

On a Mac:

1. Download `VorTuber-Mac.dmg` from the link above, open it and drag VorTuber into **Applications**.
2. Open VorTuber from there. macOS blocks it the first time, because the app isn't signed. Close the message.
3. Open **System Settings**, **Privacy & Security**, scroll down and click **Open Anyway**.
4. Allow the camera and the microphone when macOS asks. For the keyboard, the mouse and shortcuts, turn on VorTuber under **Privacy & Security**, **Input Monitoring**, then restart it.

On Linux:

1. Download `VorTuber-Linux.AppImage` from the link above and put it where you want to keep it. VorTuber needs to be able to write in that folder to update itself.
2. Right-click it, open **Properties** and allow it to run as a program. In a terminal that is `chmod +x VorTuber-Linux.AppImage`.
3. Open it. From then on it's also in the menu with your other programs.
4. The keyboard, the mouse and shortcuts work right away on X11. Wayland hides the keys of other windows, so there you have to allow it: type `sudo usermod -aG input $USER` in a terminal and restart the PC. Every program you run can read the keyboard then, so only do that if you're fine with it. Or pick X11 or Xorg where you log in.

### 2. Pick your avatar, webcam and mic

1. In **Setup**, type your Vortex name under **Avatar** and click it in the list. When you change your avatar on Vortex, VorTuber shows it within a minute.
2. Pick your webcam and microphone.
3. Click **Camera** and **Mic** under the avatar. The first time, the camera takes a little longer, because the tracking files are downloaded (about 50 MB).
4. Sit so your head and shoulders are in the picture. Click **Calibrate** under the camera picture, then look straight ahead with your arms down until it says **Done!**

Turn on **Turn both on when VorTuber opens** if you don't want to click them every time.

### 3. Add it to OBS

1. In **Setup**, click **Copy** next to the browser source link.
2. In OBS, click **+** under **Sources** and pick **Browser**.
3. Paste the link into **URL**. Set **Width** and **Height** to your canvas size, such as 1920 and 1080, then click **OK**.

Your avatar shows up with no background. If it doesn't, check that VorTuber is running, then right-click the source and refresh it.

### 4. Extras

- **Voice:** pick the face your avatar shows while you talk. If it changes when you're quiet, raise the mic trigger.
- **Faces:** add expressions you turn on with a shortcut.
- **Sitting:** in **Movement**, let the avatar sit on a gaming chair or a stool, also with a shortcut.
- **Crouching:** in **Movement**, turn on **Crouch when I crouch**. Stand like you normally do and click **Calibrate** first. It only works while **Keyboard** and **Sit down** are off.
- **Glitch:** make the avatar bug out with a shortcut, just for fun.
- **Keyboard:** click **Keyboard** under the avatar to make it type and use a mouse along with you.
- **View:** show the full body or only the upper body, and set the zoom. You can also scroll on the avatar to zoom and drag it around.
- **Friends:** make a group and put your friends' avatars next to yours.
- **Record:** click **Record** under the avatar to make a video of it with no background.

### Running and updating

Closing the window leaves VorTuber running in the background, with its icon next to the clock, or in the menu bar on a Mac. Your camera and mic stay on if you turned them on. Click the icon to open the window again, or right-click it and pick **Quit**. Some Linux desktops don't show such icons. Open VorTuber again there to get the window back, or right-click it in the menu to quit.

While the window is closed or minimized, VorTuber doesn't draw your avatar in it, so it takes less power. Tracking, OBS and recording go on.

VorTuber gets the newest version by itself every time it starts. Opening it while it's still in the tray works too, unless the camera or the mic is on or you're recording. While it runs, it looks for a new one every 5 minutes and tells you when there is one. It then restarts by itself once you haven't touched the PC for 3 minutes, and the camera, the mic and VR are off. To get it right away, click **Restart and update**, or right-click its icon and pick it there. Now and then there is a version that everyone needs. VorTuber then restarts a minute after telling you, also while you're live, and turns the camera and the mic back on. It always finishes a recording first. The title of the window and **Setup** show which version you have. When the app itself changes, such as its name or icon, it gets a new `.exe` the same way, so you never have to download it again. On Linux the `.AppImage` is replaced. On a Mac that needs VorTuber to be in **Applications**, and macOS may ask for its permissions again after such an update. Without internet it opens the version you have.

**What's new** in **Setup** shows what changed in each update. You can also read it [here](public/updates.md).

## Expressions

In **Faces**, click **Add an expression** and pick a Vortex face. Click **Set a shortcut** and press the keys you want.
The shortcut works in any window while VorTuber is running. Press it once to change your face and again to go back.
You can also pick a face for while you talk. Without one, the expression keeps its normal face when you talk.

Other programs still get the keys too, so pick ones they don't use. On a Mac, hold **fn** to use the F keys.

## Sitting

In **Movement**, turn on **Sit down** and pick a chair and its color. Click **Set a shortcut** to sit down and stand up from any window. VorTuber remembers it for the next time.

## Glitch

In **Movement**, turn on **Make the avatar bug out** and it gets dragged around in broken poses, is fine for a few seconds, and starts over. It works with or without a camera. While **Keyboard** is on, its hands hang on to the keyboard and mouse. **How wild** sets how far it goes. Click **Set a shortcut** to turn it on and off from any window. It's always off when VorTuber opens.

## Keyboard

Click **Keyboard** under the avatar and the avatar presses the keys you press on your real keyboard, in any window.
A hand the camera can see moves as usual, and a hand it can't see types. Turn off **Track arms** in **Movement** to keep both arms on the keyboard and mouse, while the camera moves only the head and body. The **Keyboard** tab has ready-made styles, and settings for the size, the language on the keys, the lights and the colors.

There are also four small keypads: **6 keys and a bar**, **4 keys** and **2 keys**, as made for rhythm games, and **9 keys**. Click one of the keys in the **Keyboard** tab, then press the key you want there. The avatar only presses those. For white keys on a black case, pick the style **Marshmallow**. With **Hide which keys I press** on, it presses a random one of them instead.

### osu! and other rhythm games

Under **Rhythm games** in the **Keyboard** tab, one click sets everything up:

- **osu!** gives the avatar a keypad with Z and X, and a pen tablet. The pen follows your cursor, and every hit pops a circle on the tablet. It works the same if you play with a mouse.
- **Mania, 4 keys** and **Mania, 7 keys** give it a keypad for both hands, usually with D F J K, or S D F J K L and the space bar.

If you play with other keys, click them under **Size and letters** and press your own. A display in front of the keypad counts your keys and shows how many you press per second. Sparks fly, and the avatar nods along when you're fast. Both have a switch below the keypad. **Off** brings back the keyboard and mouse you had.

### Lights and privacy

Under **Lights** you can pick an effect, such as fire, rain, or keys that light up, ripple or heat up when you press them. **Keyboard lights** turns them off.

Viewers and friends in your group could read what you type. Turn the keyboard off or tick **Hide which keys I press** before you type a password.
Windows hides keys and clicks in programs that run as administrator. To show those too, quit VorTuber, right-click its icon on the desktop and pick **Run as administrator**.
On Linux with Wayland, nobody can ask where the pointer is. The avatar's mouse moves along with yours, but not to the exact place.

## Mouse

The avatar also uses a mouse, with every button and the wheel. Its hand rests on the mouse, unless that hand is typing or the camera sees it. With **The mouse arm** in the **Mouse** tab you can keep that arm off the keyboard, so the other one types every key. It follows your pointer over all your monitors, or only the one you're on, and it keeps moving in games that hold the pointer still.

In the **Mouse** tab you can pick from 12 types, such as ergonomic, honeycomb, vertical, trackball or one with 12 side buttons, or a pen tablet, and change the size, shape, buttons, colors, lights and mouse pad. You can also turn the mouse off there.

Windows only reports two side buttons. If your mouse has more and they type 1, 2, 3 and so on, turn on **Number keys press the side buttons**.

## VR

VorTuber can follow a VR headset, controllers and body trackers through [SteamVR](https://store.steampowered.com/app/250820/SteamVR/). That works with headsets that run on SteamVR, including a Quest that is connected to the PC with Steam Link, Link or Virtual Desktop.

On a Mac and on Linux it works differently, see below.

1. Start SteamVR and click **VR** under the avatar.
2. Put your headset on. The avatar follows you as soon as you wear it, also while you play.
3. Click **Calibrate VR** in the top right corner, or in the **VR** tab. It counts down from 5, so you can put the headset on. Stand up straight with your arms down and look at where the viewers should be until it says **Done!** You don't need a webcam for this, and you hear the countdown.

You can also calibrate without touching the PC: stretch both arms out to the sides and hold that T-pose for 3 seconds, until you hear that it's done. This measures your arms too, so the avatar reaches as far as you do. Turn off **Calibrate with a T-pose** in the **VR** tab if you don't want it.

A headset and two controllers move the head, body and arms. For full body, add trackers, such as Vive, Tundra or SlimeVR ones, on your hips and feet. Chest, elbow and knee trackers work too. VorTuber uses the roles from SteamVR, and guesses the others from where they are when you calibrate.

The **VR** tab lists everything it sees, with the battery. If a tracker is on the wrong spot, pick the right one there. Not sure which one it is? Move it, and it lights up in the list. Your choice is remembered.

- While you wear the headset, it takes over from the camera. Take it off and the camera goes on, if it's on.
- Starting VR turns **Keyboard** off once, so the arms follow your hands. Click **Keyboard** to turn it back on: the arms then type and use the mouse, while the head, body and legs still follow you. When VR ends, the keyboard comes back if it was on.
- Without trackers on your feet or knees, the avatar takes steps when you walk. **Take steps when I walk** turns that off.
- If a controller or tracker is out of sight for a moment, that arm or leg stays where it was and then glides back, and doesn't fly off.
- The avatar keeps facing the viewers when you turn. With **Turn all the way around with me** in the **VR** tab it shows its back when you do.

### VR on a Mac or on Linux

VorTuber only uses SteamVR on Windows, so here the headset uses its own browser instead. This is made for headsets with a browser that supports WebXR, such as a Quest.

1. Connect the headset to the same Wi-Fi as the computer and click **VR** under the avatar. It shows an address. On Linux it needs `openssl`, which most have, and a firewall may have to let port 7421 through.
2. Open that address in the headset's browser, with the number at the end. The browser warns about it the first time, because VorTuber makes its own certificate. Click **Advanced**, then continue.
3. Click **Start**. The avatar follows your head and both controllers or hands. Calibrate it like above.

It only follows you while that page is open, so not while you play something else in the headset. If the browser can track your body, it uses your hips, chest, knees and feet too.

## Friends

Put your friends' avatars next to yours, moving and talking live. Everyone needs VorTuber. It doesn't send voices, so talk in a call, for example on Discord.

1. In **Friends**, type a name under **Make a group** and click **Make it**. Read the warning and accept it, and the group's code is copied right away.
2. Send it to your friends. They paste it under **Join a group** and accept the warning, and that's it. You all see each other right away, also in OBS.

The group stays in your list, and the same code keeps working. Next time everyone clicks **Join**, or turns on **Join again when VorTuber opens**. Up to 6 people can be in a group at the same time. Whoever made the group can pick another **Limit**, up to 12. Everyone needs the newest VorTuber for more than 6, and more avatars take more power.

Under **Place** you can change where your friends stand, the distance, their size and height. **Hide** removes someone from your picture only. To move someone around in OBS, turn off **Show everyone in the same OBS source**, click **OBS link** next to their name and add it as another Browser source.

If you made the group, you can click **Lock**. Then nobody new can join, even with the code. Everyone in it can still leave, but only comes back in once you click **Unlock**. Restarting VorTuber isn't leaving, so that's fine. Groups from before this existed can't be locked, so make a new one.

Recordings only show your own avatar.

Everything goes through a server, and the PCs never connect to each other, so the others can't see your IP address. Anyone who has the code can join until the group is locked, so only share it with people you trust and don't show it on stream. If someone has it who shouldn't, make a new group.

## Recording

Click **Record** under the avatar. It starts right away and stops when you click it again. The video is saved in the **VorTuber** folder in your **Videos** (**Movies** on a Mac), and **Show it** opens that folder.

The video has no background. In **View** you can pick its size (4K, 1440p, 1080p, 720p, or any width and height with **Custom**) and turn **Record my voice** on or off. Your voice is recorded even when **Mic** is off, but the avatar only shows its talking face when **Mic** is on.

It records 30 pictures a second as a WebM file (VP9 with transparency). OBS (as a **Media Source**) and browsers show it with no background. Some video editors don't read the transparency of WebM files. For those, convert it to ProRes 4444 first, for example with [Shutter Encoder](https://www.shutterencoder.com).

4K takes a lot of power, even more while the camera tracks you. If VorTuber says your PC can't keep up, pick a smaller size.

## OBS

The link for OBS is `http://localhost:7420/overlay.html`. Keep VorTuber running while you stream. Its window can be closed. When VorTuber updates, the page in OBS gets the new version by itself.

To zoom in on the avatar in OBS and keep it sharp, pick a **Resolution** in **Setup**. OBS decides how big the source really is, so VorTuber tells you which **Width** and **Height** to set there. For 4K that's 3840 and 2160. Then right-click the source and pick **Transform**, **Fit to screen**. Bigger sizes need a better graphics card.

You can add these to the end of the link:

- `?user=123` always shows that player
- `?framing=upper` or `?framing=full`
- `?zoom=1.3`
- `?who=me` shows only you, and `?who=123` only the friend with that player number

Use `&` between them if you want more than one: `overlay.html?user=123&zoom=1.3`

## If something is off

- **Camera is busy:** most webcams only work in one app at a time. Remove the webcam from OBS or pick another one.
- **VR says Waiting:** start SteamVR. VorTuber never starts it by itself.
- **The body is crooked or the wrong leg moves in VR:** check in the **VR** tab that every tracker is on the right spot, then calibrate again.
- **Mic stops working:** VorTuber tries to connect again every 10 seconds. If that doesn't work for 2 minutes, it turns the mic off. Plug it back in and click **Mic**.
- **Face changes when you're quiet:** raise the mic trigger in **Voice**.
- **Avatar leans when you sit normally:** click **Calibrate** again, or lower **Lean, turn and bounce** in **Movement**.
- **Low fps:** the camera box says what is slow. For a slow PC, leave **Tracking quality** on **Automatic** or pick **Fast**. For a slow webcam, add light.
- **A friend doesn't show up:** check that you both joined the same group, and restart VorTuber on both PCs so both have the newest version.

## Privacy

Your camera and mic are only used on your PC. OBS gets the movement, never the picture or the sound.
Recordings are only saved on your PC. They show the avatar, never your camera, and have your voice only while **Record my voice** is on.
The camera box only shows lines, unless you hold **Hold to show me**.
The mouse is only read while **Keyboard** is on. Key presses are read while it's on or a shortcut is set, and with only shortcuts they never leave the PC. They only go to VorTuber's own pages on this PC, and to your friends while you're in a group, and are never saved.
Friends in your group get your avatar, its settings and how it moves, never your camera or your voice. While **Keyboard** is on they also see which keys you press, unless **Hide which keys I press** is on: then every key is swapped for a random one before it's sent. While you're in a group, all of this goes through VorTuber's server, encrypted with the group's code so the server can't read it. Like any website it needs your IP address for that, but it doesn't save it or show it to the others. It only remembers which groups have an owner, if they are locked, their limit and who may come back while they are locked. Groups and people are only in there as checksums.
Your headset, controllers and trackers are only read while **VR** is on. On a Mac and on Linux, VorTuber has a page for the headset on your Wi-Fi during that time, which only opens with the number in its address.

When it opens, the desktop app asks GitHub if there is a new version. It sends nothing about you.

## Making the .exe

You need [Node.js](https://nodejs.org) 18 or newer for this. Run `desktop\build.ps1` in PowerShell. It makes `dist\VorTuber-Setup.exe`. Changes to the pages, the server or `desktop\app.js` don't need a new .exe: push them to `main` and everyone gets them the next time they open VorTuber, or while it runs and they're not using it.

To make everyone update right away, also while they're live, raise the number in `public/force-update.txt` and push that along. Only do that when old versions don't work anymore, because their stream shows a frozen or missing avatar for a few seconds.

The Mac app is made by GitHub after a push that changes something inside it (`.github/workflows/mac.yml`). On a Mac you can run `desktop/build-mac.sh` yourself. `desktop/keys.c` is what reads the keyboard and mouse there.

The Linux app is made and tested the same way (`.github/workflows/linux.yml`), with `desktop/build-linux.sh` and `desktop/keys-linux.c`.

## The server for groups

The `relay` folder has the small server that groups go through. It runs on any small Debian or Ubuntu server with 512 MB of memory. Copy `server.js` and `setup.sh` there and run `sudo bash setup.sh`. It installs Node.js, starts the server on port 8080, keeps it running and turns on the firewall. Do the same again for a new version.

To use your own, change the address at the top of `public/js/friend-meet.js`.

## Support VorTuber

VorTuber is free. If you like it, you can [buy me a coffee](https://buymeacoffee.com/igakojp). It's optional and doesn't unlock anything.

## Credits

3D by three.js (MIT). Desktop app by Electron (MIT). Tracking by MediaPipe (Apache 2.0). Avatars, clothes and faces come from Vortex.
