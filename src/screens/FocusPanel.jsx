import { useMemo, useState } from 'react';
import { device, save } from '../db.js';
import { useItems } from '../store.js';
import { isThisWeek } from '../tasks.js';
import {
  STYLES, NAMES, planFor, describe, fmtMin, fmtClock, useFocus,
  startFocus, pauseFocus, resumeFocus, addFive, skipSegment, stopFocus, clearFocus
} from '../focus.js';

// Focus timer: the top card of the Hub (right-hand column), above This week's tasks. Collapsed it's one line
// (showing the time left while it runs); open, you say how long you have (or until when) and it works out
// the sessions and breaks for you.
const QUICK = [30, 45, 60, 90, 120, 180];
const pad = (n) => String(n).padStart(2, '0');
const clockOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function Strip({ plan, idx = -1, frac = 0 }) {
  return (
    <div className="fstrip" aria-hidden="true">
      {plan.map((b, i) => (
        <span key={i} className={'fseg ' + b.type + (i < idx ? ' past' : '') + (i === idx ? ' cur' : '')} style={{ flexGrow: b.min }}>
          {i === idx && <span className="fprog" style={{ width: Math.round(frac * 100) + '%' }} />}
        </span>
      ))}
    </div>
  );
}

function Setup() {
  const tasks = useItems('task');
  const [mode, setMode] = useState(() => device.get('focus-mode', 'for'));
  const [mins, setMins] = useState(() => device.get('focus-mins', 60));
  // Default "until": an hour from now, rounded up to the next half hour.
  const [until, setUntil] = useState(() => { const d = new Date(Math.ceil((Date.now() + 3600000) / 1800000) * 1800000); return pad(d.getHours()) + ':' + pad(d.getMinutes()); });
  const [style, setStyle] = useState(() => device.get('focus-style', 'classic'));
  const [shift, setShift] = useState(0);
  const [label, setLabel] = useState('');
  const options = useMemo(() => tasks.filter((t) => !t.done && isThisWeek(t)).map((t) => t.title).filter(Boolean).slice(0, 40), [tasks]);

  let total = mins;
  if (mode === 'until' && until) {
    const [h, m] = until.split(':').map(Number);
    const end = new Date(); end.setHours(h, m, 0, 0);
    if (end < Date.now()) end.setDate(end.getDate() + 1);
    total = Math.floor((end - Date.now()) / 60000);
  }
  const plan = planFor(total, style, shift);
  const works = plan.filter((b) => b.type === 'work').length;
  const pick = (fn) => (v) => { fn(v); setShift(0); };

  const start = () => {
    device.set('focus-mode', mode); device.set('focus-mins', mins); device.set('focus-style', style);
    const t = tasks.find((x) => x.title === label.trim() && !x.done);
    startFocus(plan, { label: label.trim(), taskId: t?.id || null });
    setShift(0);
  };

  return (
    <div className="fbody">
      <div className="seg fseg2" role="group" aria-label="How do you want to set the time">
        <button type="button" aria-pressed={mode === 'for'} onClick={() => pick(setMode)('for')}>I have…</button>
        <button type="button" aria-pressed={mode === 'until'} onClick={() => pick(setMode)('until')}>Until…</button>
      </div>
      {mode === 'for' ? (
        <>
          <div className="fquick" role="group" aria-label="Time you have">
            {QUICK.map((m) => <button key={m} type="button" className="fchip" aria-pressed={mins === m} onClick={() => pick(setMins)(m)}>{fmtMin(m)}</button>)}
          </div>
          <label className="lbl">Or minutes
            <input className="field" type="number" min="5" max="720" step="5" value={mins} onChange={(e) => pick(setMins)(Math.max(0, Math.min(720, Number(e.target.value) || 0)))} />
          </label>
        </>
      ) : (
        <label className="lbl">Stop working at
          <input className="field" type="time" value={until} onChange={(e) => pick(setUntil)(e.target.value)} />
        </label>
      )}
      <div className="lbl">Rhythm
        <div className="fquick" role="group" aria-label="Rhythm">
          {Object.entries(STYLES).map(([id, s]) => <button key={id} type="button" className="fchip" aria-pressed={style === id} title={s.hint} onClick={() => pick(setStyle)(id)}>{s.label}</button>)}
        </div>
      </div>
      <label className="lbl">Working on (optional)
        <input className="field" list="focus-tasks" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Pick a task or type" />
        <datalist id="focus-tasks">{options.map((o) => <option key={o} value={o} />)}</datalist>
      </label>
      {plan.length ? (
        <div className="fplan" aria-live="polite">
          <Strip plan={plan} />
          <div className="ftext">{describe(plan)} <span className="sub">Done at {clockOf(Date.now() + total * 60000)}.</span></div>
          {total > 25 && (
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className="btn ghost tiny" disabled={works <= 1} onClick={() => setShift(shift - 1)}>Fewer, longer</button>
              <button type="button" className="btn ghost tiny" onClick={() => setShift(shift + 1)} disabled={planFor(total, style, shift + 1).filter((b) => b.type === 'work').length === works}>More, shorter</button>
            </div>
          )}
          <button type="button" className="btn small" onClick={start}>Start focusing</button>
        </div>
      ) : <div className="sub">Pick how much time you have.</div>}
    </div>
  );
}

