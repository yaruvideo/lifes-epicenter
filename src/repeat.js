// Repeat rules for tasks and calendar events, in the style of Google Calendar.
// Older items store a single word ('daily', 'weekdays', 'weekly', 'monthly'). New ones store
// { unit: 'day' | 'week' | 'month' | 'year', every: 1, days: [0-6], until: 'YYYY-MM-DD' | null }
// where days (weeks only) are 0 = Sunday ... 6 = Saturday, and until is an optional last date.
// count (optional) ends it after that many times; tasks track which time they're on in `round`.
// Months can also go by weekday: { unit: 'month', monthBy: 'weekday', nth: 1-4 or -1 (last), wday: 0-6 }, e.g. "the 3rd Tuesday".
import { todayStr } from './store.js';

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first, like the rest of the app
const WEEKDAYS = [1, 2, 3, 4, 5];

const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const parse = (s) => new Date((s || todayStr()) + 'T12:00:00');
const rank = (day) => (day + 6) % 7; // Monday = 0 ... Sunday = 6
const mondayOf = (d) => { const m = new Date(d); m.setDate(m.getDate() - rank(m.getDay())); return m; };
const daysBetween = (a, b) => Math.round((b - a) / 864e5);
const sameDays = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// Turns whatever is stored into a full rule (or null). `anchor` is the due/start date, used for "weekly" with no days picked.
export function toRule(r, anchor) {
  if (!r) return null;
  const anchorDay = parse(anchor).getDay();
  if (typeof r === 'string') {
    if (r === 'daily') return { unit: 'day', every: 1, days: [], until: null };
    if (r === 'weekdays') return { unit: 'week', every: 1, days: [...WEEKDAYS], until: null };
    if (r === 'weekly') return { unit: 'week', every: 1, days: [anchorDay], until: null };
    if (r === 'monthly') return { unit: 'month', every: 1, days: [], until: null };
    if (r === 'yearly') return { unit: 'year', every: 1, days: [], until: null };
    return null;
  }
  const unit = ['day', 'week', 'month', 'year'].includes(r.unit) ? r.unit : 'week';
  const days = unit === 'week' ? ((r.days || []).length ? [...new Set(r.days)].sort((a, b) => rank(a) - rank(b)) : [anchorDay]) : [];
  const rule = { unit, every: Math.max(1, parseInt(r.every, 10) || 1), days, until: r.until || null, count: Math.max(0, parseInt(r.count, 10) || 0) || null };
  if (unit === 'month' && r.monthBy === 'weekday') Object.assign(rule, { monthBy: 'weekday', ...nthOf(anchor), ...(r.wday != null ? { nth: r.nth, wday: r.wday } : {}) });
  return rule;
}

