import { useState } from 'react';
import { useItems, other, todayStr, timeRange } from '../store.js';
import { save, patch } from '../db.js';
import { isThisWeek, isBlocked, isWaiting, weekEnd, syncStep } from '../tasks.js';
import { PEOPLE } from '../config.js';
import { goalsFor, logMed, medLogId, totals } from '../health.js';
import { TYPES, nextUp, progressText } from '../media.js';
import useTaskActions from './useTaskActions.jsx';
import OrderEditor from './OrderEditor.jsx';
import { eventsOn, eventsBetween } from '../repeat.js';
import FocusPanel from './FocusPanel.jsx';
import { useFocus, fmtClock } from '../focus.js';

// The hub: a column of small "keep an eye on it" cards on the right of every page (wide windows only).
// Which cards show, and their order, is saved per person in prefs-<me>.hub as [{id, hidden}].
export const WIDGETS = [
  ['focus', 'Focus timer'],
  ['week', "This week's tasks"],
  ['schedule', "Today's schedule"],
  ['macros', 'Macros today'],
  ['meds', 'Meds due'],
  ['media', 'Currently into'],
  ['upcoming', 'Coming up']
];

const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const shortDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); };

export function hubOrder(prefs) {
  const saved = (prefs.hub || []).filter((w) => WIDGETS.some(([id]) => id === w.id));
  const out = [...saved];
  // A card added in a later update slots in at its default spot (e.g. Focus timer at the top), not the bottom.
  WIDGETS.forEach(([id], i) => { if (!out.some((w) => w.id === id)) out.splice(Math.min(i, out.length), 0, { id, hidden: false }); });
  return out.map((w) => ({ ...w, name: WIDGETS.find(([id]) => id === w.id)[1] }));
}

function Card({ title, link, linkLabel, children }) {
  return (
    <section className="hubcard" aria-label={title}>
      <div className="row between"><h3>{title}</h3>{link && <a href={link} className="sub">{linkLabel || 'Open'} →</a>}</div>
      {children}
    </section>
  );
}

