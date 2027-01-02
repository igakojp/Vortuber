// VorTuber.exe starts here. It gets the newest version from GitHub, then starts that version's desktop/app.js.
// This file, updater.js, package.json and Electron are inside the .exe. app.js gets a new .exe when they change.
'use strict';
const { app, BrowserWindow, dialog, net } = require('electron');
const fs = require('fs');
const path = require('path');
const { update, newest, removeOld } = require('./updater.js');

const SOURCE = {
  git: 'https://github.com/igakojp/Vortuber.git',
  api: 'https://api.github.com/repos/igakojp/Vortuber',
  raw: 'https://raw.githubusercontent.com/igakojp/Vortuber',
  pack: 'https://codeload.github.com/igakojp/Vortuber/tar.gz',
  branch: 'main',
};

app.setPath('userData', path.join(app.getPath('appData'), 'VorTuber')); // stays the same when the app gets another name
if (process.env.VORTUBER_DATA) app.setPath('userData', path.resolve(process.env.VORTUBER_DATA)); // for trying things out

// Keep tracking at full speed while the window is hidden, covered or minimized.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // the mic may start with the page

let started = null; // what app.js gives back: { show }
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (started) started.show(); });
  app.on('window-all-closed', () => {}); // it stays in the tray
  app.whenReady().then(open).catch((err) => { dialog.showErrorBox('VorTuber', `VorTuber couldn't start.\n\n${err.message}`); app.exit(1); });
}

function splash() {
  const win = new BrowserWindow({ width: 320, height: 120, frame: false, resizable: false, show: false, backgroundColor: '#1f2022', title: app.getName(), icon: path.join(__dirname, 'icon.png') });
  const page = '<body style="margin:0;height:100vh;display:grid;place-content:center;text-align:center;font:15px Segoe UI;color:#f1f1f0;user-select:none"><b style="font-size:20px">' + app.getName() + '</b><span id="t" style="margin-top:6px;color:#a7a9ad">Starting…</span>';
  const loaded = win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`).then(() => { if (!win.isDestroyed()) win.show(); }).catch(() => {});
  return {
    say(text) { loaded.then(() => { if (!win.isDestroyed()) win.webContents.executeJavaScript(`document.getElementById('t').textContent = ${JSON.stringify(text)}`).catch(() => {}); }); },
    close() { if (!win.isDestroyed()) win.destroy(); },
  };
}

async function open() {
  const data = app.getPath('userData');
  const versions = path.join(data, 'versions');
  const stateFile = path.join(data, 'version.json');
  const built = path.join(process.resourcesPath, 'vortuber'); // the version that came with the .exe
  const bundle = JSON.parse(fs.readFileSync(path.join(built, 'build.json'), 'utf8')); // { commit, id }

  // commit: the version in use. failed: one that didn't start, which can be bad luck, so it's downloaded once more.
  // bad: one that didn't start twice, so it isn't tried again.
  let state = {};
  try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { /* first start */ }
  if (state.bundle !== bundle.id) state = { bundle: bundle.id, commit: null, failed: null, bad: null }; // a newer .exe was installed
  const save = () => { fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify(state)); };
  const dirOf = (commit) => (commit ? path.join(versions, commit) : built);
  if (state.commit && !fs.existsSync(path.join(dirOf(state.commit), 'desktop', 'app.js'))) state.commit = null;

  const box = splash();
  const before = state.commit;
  try {
    box.say('Checking for updates…');
    const found = await update({ ...SOURCE, versions, have: state.commit || bundle.commit, dir: dirOf(state.commit), bad: state.bad, fetch: net.fetch, onProgress: (p) => box.say(`Updating… ${Math.round(p * 100)}%`) });
    if (found) state.commit = found;
  } catch (err) { console.log(`No update: ${err.message}`); } // no internet: use the version that's here

  const start = (commit) => {
    const dir = dirOf(commit);
    return require(path.join(dir, 'desktop', 'app.js')).start({ dir, data, newest: () => newest({ ...SOURCE, fetch: net.fetch }) });
  };
  box.say('Starting…');
  try {
    started = await start(state.commit);
    state.failed = null;
  } catch (err) {
    if (err.code === 'BUSY' || !state.commit) { box.close(); throw err; }
    console.log(`The new version didn't start: ${err.message}`);
    if (state.failed === state.commit) state.bad = state.commit;
    state.failed = state.commit;
    state.commit = before === state.failed ? null : before;
    started = await start(state.commit);
  } finally { box.close(); }
  save();
  removeOld(versions, state.commit);
}
