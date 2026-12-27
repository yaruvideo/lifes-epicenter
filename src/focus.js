import { useEffect, useState } from 'react';
import { device } from './db.js';
import { notify } from './reminders.js';

// Focus timer (pomodoro) that plans itself from how much time you have.
// The running timer lives on this device only (device key "focus"), as timestamps,
// so it stays right across pages, reloads and a sleeping tab.

import { NAMES, fmtMin, fmtClock } from './focusplan.js';
export * from './focusplan.js';

// ---- running state ----
// { plan, idx, segEnd (ms), pausedLeft (ms|null), label, taskId, startedAt, workDone (ms), finished, stoppedAt }
const read = () => device.get('focus', null);
const write = (v) => { device.set('focus', v); window.dispatchEvent(new Event('le-focus')); };

let audio = null;
function chime(kind) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'work' ? [523, 659, 784] : kind === 'done' ? [784, 659, 523, 784] : [784, 523];
    notes.forEach((f, i) => {
      const o = audio.createOscillator(); const g = audio.createGain();
      o.frequency.value = f; o.type = 'sine';
      const t = audio.currentTime + i * 0.22;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.55);
    });
  } catch { /* no sound available */ }
}

export function startFocus(plan, { label = '', taskId = null } = {}) {
  // Sound needs a click to unlock; this runs from the Start button.
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { /* fine */ }
  const now = Date.now();
  write({ plan, idx: 0, segEnd: now + plan[0].min * 60000, pausedLeft: null, label, taskId, startedAt: now, workDone: 0, finished: false });
  chime('work');
}

export function pauseFocus() { const f = read(); if (f && !f.finished && f.pausedLeft == null) write({ ...f, pausedLeft: f.segEnd - Date.now() }); }
export function resumeFocus() { const f = read(); if (f && f.pausedLeft != null) write({ ...f, segEnd: Date.now() + f.pausedLeft, pausedLeft: null }); }
export function addFive() {
  const f = read(); if (!f || f.finished) return;
  // The block itself gets 5 minutes longer (so finished focus time stays right); later blocks just start later.
  const plan = f.plan.map((b, i) => (i === f.idx ? { ...b, min: b.min + 5 } : b));
  write(f.pausedLeft != null ? { ...f, plan, pausedLeft: f.pausedLeft + 300000 } : { ...f, plan, segEnd: f.segEnd + 300000 });
}
export function skipSegment() {
  const f = read(); if (!f || f.finished) return;
  const now = Date.now();
  const left = f.pausedLeft != null ? f.pausedLeft : Math.max(0, f.segEnd - now);
  // A skipped focus block only counts the minutes you actually did.
  const workDone = f.plan[f.idx].type === 'work' ? f.workDone - left : f.workDone;
  write(advance({ ...f, segEnd: now, pausedLeft: null, workDone }, now, true));
}
export function stopFocus() {
  const f = read(); if (!f || f.finished) return;
  const now = Date.now();
  let workDone = f.workDone;
  const b = f.plan[f.idx];
  if (b.type === 'work') workDone += b.min * 60000 - (f.pausedLeft != null ? f.pausedLeft : Math.max(0, f.segEnd - now));
  write({ ...f, workDone, finished: true, stoppedAt: now, stoppedEarly: true });
}
export function clearFocus() { write(null); }

// Moves past every block whose time is up and counts finished focus time. Plays/notifies once, for where it lands.
function advance(f, now, announce) {
  let { idx, segEnd, workDone } = f;
  let moved = false;
  while (now >= segEnd && idx < f.plan.length) {
    const b = f.plan[idx];
    if (b.type === 'work') workDone += b.min * 60000;
    idx += 1; moved = true;
    if (idx < f.plan.length) segEnd += f.plan[idx].min * 60000;
  }
  if (!moved) return f;
  const next = { ...f, idx, segEnd, workDone };
  if (idx >= f.plan.length) { next.finished = true; next.stoppedAt = now; next.idx = f.plan.length - 1; }
  if (announce) {
    if (next.finished) {
      chime('done');
      notify('Focus time is over', 'You finished ' + fmtMin(Math.round(workDone / 60000)) + ' of focus' + (f.label ? ' on ' + f.label : '') + '. Nice work.', 'focus');
    } else {
      const b = f.plan[idx];
      chime(b.type);
      const left = f.plan.slice(idx).filter((x) => x.type === 'work').length;
      notify(b.type === 'work' ? 'Back to it: ' + b.min + ' min focus' : NAMES[b.type] + ': ' + b.min + ' min',
        b.type === 'work' ? (f.label ? f.label + ' · ' : '') + left + ' session' + (left === 1 ? '' : 's') + ' left' : 'Stand up, stretch, get some water.', 'focus');
    }
  }
  return next;
}

// Called every second from App: moves the timer along and keeps the window title showing the time left.
let ticker = null;
const baseTitle = document.title;
export function startFocusTicker() {
  clearInterval(ticker);
  const run = () => {
    const f = read();
    if (!f || f.finished || f.pausedLeft != null) { document.title = f && !f.finished ? '⏸ ' + baseTitle : baseTitle; return; }
    const now = Date.now();
    if (now >= f.segEnd) {
      write(advance(f, now, true));
    } else {
      document.title = fmtClock(f.segEnd - now) + ' ' + (f.plan[f.idx].type === 'work' ? 'Focus' : 'Break') + ' · ' + baseTitle;
    }
  };
  run();
  ticker = setInterval(run, 1000);
  return () => { clearInterval(ticker); document.title = baseTitle; };
}

// For screens: the current timer, re-rendered every second while it runs.
export function useFocus() {
  const [f, setF] = useState(read);
  const [, setTick] = useState(0);
  useEffect(() => {
    const h = () => setF(read());
    window.addEventListener('le-focus', h);
    window.addEventListener('storage', h);
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => { window.removeEventListener('le-focus', h); window.removeEventListener('storage', h); clearInterval(t); };
  }, []);
  return f;
}