function Week({ me, prefs, setPrefs }) {
  const tasks = useItems('task');
  const { onCheck, onOpen, overlays } = useTaskActions(me);
  const day0 = todayStr();
  const start = new Date().setHours(0, 0, 0, 0);
  const dueOf = (t) => t.due || (t.myDay ? day0 : '');
  // Every task for this week (same rule as the Tasks "This Week" list), finished-today ones stay ticked until tomorrow.
  const list = tasks
    .filter((t) => isThisWeek(t) && !isWaiting(t) && (t.done ? t.doneAt > start : !isBlocked(t, tasks)))
    .filter((t) => t.owner === me || t.owner === 'both')
    .sort((a, b) => (dueOf(a) || '9').localeCompare(dueOf(b) || '9') || a.done - b.done || (a.title || '').localeCompare(b.title || ''));
  const open = list.filter((t) => !t.done);
  // One collapsible heading per day: Overdue, Today, each later day to Sunday, then "Sometime this week" (no date).
  const keyOf = (t) => { const d = dueOf(t); return !d ? 'later' : d < day0 ? 'overdue' : d; };
  const groups = [];
  for (const t of list) {
    const k = keyOf(t);
    if (!groups.length || groups[groups.length - 1].key !== k) groups.push({ key: k, items: [] });
    groups[groups.length - 1].items.push(t);
  }
  // Drag a task (⋮⋮ handle) onto another day to change its due date. While dragging, every day left this week
  // shows as a drop zone, even empty ones. "Sometime this week" clears the date but keeps it in This Week.
  const [drag, setDrag] = useState(null);
  const days = [];
  for (let d = new Date(); ; d.setDate(d.getDate() + 1)) { const k = dayStr(d); if (k > weekEnd()) break; days.push(k); }
  const shownGroups = !drag ? groups : [
    ...groups.filter((g) => g.key === 'overdue'),
    ...days.map((k) => groups.find((g) => g.key === k) || { key: k, items: [] }),
    groups.find((g) => g.key === 'later') || { key: 'later', items: [] }
  ];
  const moveTo = (t, k) => {
    if (k === keyOf(t) || k === 'overdue') return;
    const changes = k === 'later' ? { due: null, myDay: false, thisWeek: weekEnd() } : { due: k, myDay: false };
    patch(t.id, changes);
    if (t.stepRef) syncStep(t, { due: changes.due });
  };
  const dragHandle = (t) => (
    <span className="draghandle" aria-hidden="true" title="Drag to another day"
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id: t.id, over: keyOf(t) }); }}
      onPointerMove={(e) => { if (!drag) return; const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-day-key]'); if (el && el.dataset.dayKey !== drag.over) setDrag({ ...drag, over: el.dataset.dayKey }); }}
      onPointerUp={() => { if (drag) moveTo(t, drag.over); setDrag(null); }}
      onPointerCancel={() => setDrag(null)}>⋮⋮</span>
  );
  const label = (k) => k === 'later' ? 'Sometime this week' : k === 'overdue' ? 'Overdue' : k === day0 ? 'Today · ' + shortDay(k) : shortDay(k);
  // Folded headings are saved per person (prefs.hubFolded); old dates drop off as the week moves on.
  const folded = new Set(prefs.hubFolded || []);
  const toggle = (k) => {
    const next = new Set([...folded].filter((x) => x === 'overdue' || x === 'later' || x >= day0));
    if (next.has(k)) next.delete(k); else next.add(k);
    setPrefs({ hubFolded: [...next] });
  };
  return (
    <Card title="This week's tasks" link="#/tasks" linkLabel="Tasks">
      <div className="sub" style={{ fontSize: 13 }}>{open.length} to do · {list.length - open.length} done today</div>
      {shownGroups.map((g) => {
        const isOpen = !folded.has(g.key);
        const left = g.items.filter((t) => !t.done).length;
        const target = drag && drag.over === g.key && g.key !== 'overdue';
        return (
          <div key={g.key} className={'hubgroup' + (target ? ' dropon' : '')} data-day-key={g.key}>
            <button type="button" className={'hubdayhead' + (g.key === 'overdue' ? ' late' : g.key === day0 ? ' now' : '')} aria-expanded={isOpen} onClick={() => toggle(g.key)}>
              <span className="caret" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
              <span style={{ flex: 1 }}>{label(g.key)}</span>
              <span className="hubcount">{!g.items.length ? 'nothing yet' : left ? left + ' left' : 'all done'}</span>
            </button>
            {isOpen && g.items.map((t) => (
              <div key={t.id} className={'hubrow' + (t.done ? ' isdone' : '') + (drag?.id === t.id ? ' dragging' : '')}>
                {!t.done && dragHandle(t)}
                <button type="button" className={'check small' + (t.done ? ' done' : '')} aria-label={(t.done ? 'Mark not done: ' : 'Complete: ') + t.title} onClick={() => onCheck(t)}>{t.done ? '✓' : ''}</button>
                <button type="button" className="linkish hubtitle" onClick={() => onOpen(t)}>{t.title}</button>
              </div>
            ))}
          </div>
        );
      })}
      {!list.length && <div className="empty">Nothing due this week.</div>}
      {overlays}
    </Card>
  );
}

function Schedule({ me }) {
  const events = useItems('event');
  const day = todayStr();
  const now = pad(new Date().getHours()) + ':' + pad(new Date().getMinutes());
  const list = eventsOn(events, day).filter((e) => (e.who === me || e.who === 'both' || !e.who)).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  return (
    <Card title="Today's schedule" link="#/calendar" linkLabel="Calendar">
      {list.length ? list.map((e) => {
        const past = e.time && (e.endTime || e.time) < now;
        const live = e.time && e.time <= now && e.endTime && e.endTime > now;
        return (
          <div key={e.id} className={'hubrow' + (past ? ' isdone' : '') + (live ? ' live' : '')}>
            <span className="hubtime">{timeRange(e) || 'All day'}</span>
            <span className="hubtitle">{e.title}</span>
            {live && <span className="hubwhen now">Now</span>}
          </div>
        );
      }) : <div className="empty">Nothing on the calendar today.</div>}
    </Card>
  );
}

