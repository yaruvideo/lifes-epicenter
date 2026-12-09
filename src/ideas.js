import Dexie from 'dexie';
import { all, patch, save, device } from './db.js';
import { todayStr } from './store.js';
import { addTask } from './tasks.js';

// Quick-capture ideas. An idea is saved in the app first (kind 'idea', so it works offline and syncs to every
// device). On the PC, once the Obsidian folder is connected, the app writes each new idea as a Markdown file into
// the vault's Creative/00 Inbox folder (OneDrive then syncs it). Ideas never turn into tasks on their own.
export const IDEA_TYPES = ['Video', 'Game', 'Story', 'Character', 'Other'];

export const addIdea = (text, type, me) =>
  save('idea', { text: text.trim(), for: type || '', captured: todayStr(), by: me, created: Date.now(), vaultFile: null, taskId: null });

export function ideaToTask(idea, me) {
  const notes = 'From an idea captured ' + idea.captured + (idea.for ? ' (' + idea.for + ')' : '') + (idea.vaultFile ? '. In Obsidian: Creative/00 Inbox/' + idea.vaultFile : '') + '.';
  return addTask(idea.text, me, { notes }).then((t) => { patch(idea.id, { taskId: t.id }); return t; });
}

// "2026-12-09 boss that steals your UI.md": the capture date plus the first few words, made safe for a file name.
export function fileName(idea) {
  const words = idea.text.replace(/[\\/:*?"<>|#^[\]\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ');
  let short = words.slice(0, 60).replace(/[. ]+$/, '');
  return idea.captured + (short ? ' ' + short : ' idea');
}

// Each type writes its own body under the front matter ({{idea}} is replaced by the idea's text). Edited in
// Settings > Idea templates and saved as the shared item 'ideatemplates' (data.templates { Video: '...', ... }).
const BASE = '**Idea:** {{idea}}\n**Why it\'s interesting:**\n';
export const DEFAULT_IDEA_TEMPLATES = {
  '': BASE,
  Video: BASE + '**Format:** (Long-form / Short / Devlog / Play journal)\n**Hook:**\n**Series:**\n**Rough beats:**\n- \n',
  Game: BASE + '**Genre:**\n**Core mechanic:**\n**Player fantasy:**\n**Scope:** (jam / small / big)\n**Fits:** (Second Sun / Spell Unbound / new)\n',
  Story: BASE + '**Premise:**\n**Genre / tone:**\n**Key characters:**\n**Hook or twist:**\n',
  Character: BASE + '**Name:**\n**Role:**\n**Look:**\n**Personality:**\n**Wants / fears:**\n**Fits into:**\n',
  Other: BASE
};
export const templateFor = (type, saved) => (saved?.[type || ''] ?? DEFAULT_IDEA_TEMPLATES[type || ''] ?? BASE);

export function markdown(idea, saved) {
  const body = templateFor(idea.for, saved).split('{{idea}}').join(idea.text);
  return '---\ntype: idea\nfor: ' + (idea.for || '') + '\ncaptured: ' + idea.captured + '\n---\n' + body + (body.endsWith('\n') ? '' : '\n');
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

// Whichever folder they pick (the vault, Creative, or 00 Inbox itself), end up at Creative/00 Inbox.
async function inboxOf(h) {
  if (h.name === '00 Inbox') return h;
  const creative = h.name === 'Creative' ? h : await h.getDirectoryHandle('Creative', { create: true });
  return creative.getDirectoryHandle('00 Inbox', { create: true });
}
const label = (h) => (h.name === '00 Inbox' ? '00 Inbox' : h.name === 'Creative' ? 'Creative/00 Inbox' : h.name + '/Creative/00 Inbox');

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
    const saved = (await all('ideatemplates'))[0]?.templates;
    let n = 0;
    for (const idea of todo.sort((a, b) => a.created - b.created)) {
      const base = fileName(idea);
      let name = base + '.md';
      for (let k = 2; await exists(dir, name); k++) name = base + ' (' + k + ').md';
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(markdown(idea, saved));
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
