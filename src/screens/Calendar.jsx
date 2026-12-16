import { useState } from 'react';
import { newId, remove, save } from '../db.js';
import { useItems, other, ownerLabel, todayStr, timeRange } from '../store.js';
import { PEOPLE } from '../config.js';
import useTaskActions from './useTaskActions.jsx';
import RepeatPicker from './RepeatPicker.jsx';
import { dayBefore, eventsOn, repeatLabel } from '../repeat.js';

// Old one-word repeats as a rule object, so an end date can be added.
const toObj = (r) => (typeof r === 'object' && r ? r : ({ daily: { unit: 'day', every: 1 }, weekdays: { unit: 'week', every: 1, days: [1, 2, 3, 4, 5] }, weekly: { unit: 'week', every: 1 }, monthly: { unit: 'month', every: 1 } })[r] || { unit: 'week', every: 1 });
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const colorOf = (who) => (who === 'both' ? 'var(--hi)' : PEOPLE[who]?.color || 'var(--accent)');

function mondayOf(offsetWeeks) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offsetWeeks * 7);
  return d;
}

export default function Calendar({ me }) {
  const events = useItems('event');
  const tasks = useItems('task');
  const [week, setWeek] = useState(0);
  const [who, setWho] = useState('all');
  const [sel, setSel] = useState(null);
  const [draft, setDraft] = useState(null);
  const { onOpen, overlays } = useTaskActions(me);

  const start = mondayOf(week);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const today = todayStr();
  const show = (w) => who === 'all' || w === who || w === 'both';
  const [ed, setEd] = useState(null);
  const selected = sel && ed && ed.id === sel ? ed : null;
  const [occ, setOcc] = useState(null); // which day of a repeating event was clicked
  const [scope, setScope] = useState('this'); // for a repeating event: 'this' day, 'following', or 'all'
  const pick = (e) => { setDraft(null); setSel(e.id); setScope('this'); setOcc(e.series ? e.date : null); const { series, ...rest } = e; setEd(e.series ? { ...rest, date: series } : rest); };

  const openNew = (date) => { setSel(null); setDraft({ title: '', date, time: '', endTime: '', who: me, notes: '' }); };
  const saveDraft = (e) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    save('event', { ...draft, title: draft.title.trim() }).then((row) => pick(row));
  };
  const edit = (changes) => {
    // A repeating event clicked on one of its days: split it first, the way Google Calendar asks "This event / This and following / All events".
    const split = ed.repeat && occ && scope !== 'all' && !(scope === 'following' && occ === ed.date);
    if (!split) { const next = { ...ed, ...changes }; setEd(next); save('event', next, next.id); return; }
    const { id: _id, skip: _skip, ...base } = ed;
    const id = newId();
    let made;
    if (scope === 'this') {
      save('event', { ...ed, skip: [...(ed.skip || []), occ] }, ed.id);
      made = { ...base, repeat: null, date: occ, fromSeries: ed.id, ...changes, id };
    } else {
      // This and following: the old series stops the day before, a new one starts on this day.
      const rest = (ed.skip || []).filter((d) => d > occ);
      const r = typeof ed.repeat === 'object' ? { ...ed.repeat, count: null } : ed.repeat;
      save('event', { ...ed, repeat: { ...toObj(ed.repeat), until: dayBefore(occ), count: null } }, ed.id);
      made = { ...base, repeat: r, skip: rest, date: occ, ...changes, id };
    }
    save('event', made, id);
    setSel(id); setEd(made); setOcc(made.repeat ? occ : null); setScope('all');
  };
  const removeFrom = (from) => { save('event', { ...ed, repeat: { ...toObj(ed.repeat), until: dayBefore(from), count: null } }, ed.id); setSel(null); };

  const form = (val, set, onSubmit, submitLabel) => (
    <form style={{ display: 'flex', flexDirection: 'column', gap: 10 }} onSubmit={onSubmit}>
      <label className="lbl">Title<input className="field" autoFocus={!!onSubmit} value={val.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <div className="row">
        <label className="lbl" style={{ flex: 1 }}>{val.repeat ? 'Starts' : 'Date'}<input type="date" className="field" value={val.date} onChange={(e) => set({ date: e.target.value })} /></label>
      </div>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label className="lbl" style={{ flex: 1 }}>Start time<input type="time" className="field" value={val.time || ''} onChange={(e) => set({ time: e.target.value })} /></label>
        <label className="lbl" style={{ flex: 1 }}>End <span className="sub">(optional)</span><input type="time" className="field" value={val.endTime || ''} onChange={(e) => set({ endTime: e.target.value })} /></label>
        {val.endTime && <button type="button" className="btn ghost small" aria-label="Remove end time" title="Remove end time" onClick={() => set({ endTime: '' })}>✕</button>}
      </div>
      {val.time && val.endTime && val.endTime <= val.time && <div className="sub" style={{ fontSize: 12 }}>The end time is before the start time.</div>}
      <label className="lbl">Who
        <select className="field" value={val.who} onChange={(e) => set({ who: e.target.value })}>
          <option value={me}>Me</option><option value={other(me)}>{PEOPLE[other(me)].name}</option><option value="both">Together</option>
        </select>
      </label>
      <RepeatPicker value={val.repeat} anchor={val.date} label="Repeats" onChange={(r) => set({ repeat: r })} />
      <label className="lbl">Notes<textarea className="field" value={val.notes || ''} onChange={(e) => set({ notes: e.target.value })} /></label>
      {submitLabel && <button className="btn" type="submit">{submitLabel}</button>}
    </form>
  );

  return (
    <>
      <header className="row between" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="sub">{days[0].toLocaleDateString([], { month: 'long', day: 'numeric' })} – {days[6].toLocaleDateString([], { month: 'long', day: 'numeric' })}</div>
          <h1>Calendar</h1>
        </div>
        <div className="row">
          <div className="seg" role="group" aria-label="Show">
            {[['all', 'Everyone'], [me, 'Me'], [other(me), PEOPLE[other(me)].name]].map(([id, l]) => <button key={id} type="button" aria-pressed={who === id} onClick={() => setWho(id)}>{l}</button>)}
          </div>
          <button type="button" className="btn ghost small" aria-label="Previous week" onClick={() => setWeek(week - 1)}>‹</button>
          <button type="button" className="btn ghost small" onClick={() => setWeek(0)}>This week</button>
          <button type="button" className="btn ghost small" aria-label="Next week" onClick={() => setWeek(week + 1)}>›</button>
          <button type="button" className="btn" onClick={() => openNew(week === 0 ? today : iso(days[0]))}>+ New event</button>
        </div>
      </header>
      <div className="row sub" style={{ fontSize: 13 }}>
        <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: PEOPLE[me].color }} />Me</span>
        <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: PEOPLE[other(me)].color }} />{PEOPLE[other(me)].name}</span>
        <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: 'var(--hi)' }} />Together</span>
        <span className="row" style={{ gap: 6 }}><span className="dot" style={{ border: '2px dashed var(--muted)' }} />Task due</span>
        <span>Google Calendar events are copied in each morning by Claude (edit those in Google Calendar).</span>
      </div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
        <div style={{ flex: '999 1 600px', minWidth: 0, overflowX: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(108px, 1fr))', gap: 8, minWidth: 780 }}>
            {days.map((d) => {
              const ds = iso(d);
              const evs = eventsOn(events, ds).filter((e) => show(e.who)).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
              const due = tasks.filter((t) => !t.done && t.due === ds && show(t.owner));
              return (
                <section key={ds} aria-label={d.toDateString()} style={{ minHeight: 440, padding: 8, borderRadius: 'calc(var(--r) + 4px)', display: 'flex', flexDirection: 'column', gap: 6, background: ds === today ? 'color-mix(in srgb, var(--accent) 12%, var(--panel))' : 'var(--panel)', border: '1px solid ' + (ds === today ? 'var(--accent)' : 'var(--border)') }}>
                  <button type="button" onClick={() => openNew(ds)} title="Add an event" style={{ display: 'flex', justifyContent: 'space-between', background: 'none', border: 0, padding: '2px 2px 6px', cursor: 'pointer' }}>
                    <span className="sub">{d.toLocaleDateString([], { weekday: 'short' })}</span>
                    <span className="display" style={{ fontSize: 18 }}>{d.getDate()}</span>
                  </button>
                  {evs.map((e) => (
                    <button key={e.id} type="button" onClick={() => pick(e)} title={e.repeat ? '↻ ' + repeatLabel(e.repeat, e.series) : undefined} style={{ textAlign: 'left', padding: 8, borderRadius: 'var(--r)', border: 0, cursor: 'pointer', fontSize: 13, background: colorOf(e.who), color: 'var(--on-accent)', outline: sel === e.id ? '3px solid var(--text)' : 'none', outlineOffset: 2 }}>
                      {timeRange(e) && <span style={{ display: 'block', fontSize: 12, opacity: 0.85 }}>{timeRange(e)}</span>}
                      <b>{e.repeat && <span aria-label="Repeats">↻ </span>}{e.title}</b>
                    </button>
                  ))}
                  {due.map((t) => (
                    <button key={t.id} type="button" onClick={() => onOpen(t)} style={{ textAlign: 'left', padding: 8, borderRadius: 'var(--r)', cursor: 'pointer', fontSize: 13, background: 'transparent', border: '2px dashed ' + colorOf(t.owner) }}>
                      <span style={{ display: 'block', fontSize: 12 }} className="sub">Task due</span>{t.title}
                    </button>
                  ))}
                </section>
              );
            })}
          </div>
        </div>
        <aside className="card" style={{ flex: '1 1 260px', minWidth: 0 }} aria-label="Event details">
          {draft && <><h2>New event</h2>{form(draft, (c) => setDraft({ ...draft, ...c }), saveDraft, 'Save event')}</>}
          {!draft && selected && (
            <>
              <div className="sub">{ownerLabel(selected.who, me)}{selected.source === 'google' ? ' · from Google Calendar (' + (selected.calendar || 'Google') + '). Changes here stay in the app only.' : ''}</div>
              {selected.repeat && occ && (
                <div className="lbl">Change
                  <div className="seg" role="group" aria-label="Which events to change">
                    {[['this', 'This event'], ['following', 'This and following'], ['all', 'All events']].map(([k, l]) => <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}>{l}</button>)}
                  </div>
                </div>
              )}
              {form(selected.repeat && occ && scope !== 'all' ? { ...selected, date: occ, repeat: scope === 'this' ? null : selected.repeat } : selected, edit)}
              <div className="row" style={{ gap: 8 }}>
                {selected.repeat && occ ? (
                  <>
                    <button type="button" className="btn ghost small" onClick={() => { save('event', { ...selected, skip: [...(selected.skip || []), occ] }, selected.id); setSel(null); }}>Delete this event</button>
                    {occ > selected.date && <button type="button" className="btn ghost small" onClick={() => { if (confirm('Delete "' + selected.title + '" from ' + occ + ' on?')) removeFrom(occ); }}>Delete this and following</button>}
                    <button type="button" className="btn ghost small" onClick={() => { if (confirm('Delete "' + selected.title + '" every time it repeats?')) { remove(selected.id); setSel(null); } }}>Delete all events</button>
                  </>
                ) : (
                  <button type="button" className="btn ghost small" onClick={() => { if (confirm('Delete "' + selected.title + '"' + (selected.repeat ? ' and every time it repeats?' : '?'))) { remove(selected.id); setSel(null); } }}>{selected.repeat ? 'Delete all events' : 'Delete event'}</button>
                )}
              </div>
            </>
          )}
          {!draft && !selected && <div className="sub">Pick an event to see or edit it, or click a day's date to add one. Tasks with a due date show up as dashed boxes.</div>}
        </aside>
      </div>
      {overlays}
    </>
  );
}