function Macros({ me }) {
  const meals = useItems('meal');
  const goalsAll = useItems('goals');
  const weights = useItems('weight');
  const bar = (label, v, goal, color) => (
    <div className="hubbar" key={label}>
      <span>{label}</span>
      <div className="track"><div style={{ width: Math.min(100, goal ? Math.round((v / goal) * 100) : 0) + '%', background: color }} /></div>
      <span className="sub">{Math.round(v)}/{goal}</span>
    </div>
  );
  return (
    <Card title="Macros today" link="#/health" linkLabel="Log a meal">
      {[me, other(me)].map((p) => {
        const g = goalsFor(p, goalsAll, weights);
        const t = totals(meals.filter((m) => m.person === p && m.date === todayStr()));
        const c = PEOPLE[p].color;
        return (
          <div key={p} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <b style={{ fontSize: 14, color: c }}>{p === me ? 'Me' : PEOPLE[p].name}</b>
            {bar('Cal', t.calories, g.calories, c)}
            {bar('Protein', t.protein, g.protein, c)}
            {bar('Carbs', t.carbs, g.carbs, c)}
            {bar('Fat', t.fat, g.fat, c)}
          </div>
        );
      })}
    </Card>
  );
}

function Meds({ me }) {
  const meds = useItems('med');
  const logs = useItems('medlog');
  const logged = new Set(logs.map((l) => l.id));
  const due = meds.filter((m) => m.active !== false && !logged.has(medLogId(m.id, todayStr()))).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  return (
    <Card title="Meds due" link="#/health" linkLabel="Health">
      {due.length ? due.map((m) => (
        <div key={m.id} className="hubrow">
          <span className="dot" style={{ background: PEOPLE[m.person]?.color, borderRadius: '50%' }} />
          <span className="hubtitle">{m.name}<span className="sub" style={{ display: 'block', fontSize: 12 }}>{(m.person === me ? 'Me' : PEOPLE[m.person]?.name) + (m.time ? ' · ' + m.time : '')}</span></span>
          {m.canSkip && <button type="button" className="btn ghost tiny" onClick={() => logMed(m, 'skipped', me)}>Skip</button>}
          <button type="button" className="btn tiny" onClick={() => logMed(m, 'taken', me)}>Taken</button>
        </div>
      )) : <div className="sub">All meds handled for today.</div>}
    </Card>
  );
}

const PAGE_OF = { game: '#/games', show: '#/shows', movie: '#/shows' };
function Media() {
  const items = useItems('media');
  const active = items.filter((m) => m.status === 'active').sort((a, b) => (b.touched || 0) - (a.touched || 0));
  const bump = (m) => {
    if (m.type === 'show') { const n = nextUp(m); if (n) save('media', { ...m, touched: Date.now(), parts: m.parts.map((p, i) => (i === n.index ? { ...p, watched: n.ep } : p)) }, m.id); }
    else save('media', { ...m, progress: (m.progress || 0) + 1, touched: Date.now() }, m.id);
  };
  const groups = ['Playing', 'Reading', 'Watching'].map((verb) => [verb, active.filter((m) => TYPES[m.type]?.active === verb).slice(0, 3)]).filter(([, l]) => l.length);
  return (
    <Card title="Currently into">
      {groups.length ? groups.map(([verb, list]) => (
        <div key={verb} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="hubhead">{verb}</div>
          {list.map((m) => (
            <div key={m.id} className="hubrow">
              {m.image ? <img src={m.image} alt="" className="hubthumb" /> : <span className="hubthumb" aria-hidden="true">{m.title[0]}</span>}
              <a href={PAGE_OF[m.type] || '#/books'} className="hubtitle" style={{ color: 'inherit', textDecoration: 'none' }}>{m.title}<span className="sub" style={{ display: 'block', fontSize: 12 }}>{progressText(m)}</span></a>
              {m.type !== 'game' && m.type !== 'movie' && <button type="button" className="btn ghost tiny" aria-label={'Add one to ' + m.title} onClick={() => bump(m)}>+1</button>}
            </div>
          ))}
        </div>
      )) : <div className="empty">Nothing in progress. Mark a game, book or show as in progress in the Library.</div>}
    </Card>
  );
}