const ORD = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', '-1': 'last' };
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Which "nth weekday" a date is, e.g. 2026-12-16 -> 3rd Wednesday. A 5th one counts as "last".
export function nthOf(date) {
  const d = parse(date);
  const n = Math.ceil(d.getDate() / 7);
  return { nth: n > 4 ? -1 : n, wday: d.getDay() };
}
export const nthLabel = (nth, wday) => 'the ' + ORD[nth] + ' ' + DAY_LONG[wday];
const dayOfMonthLabel = (date) => { const n = parse(date).getDate(); return n + ([, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'); };
export const monthDateLabel = (date) => 'day ' + parse(date).getDate() + ' (the ' + dayOfMonthLabel(date) + ')';
// The date of the nth weekday in a month (nth -1 = last).
function nthWeekday(year, month, nth, wday) {
  if (nth === -1) { const d = new Date(year, month + 1, 0, 12); d.setDate(d.getDate() - ((d.getDay() - wday + 7) % 7)); return d; }
  const d = new Date(year, month, 1, 12); d.setDate(1 + ((wday - d.getDay() + 7) % 7) + 7 * (nth - 1)); return d;
}

// Short label, e.g. "Weekly on Tue, Thu" or "Every 2 weeks on Mon".
export function repeatLabel(r, anchor) {
  const rule = toRule(r, anchor);
  if (!rule) return '';
  const { unit, every, days, until } = rule;
  const names = { day: ['Daily', 'days'], week: ['Weekly', 'weeks'], month: ['Monthly', 'months'], year: ['Yearly', 'years'] }[unit];
  let s;
  if (unit === 'week' && every === 1 && sameDays(days, WEEKDAYS)) s = 'Weekdays';
  else if (unit === 'week' && every === 1 && days.length === 7) s = 'Daily';
  else {
    s = every === 1 ? names[0] : 'Every ' + every + ' ' + names[1];
    if (unit === 'week') s += ' on ' + days.map((d) => DAY_SHORT[d]).join(', ');
    if (rule.monthBy === 'weekday') s += ' on ' + nthLabel(rule.nth, rule.wday);
  }
  if (rule.count) s += ', ' + (rule.count === 1 ? 'once' : rule.count + ' times');
  if (until) s += ' until ' + parse(until).toLocaleDateString([], { month: 'short', day: 'numeric' });
  return s;
}

// The occurrence straight after `from` (a YYYY-MM-DD), or null if the rule has ended.
export function stepAfter(rule, from) {
  const d = parse(from);
  if (rule.unit === 'day') d.setDate(d.getDate() + rule.every);
  else if (rule.unit === 'month' && rule.monthBy === 'weekday') {
    d.setDate(1); d.setMonth(d.getMonth() + rule.every);
    d.setTime(nthWeekday(d.getFullYear(), d.getMonth(), rule.nth, rule.wday).getTime());
  } else if (rule.unit === 'month') {
    const day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + rule.every);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  } else if (rule.unit === 'year') d.setFullYear(d.getFullYear() + rule.every);
  else {
    const later = rule.days.find((x) => rank(x) > rank(d.getDay()));
    if (later !== undefined) d.setDate(d.getDate() + rank(later) - rank(d.getDay()));
    else { const m = mondayOf(d); m.setDate(m.getDate() + 7 * rule.every + rank(rule.days[0])); d.setTime(m.getTime()); }
  }
  const next = iso(d);
  return rule.until && next > rule.until ? null : next;
}

// When a repeating task is finished: the next due date after today (finishing a late one doesn't bring it back today).
// Returns null when the repeat has passed its end date.
export function nextDue(due, repeat) {
  const rule = toRule(repeat, due);
  if (!rule) return null;
  let next = stepAfter(rule, due || todayStr());
  let guard = 0;
  while (next && next <= todayStr() && guard++ < 5000) next = stepAfter(rule, next);
  return next;
}

// Does the rule's pattern land on `date`, counting from `start`? (Ignores end dates.)
function matches(rule, start, date) {
  const a = parse(start), b = parse(date);
  if (rule.unit === 'day') return daysBetween(a, b) % rule.every === 0;
  if (rule.unit === 'week') return rule.days.includes(b.getDay()) && (daysBetween(mondayOf(a), mondayOf(b)) / 7) % rule.every === 0;
  const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
  const lastDay = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
  const dayMatch = b.getDate() === Math.min(a.getDate(), lastDay);
  if (rule.unit === 'month' && rule.monthBy === 'weekday') return months % rule.every === 0 && iso(nthWeekday(b.getFullYear(), b.getMonth(), rule.nth, rule.wday)) === date;
  if (rule.unit === 'month') return dayMatch && months % rule.every === 0;
  return dayMatch && b.getMonth() === a.getMonth() && (months / 12) % rule.every === 0;
}

// The last date of an "after N times" series that starts on `start`.
const lastCache = new Map();
export function lastOf(rule, start) {
  const key = JSON.stringify(rule) + start;
  if (lastCache.has(key)) return lastCache.get(key);
  const open = { ...rule, until: null };
  let d = matches(open, start, start) ? start : stepAfter(open, start);
  for (let i = 1; i < rule.count; i++) d = stepAfter(open, d);
  lastCache.set(key, d);
  return d;
}

// Does a repeating event that starts on `start` happen on `date`? (Both YYYY-MM-DD.)
export function occursOn(repeat, start, date, skip = []) {
  if (!start || date < start || skip.includes(date)) return false;
  const rule = toRule(repeat, start);
  if (!rule) return date === start;
  if (rule.until && date > rule.until) return false;
  if (rule.count && date > lastOf(rule, start)) return false;
  return matches(rule, start, date);
}

// The day before a date, for ending a series just before a given time.
export const dayBefore = (date) => { const d = parse(date); d.setDate(d.getDate() - 1); return iso(d); };

// Every event happening on a day, with repeating ones copied onto that date (`series` keeps the original date).
export function eventsOn(events, date) {
  return events.filter((e) => (e.repeat ? occursOn(e.repeat, e.date, date, e.skip || []) : e.date === date))
    .map((e) => (e.repeat ? { ...e, date, series: e.date } : e));
}

// Events from `from` to `to` (inclusive), one entry per occurrence.
export function eventsBetween(events, from, to) {
  const out = [];
  for (let d = parse(from); iso(d) <= to; d.setDate(d.getDate() + 1)) out.push(...eventsOn(events, iso(d)));
  return out;
}
