import { createClient } from '@supabase/supabase-js';
import { PREVIEW } from './config.js';
import { db, device, onLocalChange } from './db.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// Two-way sync with Supabase. Local changes are pushed, then anything newer on the
// server is pulled down. When both sides changed the same item, the newest edit wins.
let client = null;
let household = null;
let timer = null;
const statusListeners = new Set();
let status = { state: 'off', message: 'Not connected. Everything is saved on this device.' };

function setStatus(s) { status = { ...status, ...s }; statusListeners.forEach((fn) => fn(status)); }
export const onStatus = (fn) => { statusListeners.add(fn); fn(status); return () => statusListeners.delete(fn); };

export function keys() {
  return { url: SUPABASE_URL || device.get('sb-url', ''), key: SUPABASE_ANON_KEY || device.get('sb-key', ''), baked: !!SUPABASE_URL };
}

export function getClient() {
  const { url, key } = keys();
  if (!url || !key) return null;
  if (!client) client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

// Password reset. The email link comes back to this page with the sign-in details
// after the '#'. They're read before the app starts (so the page router never sees
// them), then Settings asks for a new password.
export const recovery = { active: false, error: '' };

export function readRecoveryLink() {
  const h = location.hash.replace(/^#/, '');
  if (!/(^|&)(access_token|error_code)=/.test(h)) return;
  const p = new URLSearchParams(h);
  history.replaceState(null, '', location.pathname + location.search + '#/settings');
  if (p.get('error_code')) {
    recovery.error = p.get('error_code') === 'otp_expired'
      ? 'That reset link has expired or was already used. Ask for a new one below.'
      : 'That link didn\'t work (' + (p.get('error_description') || p.get('error_code')) + '). Ask for a new one below.';
    return;
  }
  const c = getClient();
  if (!c) return;
  recovery.active = p.get('type') === 'recovery';
  recovery.ready = c.auth.setSession({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token') })
    .then(({ error }) => { if (error) { recovery.active = false; recovery.error = 'That reset link didn\'t work (' + error.message + '). Ask for a new one below.'; } else start(); });
}

export async function sendPasswordReset(email) {
  const c = getClient();
  if (!email.trim()) throw new Error('Type your email first, then press "Forgot password?".');
  const { error } = await c.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname });
  if (error) throw error;
}

export async function setNewPassword(password) {
  const { error } = await getClient().auth.updateUser({ password });
  if (error) throw error;
  recovery.active = false;
}

export function saveKeys(url, key) {
  device.set('sb-url', url.trim());
  device.set('sb-key', key.trim());
  client = null;
}

export async function currentUser() {
  const c = getClient();
  if (!c) return null;
  const { data } = await c.auth.getUser();
  return data.user || null;
}

async function loadHousehold() {
  const c = getClient();
  const { data, error } = await c.from('household_members').select('household_id').limit(1);
  if (error) throw error;
  household = data[0]?.household_id || null;
  return household;
}

export async function createHousehold() {
  const { data, error } = await getClient().rpc('create_household');
  if (error) throw error;
  household = data;
  start();
  return data;
}

export async function joinHousehold(code) {
  const { data, error } = await getClient().rpc('join_household', { code: code.trim() });
  if (error) throw error;
  household = data;
  device.set('sync-cursor', null);
  start();
  return data;
}

export const householdId = () => household;

let running = false;
export async function syncNow() {
  const c = getClient();
  if (!c || running) return;
  if (!navigator.onLine) { setStatus({ state: 'offline', message: 'Offline. Changes are saved here and will sync when you\'re back online.' }); return; }
  running = true;
  try {
    const user = await currentUser();
    if (!user) { setStatus({ state: 'signed-out', message: 'Sign in under Settings to sync.' }); return; }
    if (!household && !(await loadHousehold())) { setStatus({ state: 'no-household', message: 'Signed in. Create or join your shared space under Settings.' }); return; }
    setStatus({ state: 'syncing', message: 'Syncing…' });

    // The preview only reads: its changes stay in the preview so the real data is never touched.
    const dirty = PREVIEW ? [] : await db.items.where('dirty').equals(1).toArray();
    if (dirty.length) {
      const rows = dirty.map((r) => ({ id: r.id, household_id: household, kind: r.kind, data: r.data, updated_at: r.updated_at, deleted: !!r.deleted }));
      const { error } = await c.from('items').upsert(rows);
      if (error) throw error;
      await db.transaction('rw', db.items, async () => {
        for (const r of dirty) {
          const cur = await db.items.get(r.id);
          if (cur && cur.updated_at === r.updated_at) await db.items.update(r.id, { dirty: 0 });
        }
      });
    }

    let cursor = device.get('sync-cursor', null);
    for (;;) {
      let q = c.from('items').select('*').eq('household_id', household).order('synced_at').limit(500);
      if (cursor) q = q.gt('synced_at', cursor);
      const { data, error } = await q;
      if (error) throw error;
      if (!data.length) break;
      await db.transaction('rw', db.items, async () => {
        for (const r of data) {
          const cur = await db.items.get(r.id);
          if (!cur || r.updated_at > cur.updated_at) {
            await db.items.put({ id: r.id, kind: r.kind, data: r.data, updated_at: r.updated_at, deleted: r.deleted ? 1 : 0, dirty: 0 });
          }
        }
      });
      cursor = data[data.length - 1].synced_at;
      device.set('sync-cursor', cursor);
      if (data.length < 500) break;
    }
    window.dispatchEvent(new Event('le-synced'));
    setStatus({ state: 'ok', message: (PREVIEW ? 'Preview: read your real data at ' : 'Synced ') + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.' });
  } catch (e) {
    setStatus({ state: 'error', message: 'Sync problem: ' + (e.message || e) + '. Your changes are still safe on this device.' });
  } finally {
    running = false;
  }
}

let debounce = null;
export function start() {
  if (!getClient()) return;
  syncNow();
  clearInterval(timer);
  timer = setInterval(syncNow, 30000);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => syncNow());
  window.addEventListener('focus', () => syncNow());
  onLocalChange(() => { clearTimeout(debounce); debounce = setTimeout(syncNow, 1500); });
}