function Upcoming({ me }) {
  const events = useItems('event');
  const t = new Date(); const from = dayStr(new Date(t.getTime() + 864e5)); const to = dayStr(new Date(t.getTime() + 7 * 864e5));
  const list = eventsBetween(events, from, to).filter((e) => (e.who === me || e.who === 'both' || !e.who))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '')).slice(0, 8);
  return (
    <Card title="Coming up" link="#/calendar" linkLabel="Calendar">
      {list.length ? list.map((e) => (
        <div key={e.id + e.date} className="hubrow">
          <span className="hubtime">{shortDay(e.date).split(',')[0]}<span style={{ display: 'block' }}>{e.time || 'All day'}</span></span>
          <span className="hubtitle">{e.title}</span>
        </div>
      )) : <div className="empty">Nothing on the calendar in the next week.</div>}
    </Card>
  );
}

const RENDER = { focus: FocusPanel, week: Week, schedule: Schedule, macros: Macros, meds: Meds, media: Media, upcoming: Upcoming };

export default function Hub({ me, asPage = false }) {
  const prefs = useItems('prefs').find((p) => p.id === 'prefs-' + me) || {};
  const [editing, setEditing] = useState(false);
  const order = hubOrder(prefs);
  const setPrefs = (changes) => save('prefs', { ...prefs, ...changes }, 'prefs-' + me);
  const focus = useFocus();
  if (prefs.hubOpen === false && !asPage) {
    // With the hub tucked away, a running focus timer still shows its time on the tab.
    const ft = focus && !focus.finished ? (focus.pausedLeft != null ? '⏸ ' + fmtClock(focus.pausedLeft) : fmtClock(focus.segEnd - Date.now())) : '';
    return <aside className="hub closed" aria-label="Hub"><button type="button" className="hubopen" onClick={() => setPrefs({ hubOpen: true })} aria-label="Show the hub">‹ Hub{ft && <span className="ftime" style={{ display: 'block' }}>⏱ {ft}</span>}</button></aside>;
  }
  const shown = order.filter((w) => !w.hidden);
  return (
    <aside className={asPage ? 'hubpage' : 'hub'} aria-label="Hub">
      <div className="row between" style={{ flexWrap: 'nowrap' }}>
        {asPage ? <h1>Hub</h1> : <h2 style={{ fontSize: 16 }}>Hub</h2>}
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn ghost tiny" onClick={() => setEditing(!editing)} aria-expanded={editing}>Customize</button>
          {!asPage && <button type="button" className="btn ghost tiny" onClick={() => setPrefs({ hubOpen: false })} aria-label="Hide the hub">›</button>}
        </div>
      </div>
      {editing && (
        <OrderEditor title="Hub cards" hint="Drag to reorder. Untick to hide a card." items={order} hide
          onChange={(next) => setPrefs({ hub: next.map(({ id, hidden }) => ({ id, hidden: !!hidden })) })} onDone={() => setEditing(false)} />
      )}
      {shown.map((w) => { const C = RENDER[w.id]; return <C key={w.id} me={me} prefs={prefs} setPrefs={setPrefs} />; })}
      {!shown.length && <div className="empty">All hub cards are hidden. Press Customize to bring some back.</div>}
    </aside>
  );
}
