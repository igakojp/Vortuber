// The Faces tab: expressions with a normal face, a talking face if you want one, and a shortcut that turns them on and off.
import { faceUrl } from './avatar.js';
import { isModifier, readShortcut, sameShortcut } from './shortcut.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...children) => { const el = Object.assign(document.createElement(tag), props); el.append(...children); return el; };

// list: the saved expressions, changed in place. getFaces: Vortex's faces. onChange: something was edited.
// onListen: true while a shortcut is being recorded. onShow: turn an expression on, or off with null.
// others: other things with a shortcut, { name, keys, does, say, draw }. They get their own messages and draw themselves.
export function createExpressions({ list, others, getFaces, onChange, onListen, onShow }) {
  let shown = null;
  let recording = null; // the expression that is waiting for a shortcut

  const say = (text, bad = false) => { $('exprMsg').textContent = text; $('exprMsg').classList.toggle('bad', bad); };
  const sayTo = (x, ...text) => (others.includes(x) ? x.say : say)(...text);

  // ---- Picking a face ----
  const picker = $('facePicker');
  let picked = null; // what to do with the choice
  function choose(face, name) { const done = picked; picked = null; picker.close(); if (done) done(face, name); }
  picker.addEventListener('close', () => { if (!picker.open) picked = null; }); // it may be open again by now
  picker.addEventListener('click', (e) => { if (e.target === picker) picker.close(); }); // next to the box
  $('pickerClose').onclick = () => picker.close();
  $('pickerSame').onclick = () => choose(null);
  function faceButton(face, name, current) {
    const b = make('button', { type: 'button', title: name }, make('img', { loading: 'lazy', alt: name, src: faceUrl(face) }));
    b.setAttribute('aria-pressed', String(face === current));
    b.onclick = () => choose(face, name);
    return b;
  }
  async function pick({ title, current = null, optional = false }, done) {
    picked = done;
    $('pickerTitle').textContent = title;
    $('pickerSame').hidden = !optional;
    $('pickerMsg').textContent = '';
    $('pickerFaces').replaceChildren();
    picker.showModal();
    try {
      const faces = await getFaces();
      if (picked === done) $('pickerFaces').replaceChildren(...faces.map((f) => faceButton(f.id, f.name, current)));
    } catch (e) { if (picked === done) $('pickerMsg').textContent = e.message; }
  }

  // ---- Recording a shortcut ----
  function stopRecording() {
    if (!recording) return;
    recording = null;
    onListen(false);
    render();
  }
  function record(x) {
    const again = recording === x;
    stopRecording();
    if (again) return;
    recording = x;
    onListen(true);
    sayTo(x, '');
    render();
  }
  let letGo = null; // the new shortcut only starts to work once its key is up, or it would go off right away
  window.addEventListener('keydown', (e) => {
    if (!recording && !letGo) return;
    e.preventDefault();
    e.stopPropagation();
    if (letGo || isModifier(e)) return;
    if (e.key === 'Escape') { sayTo(recording, ''); return stopRecording(); }
    const keys = readShortcut(e);
    if (!keys) return sayTo(recording, "That key can't be used. Try another one.", true);
    const taken = [...list, ...others].find((x) => x !== recording && sameShortcut(x.keys, keys));
    if (taken) return sayTo(recording, `${keys.name} is already used by ${taken.name}.`, true);
    const x = recording;
    x.keys = keys;
    recording = null;
    letGo = () => { letGo = null; onListen(false); onChange(); };
    sayTo(x, !keys.mods.length && /^(.|Space|Enter|Tab|Backspace)$/.test(keys.name) ? `${keys.name} also ${x.does || 'changes your face'} while you type. F keys or Ctrl + Alt work better.` : '');
    render();
  }, true);
  window.addEventListener('keyup', (e) => { if (letGo && !isModifier(e)) letGo(); }, true);
  window.addEventListener('blur', () => { if (letGo) letGo(); stopRecording(); });

  // ---- The list ----
  function slot(face, label, open) {
    const b = make('button', { type: 'button', className: 'slot' });
    b.append(face == null ? make('span', { className: 'none', textContent: '+' }) : make('img', { alt: '', src: faceUrl(face) }), label);
    b.onclick = open;
    return b;
  }
  function drawKeys(button, x) {
    button.textContent = recording === x ? 'Press the keys…' : x.keys ? x.keys.name : 'Set a shortcut';
    button.classList.toggle('waiting', recording === x);
    button.title = recording === x ? 'Esc cancels' : 'Change the shortcut';
    button.onclick = () => record(x);
  }
  function card(x) {
    const name = make('input', { type: 'text', value: x.name, maxLength: 40 });
    name.setAttribute('aria-label', 'Name');
    name.oninput = () => { x.name = name.value; onChange(); };
    const remove = make('button', { type: 'button', textContent: 'Delete' });
    remove.onclick = () => {
      if (recording === x) stopRecording();
      list.splice(list.indexOf(x), 1);
      if (shown === x.id) onShow(null);
      onChange();
      say('');
      render();
    };
    const face = slot(x.face, 'Not talking', () => pick({ title: 'Face when not talking', current: x.face }, (f) => { x.face = f; onChange(); render(); }));
    const talk = slot(x.talk, x.talk == null ? 'Talking (optional)' : 'Talking', () => pick({ title: 'Face while talking', current: x.talk, optional: true }, (f) => { x.talk = f; onChange(); render(); }));
    const keys = make('button', { type: 'button' });
    drawKeys(keys, x);
    const on = shown === x.id;
    const show = make('button', { type: 'button', textContent: on ? 'Go back' : 'Show' });
    show.onclick = () => onShow(on ? null : x.id);
    const box = make('div', { className: 'expr' }, make('div', { className: 'row' }, name, remove), make('div', { className: 'slots' }, face, talk), make('div', { className: 'row keys' }, keys, show));
    box.classList.toggle('on', on);
    return box;
  }
  function render() { $('exprList').replaceChildren(...list.map(card)); for (const x of others) x.draw(drawKeys); }

  $('exprAdd').onclick = () => pick({ title: 'Face when not talking' }, (face, name) => {
    list.push({ id: crypto.randomUUID(), name: name || `Expression ${list.length + 1}`, face, talk: null, keys: null });
    onChange();
    say('');
    render();
  });
  render();
  return { show(id) { if (id !== shown) { shown = id; render(); } }, say, render, stopRecording };
}
