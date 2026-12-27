// Pure planning helpers for the focus timer (no browser or React), so they're easy to test.

// Base rhythm for each style; the planner stretches or shrinks it to fill your time exactly.
export const STYLES = {
  light: { label: 'Short bursts', work: 15, short: 3, long: 10, every: 4, hint: 'Easier to start, more breaks' },
  classic: { label: 'Classic', work: 25, short: 5, long: 15, every: 4, hint: 'The standard pomodoro rhythm' },
  deep: { label: 'Deep focus', work: 50, short: 10, long: 20, every: 3, hint: 'Fewer, longer stretches' }
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// How long n work sessions take in this style, with breaks only between them (the plan ends on work, not a break).
const longsIn = (n, s) => Math.floor((n - 1) / s.every);
const baseTotal = (n, s) => n * s.work + (n - 1 - longsIn(n, s)) * s.short + longsIn(n, s) * s.long;

// Picks how many sessions fit best (closest to the style's own lengths), then scales every block so the
// plan ends exactly when your time is up. shift = -1 for fewer, longer sessions; +1 for more, shorter ones.
export function planFor(total, styleId = 'classic', shift = 0) {
  const s = STYLES[styleId] || STYLES.classic;
  total = Math.round(total);
  if (total < 1) return [];
  if (total <= Math.max(20, s.work + s.short)) return [{ type: 'work', min: total }];
  let best = 1;
  for (let n = 1; n <= 40; n++) {
    if (Math.abs(Math.log(total / baseTotal(n, s))) < Math.abs(Math.log(total / baseTotal(best, s)))) best = n;
  }
  let n = Math.max(1, best + shift);
  // Don't let a shift make sessions silly (under 10 minutes of work).
  while (n > 1 && total / baseTotal(n, s) * s.work < 10) n--;
  const k = total / baseTotal(n, s);
  const shortB = clamp(Math.round(s.short * k), 2, 15);
  const longB = clamp(Math.round(s.long * k), 8, 30);
  const blocks = [];
  for (let i = 0; i < n; i++) {
    blocks.push({ type: 'work', min: 0 });
    if (i < n - 1) blocks.push((i + 1) % s.every === 0 ? { type: 'long', min: longB } : { type: 'short', min: shortB });
  }
  // Whatever time the breaks don't use is shared out evenly between the work sessions.
  const workLeft = total - blocks.reduce((a, b) => a + b.min, 0);
  const works = blocks.filter((b) => b.type === 'work');
  works.forEach((b, i) => { b.min = Math.floor(workLeft / n) + (i < workLeft % n ? 1 : 0); });
  return blocks;
}

export const NAMES = { work: 'Focus', short: 'Short break', long: 'Long break' };

export function describe(plan) {
  const works = plan.filter((b) => b.type === 'work');
  if (!works.length) return '';
  if (works.length === 1) return 'One ' + works[0].min + '-minute focus session, no breaks.';
  const lens = [...new Set(works.map((b) => b.min))];
  const shorts = plan.filter((b) => b.type === 'short');
  const longs = plan.filter((b) => b.type === 'long');
  let t = works.length + ' focus sessions of ' + (lens.length > 1 ? Math.min(...lens) + '–' + Math.max(...lens) : lens[0]) + ' min';
  if (shorts.length) t += ', ' + shorts[0].min + '-min breaks';
  if (longs.length) t += longs.length === 1 ? ', one ' + longs[0].min + '-min long break' : ', ' + longs.length + ' long breaks of ' + longs[0].min + ' min';
  return t + '.';
}

export const fmtMin = (m) => (m >= 60 ? Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '') : m + 'm');
export const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// Reads a typed time: "3:30 pm", "3pm", "3:30p", "330 PM", "15:30", "1530", "0900" (military).
// Without AM/PM, an hour of 13–23 (or a leading zero, like 0930) is 24-hour time; a plain 1–12
// means whichever of AM/PM comes next. Returns the end as a Date after `now`, or null if it can't tell.
export function parseUntil(text, now = new Date()) {
  const t = String(text || '').trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
  const m = t.match(/^(\d{1,2})(?::?(\d{2}))?\s*(am?|pm?)?$/) || t.match(/^(\d)(\d{2})\s*(am?|pm?)?$/);
  if (!m) return null;
  let h = Number(m[1]); const min = m[2] ? Number(m[2]) : 0; const ap = m[3] ? m[3][0] : '';
  if (min > 59) return null;
  const at = (hh) => { const d = new Date(now); d.setHours(hh, min, 0, 0); if (d <= now) d.setDate(d.getDate() + 1); return d; };
  if (ap) {
    if (h < 1 || h > 12) return null;
    return at((h % 12) + (ap === 'p' ? 12 : 0));
  }
  if (h > 23) return null;
  if (h === 0 || h >= 13 || m[1].length === 2 && m[1][0] === '0') return at(h);
  // 1–12 with no AM/PM: the sooner of the two.
  const a = at(h % 12), p = at((h % 12) + 12);
  return a < p ? a : p;
}
