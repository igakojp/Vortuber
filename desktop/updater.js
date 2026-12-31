// Gets the newest version from GitHub. Only files that changed are downloaded, and each one is checked before it's used.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// The parts of the project that the app runs. Anything else in the repo is left alone.
const OURS = /^(server\.js|keys\.ps1|public\/.+|desktop\/(app\.js|icon\.png))$/;
const NEEDED = ['server.js', 'desktop/app.js', 'public/index.html', 'public/overlay.html'];

// The same checksum GitHub lists for a file.
const sumOf = (body) => crypto.createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex');

const getFrom = (fetch) => async (url, ms, headers = {}) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'VorTuber', ...headers }, cache: 'no-store', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  return r;
};

// The newest commit. The API can be a minute behind after a push, so it's only asked when git's own address doesn't work.
async function newest({ git, api, branch, fetch }) {
  const get = getFrom(fetch);
  try {
    const refs = await (await get(`${git}/info/refs?service=git-upload-pack`, 6000)).text();
    const line = refs.split('\n').find((l) => l.endsWith(` refs/heads/${branch}`));
    if (line) return line.slice(4, 44);
  } catch { /* ask the API */ }
  const commit = (await (await get(`${api}/commits/${branch}`, 6000, { Accept: 'application/vnd.github.sha' })).text()).trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('GitHub sent something unexpected');
  return commit;
}

// have: the commit in use, dir: its files. Gives the new commit once it's complete in versions/<commit>, or null.
async function update({ git, api, raw, branch, versions, have, dir, bad, fetch, onProgress = () => {} }) {
  const get = getFrom(fetch);
  const commit = await newest({ git, api, branch, fetch });
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('GitHub sent something unexpected');
  if (commit === have || commit === bad) return null;

  const list = await (await get(`${api}/git/trees/${commit}?recursive=1`, 15000)).json();
  if (list.truncated) throw new Error('the file list is not complete');
  const files = list.tree.filter((f) => f.type === 'blob' && OURS.test(f.path) && !f.path.split('/').includes('..') && !/[\\:]/.test(f.path));
  if (!NEEDED.every((n) => files.some((f) => f.path === n))) return null; // from before there was an .exe

  const done = path.join(versions, commit);
  const part = `${done}.part`;
  fs.rmSync(part, { recursive: true, force: true });
  const total = files.reduce((n, f) => n + f.size, 0) || 1;
  let ready = 0;
  const todo = [...files];
  const work = async () => {
    for (let f; (f = todo.shift());) {
      let body = null;
      try { body = fs.readFileSync(path.join(dir, f.path)); } catch { /* a new file */ }
      if (!body || sumOf(body) !== f.sha) {
        const url = `${raw}/${commit}/${f.path.split('/').map(encodeURIComponent).join('/')}`;
        body = Buffer.from(await (await get(url, 60000)).arrayBuffer());
        if (sumOf(body) !== f.sha) throw new Error(`${f.path} arrived damaged`);
      }
      const file = path.join(part, f.path);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
      ready += f.size;
      onProgress(ready / total);
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
  fs.rmSync(done, { recursive: true, force: true });
  fs.renameSync(part, done);
  return commit;
}

// Only the version in use is kept.
function removeOld(versions, commit) {
  let names = [];
  try { names = fs.readdirSync(versions); } catch { return; }
  for (const n of names) if (n !== commit && /^[0-9a-f]{40}(\.part)?$/.test(n)) try { fs.rmSync(path.join(versions, n), { recursive: true, force: true }); } catch { /* next time */ }
}

module.exports = { update, newest, removeOld, sumOf, OURS };