function Running({ f }) {
  const b = f.plan[f.idx];
  const left = f.pausedLeft != null ? f.pausedLeft : f.segEnd - Date.now();
  const frac = 1 - left / (b.min * 60000);
  const works = f.plan.filter((x) => x.type === 'work');
  const n = f.plan.slice(0, f.idx + 1).filter((x) => x.type === 'work').length;
  const restMs = left + f.plan.slice(f.idx + 1).reduce((a, x) => a + x.min * 60000, 0);
  const paused = f.pausedLeft != null;
  return (
    <div className="fbody">
      <div className={'frun ' + b.type}>
        <div className="fname">{NAMES[b.type]}{b.type === 'work' ? ' · ' + n + ' of ' + works.length : ''}{paused ? ' · paused' : ''}</div>
        <div className="fclock" role="timer" aria-label={NAMES[b.type] + ', ' + fmtClock(left) + ' left'}>{fmtClock(left)}</div>
        {f.label && <div className="sub ftext">{f.label}</div>}
      </div>
      <Strip plan={f.plan} idx={f.idx} frac={Math.max(0, Math.min(1, frac))} />
      <div className="sub ftext">All done at {clockOf(Date.now() + restMs)}</div>
      <div className="fctl">
        {paused
          ? <button type="button" className="btn small" onClick={resumeFocus}>Resume</button>
          : <button type="button" className="btn small" onClick={pauseFocus}>Pause</button>}
        <button type="button" className="btn ghost small" onClick={addFive} title="Add 5 minutes to this block">+5 min</button>
        <button type="button" className="btn ghost small" onClick={skipSegment} title={b.type === 'work' ? 'Start the break now' : 'End the break now'}>Skip</button>
        <button type="button" className="btn ghost small" onClick={() => confirm('Stop the focus timer?') && stopFocus()}>Stop</button>
      </div>
    </div>
  );
}

function Finished({ f, me }) {
  const [note, setNote] = useState('');
  const mins = Math.round(f.workDone / 60000);
  const sessions = f.plan.slice(0, f.idx + 1).filter((x) => x.type === 'work').length;
  const log = () => {
    save('journal', { type: 'focus', minutes: mins, sessions, title: f.label || '', taskId: f.taskId || null, text: note.trim(), by: me, at: Date.now() });
    clearFocus();
  };
  return (
    <div className="fbody">
      <div className="frun work">
        <div className="fname">{f.stoppedEarly ? 'Stopped' : 'All done'}</div>
        <div className="fclock">{fmtMin(mins)}</div>
        <div className="sub ftext">of focus{f.label ? ' on ' + f.label : ''}</div>
      </div>
      {mins > 0 && <textarea className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="How did it go? (optional)" aria-label="Note about this focus time" style={{ minHeight: 60 }} />}
      <div className="fctl">
        {mins > 0 && <button type="button" className="btn small" onClick={log}>Save to Journal</button>}
        <button type="button" className="btn ghost small" onClick={clearFocus}>{mins > 0 ? 'Skip' : 'Close'}</button>
      </div>
    </div>
  );
}

export default function FocusPanel({ me }) {
  const f = useFocus();
  const [open, setOpenState] = useState(() => device.get('focus-open', false));
  const setOpen = (v) => { device.set('focus-open', v); setOpenState(v); };
  const running = f && !f.finished;
  const b = running ? f.plan[f.idx] : null;
  const left = running ? (f.pausedLeft != null ? f.pausedLeft : f.segEnd - Date.now()) : 0;
  return (
    <section className={'hubcard focus' + (running ? ' running ' + b.type : '')} aria-label="Focus timer">
      <button type="button" className="fhead" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
        <h3 style={{ flex: 1 }}>{running ? (b.type === 'work' ? 'Focusing' : NAMES[b.type]) : f?.finished ? 'Focus done' : 'Focus timer'}</h3>
        {running && <span className="ftime">{f.pausedLeft != null ? '⏸ ' : ''}{fmtClock(left)}</span>}
      </button>
      {open && (running ? <Running f={f} /> : f?.finished ? <Finished f={f} me={me} /> : <Setup />)}
    </section>
  );
}
