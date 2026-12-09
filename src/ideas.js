import Dexie from 'dexie';
import { all, patch, save, device } from './db.js';
import { todayStr } from './store.js';
import { addTask } from './tasks.js';

// Quick-capture ideas. An idea is saved in the app first (kind 'idea', so it works offline and syncs to every
// device). On the PC, once the Obsidian folder is connected, the app writes each new idea as a Markdown file into
// the vault's 00 Inbox folder (OneDrive then syncs it). Ideas never turn into tasks on their own.
export const IDEA_TYPES = ['Video', 'Game', 'Story', 'Character', 'Other'];

export const addIdea = (text, type, me) =>
  save('idea', { text: text.trim(), for: type || '', captured: todayStr(), by: me, created: Date.now(), vaultFile: null, taskId: null });

export function ideaToTask(idea, me) {
  const notes = 'From an idea captured ' + idea.captured + (idea.for ? ' (' + idea.for + ')' : '') + (idea.vaultFile ? '. In Obsidian: 00 Inbox/' + idea.vaultFile : '') + '.';
  return addTask(idea.text, me, { notes }).then((t) => { patch(idea.id, { taskId: t.id }); return t; });
}

// "2026-12-09 boss that steals your UI.md": the capture date plus the first few words, made safe for a file name.
export function fileName(idea) {
  const words = idea.text.replace(/[\\/:*?"<>|#^[\]\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ');
  let short = words.slice(0, 60).replace(/[. ]+$/, '');
  return idea.captured + (short ? ' ' + short : ' idea');
}

// Each type is built from the person's own Obsidian template in the vault's "08 Templates" folder, read fresh at
// write time (so editing it in Obsidian is all it takes). The front matter always starts type: idea / for / captured
// (the Creative Dashboard's "Inbox Ideas" view lists type == idea), then the template's other properties; the body
// starts with Idea / Why it's interesting, then the template's own lines. Built-in copies are used when the vault
// folder isn't readable (e.g. only 00 Inbox was picked).
export const TEMPLATE_FILES = {
  Video: ['Creative - Video Idea.md'],
  Game: ['Creative - Game Concept.md'],
  Story: ['Creative - Story.md', 'Creative - Story Idea.md', 'Creative - Quick Idea.md'],
  Character: ['Creative - Character.md'],
  Other: ['Creative - Quick Idea.md'],
  '': ['Creative - Quick Idea.md']
};
const QUICK = "---\ntype: idea\nfor: \ncaptured: {{date}}\n---\n**Idea:** \n**Why it's interesting:** \n";
export const BUILT_IN = {
  'Creative - Quick Idea.md': QUICK,
  'Creative - Video Idea.md': "---\ntype: video\nstatus: idea\ngame: \nformat: \n---\n<!-- status: idea / planned / recording / editing / published -->\n<!-- format: longplay / highlight / guide / essay / short -->\n**Hook (one sentence):** \n**What makes it worth watching:** \n**Footage needed:** \n**Notes:** \n",
  'Creative - Game Concept.md': "---\ntype: game\nstatus: idea\ngenre: \n---\n<!-- status: idea / GDD / prototype / shelved -->\n**Pitch (one sentence):** \n**Core loop:** \n**Inspirations:** \n**Characters:** [[ ]]\n**Open questions:** \n",
  'Creative - Character.md': "---\ntype: character\nproject: \nrole: \nart: \n---\n<!-- role: protagonist / antagonist / support / NPC -->\n**Concept (one sentence):** \n**Look:** \n**Personality:** \n**Wants / fears:** \n**Connections:** [[ ]]\n"
};

function split(md) {
  const t = md.replace(/\r\n/g, '\n');
  const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  return m ? { fm: m[1].split('\n'), body: m[2] } : { fm: [], body: t };
}

export function markdown(idea, template = QUICK) {
  const date = idea.captured;
  const { fm, body } = split(template.split('{{date}}').join(date));
  const own = ['type', 'for', 'captured'];
  const extra = fm.filter((l) => l.trim() && !own.includes(l.split(':')[0].trim()));
  const head = ['type: idea', 'for: ' + (idea.for || ''), 'captured: ' + date, ...extra].join('\n');
  let rest = body.replace(/^\n+/, '');
  if (/^\*\*Idea:\*\*.*$/m.test(rest)) rest = rest.replace(/^\*\*Idea:\*\*.*$/m, () => '**Idea:** ' + idea.text);
  else rest = '**Idea:** ' + idea.text + "\n**Why it's interesting:** \n" + rest;
  return '---\n' + head + '\n---\n' + rest + (rest.endsWith('\n') ? '' : '\n');
}

// { Video: { text, source }, ... } where source is the vault file used, or '' for the built-in copy.
export async function loadTemplates() {
  let dir = null;
  try { const h = await getHandle(); if (h && (await h.queryPermission({ mode: 'read' })) === 'granted' && h.name !== '00 Inbox') dir = await h.getDirectoryHandle('08 Templates'); } catch { dir = null; }
  const out = {};
  for (const [type, names] of Object.entries(TEMPLATE_FILES)) {
    out[type] = null;
    if (dir) for (const n of names) {
      try { out[type] = { text: await (await (await dir.getFileHandle(n)).getFile()).text(), source: '08 Templates/' + n }; break; } catch { /* try the next name */ }
    }
    if (!out[type]) { const n = names.find((x) => BUILT_IN[x]); out[type] = { text: BUILT_IN[n], source: '' }; }
  }
  return out;
}

// The folder handle the person picked is kept in its own small browser database (it can't go in the synced data).
const store = new Dexie('lifes-epicenter-vault');
store.version(1).stores({ kv: 'k' });
const getHandle = () => store.kv.get('vault').then((r) => r?.h || null).catch(() => null);

export const canUseFolders = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

const listeners = new Set();
let state = { status: canUseFolders() ? 'none' : 'unsupported', folder: '', written: 0, error: '' };
const set = (s) => { state = { ...state, ...s }; listeners.forEach((fn) => fn(state)); };
export const onVault = (fn) => { listeners.add(fn); fn(state); return () => listeners.delete(fn); };

// Whichever folder they pick (the vault or 00 Inbox itself), end up at the vault's root 00 Inbox.
const inboxOf = (h) => (h.name === '00 Inbox' ? h : h.getDirectoryHandle('00 Inbox', { create: true }));
const label = (h) => (h.name === '00 Inbox' ? '00 Inbox' : h.name + '/00 Inbox');

export async function pickFolder() {
  const h = await window.showDirectoryPicker({ id: 'obsidian-vault', mode: 'readwrite' });
  await store.kv.put({ k: 'vault', h });
  set({ status: 'ready', folder: label(h), error: '' });
  return flush();
}

export async function forgetFolder() {
  await store.kv.delete('vault');
  set({ status: 'none', folder: '' });
}

// Needs a click when the browser asks again (if "Allow on every visit" wasn't chosen).
export async function reconnect() {
  const h = await getHandle();
  if (!h) return;
  if ((await h.requestPermission({ mode: 'readwrite' })) === 'granted') { set({ status: 'ready' }); return flush(); }
}

export async function checkVault() {
  if (!canUseFolders()) return;
  const h = await getHandle();
  if (!h) { set({ status: 'none', folder: '' }); return; }
  const p = await h.queryPermission({ mode: 'readwrite' });
  set({ folder: label(h), status: p === 'granted' ? 'ready' : 'needs-click' });
  if (p === 'granted') return flush();
}

async function exists(dir, name) {
  try { await dir.getFileHandle(name); return true; } catch { return false; }
}

let busy = false;
// Writes every idea of mine that isn't in the vault yet. Each written idea remembers its file name (synced, so
// no other device writes it again; the preview copy also keeps its own list since it never syncs back).
export async function flush() {
  if (busy || state.status !== 'ready') return;
  busy = true;
  try {
    const me = device.get('me', 'yaru');
    const done = new Set(device.get('ideas-written', []));
    const todo = (await all('idea')).filter((i) => i.by === me && !i.vaultFile && !done.has(i.id) && i.text);
    if (!todo.length) return;
    const dir = await inboxOf(await getHandle());
    const tpl = await loadTemplates();
    let n = 0;
    for (const idea of todo.sort((a, b) => a.created - b.created)) {
      const base = fileName(idea);
      let name = base + '.md';
      for (let k = 2; await exists(dir, name); k++) name = base + ' (' + k + ').md';
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(markdown(idea, tpl[idea.for || '']?.text));
      await w.close();
      done.add(idea.id);
      device.set('ideas-written', [...done]);
      await patch(idea.id, { vaultFile: name });
      n++;
    }
    set({ written: state.written + n, error: '' });
  } catch (e) {
    if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') set({ status: 'needs-click' });
    else set({ error: e?.message || String(e) });
  } finally {
    busy = false;
  }
}

// Has this device already written the idea (covers the preview copy, whose "vaultFile" never syncs back)?
export const writtenHere = (id) => device.get('ideas-written', []).includes(id);

export function startVault() {
  checkVault();
  const again = () => state.status === 'ready' ? flush() : checkVault();
  window.addEventListener('le-synced', again);
  window.addEventListener('focus', again);
  const t = setInterval(again, 60000);
  return () => { clearInterval(t); window.removeEventListener('le-synced', again); window.removeEventListener('focus', again); };
}
