import { DAY_SHORT, WEEK_ORDER, nthLabel, nthOf, repeatLabel, toRule } from '../repeat.js';
import { todayStr } from '../store.js';

const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const UNITS = [['day', 'day', 'days'], ['week', 'week', 'weeks'], ['month', 'month', 'months'], ['year', 'year', 'years']];

// Google Calendar-style repeat chooser: quick presets, then "every N days/weeks/months/years",
// which days of the week, day-of-month or "3rd Tuesday", and an optional end date.
// `anchor` is the due/start date (YYYY-MM-DD) the repeat counts from.
export default function RepeatPicker({ value, onChange, anchor, label = 'Repeats', round = 0 }) {
  const base = anchor || todayStr();
  const a = new Date(base + 'T12:00:00');
  const rule = toRule(value, base);
  const { nth, wday } = nthOf(base);
  const presets = [
    ['daily', 'Daily', { unit: 'day', every: 1, days: [] }],
    ['weekdays', 'Every weekday (Mon to Fri)', { unit: 'week', every: 1, days: [1, 2, 3, 4, 5] }],
    ['weekly', 'Weekly on ' + DAY_LONG[a.getDay()], { unit: 'week', every: 1, days: [a.getDay()] }],
    ['monthly', 'Monthly on day ' + a.getDate(), { unit: 'month', every: 1, days: [] }],
    ['monthnth', 'Monthly on ' + nthLabel(nth, wday), { unit: 'month', every: 1, days: [], monthBy: 'weekday', nth, wday }],
    ['yearly', 'Yearly on ' + a.toLocaleDateString([], { month: 'long', day: 'numeric' }), { unit: 'year', every: 1, days: [] }],
  ];
  const same = (r, p) => r && r.unit === p.unit && r.every === p.every && !r.until && !r.count && (r.monthBy || 'date') === (p.monthBy || 'date')
    && (p.unit !== 'week' || (r.days.length === p.days.length && p.days.every((d) => r.days.includes(d))))
    && (!p.monthBy || (r.nth === p.nth && r.wday === p.wday));
  const preset = !rule ? '' : (presets.find(([, , p]) => same(rule, p)) || ['custom'])[0];

  const set = (changes) => onChange({ ...rule, ...changes });
  const pickPreset = (key) => {
    if (!key) return onChange(null);
    if (key === 'custom') return onChange(rule || presets[2][2]);
    onChange({ ...presets.find(([k]) => k === key)[2], until: null, count: null });
  };
  const toggleDay = (d) => {
    const days = rule.days.includes(d) ? rule.days.filter((x) => x !== d) : [...rule.days, d];
    if (days.length) set({ days });
  };

  return (
    <div className="lbl" style={{ gridColumn: rule ? '1 / -1' : undefined }}>
      {label}
      <select className="field" aria-label={label} value={preset} onChange={(e) => pickPreset(e.target.value)}>
        <option value="">Doesn't repeat</option>
        {presets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        <option value="custom">Custom…</option>
      </select>
      {rule && (
        <div className="repeatbox">
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <span>Every</span>
            <input type="number" min="1" max="99" className="field" aria-label="How often" style={{ width: 70 }} value={rule.every}
              onChange={(e) => set({ every: Math.max(1, Math.min(99, parseInt(e.target.value, 10) || 1)) })} />
            <select className="field" aria-label="Repeat unit" style={{ width: 'auto' }} value={rule.unit}
              onChange={(e) => set({ unit: e.target.value, days: e.target.value === 'week' ? (rule.days.length ? rule.days : [a.getDay()]) : [], monthBy: undefined })}>
              {UNITS.map(([u, one, many]) => <option key={u} value={u}>{rule.every === 1 ? one : many}</option>)}
            </select>
          </div>
          {rule.unit === 'week' && (
            <div className="row" style={{ gap: 4, alignItems: 'center' }} role="group" aria-label="Repeat on">
              <span>On</span>
              {WEEK_ORDER.map((d) => (
                <button key={d} type="button" className={'daychip' + (rule.days.includes(d) ? ' on' : '')} aria-pressed={rule.days.includes(d)}
                  aria-label={DAY_LONG[d]} title={DAY_LONG[d]} onClick={() => toggleDay(d)}>{DAY_SHORT[d][0]}</button>
              ))}
            </div>
          )}
          {rule.unit === 'month' && (
            <select className="field" aria-label="Which day of the month" value={rule.monthBy === 'weekday' ? 'weekday' : 'date'}
              onChange={(e) => set(e.target.value === 'weekday' ? { monthBy: 'weekday', nth, wday } : { monthBy: undefined, nth: undefined, wday: undefined })}>
              <option value="date">On day {a.getDate()}</option>
              <option value="weekday">On {nthLabel(nth, wday)}</option>
            </select>
          )}
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <span>Ends</span>
            <select className="field" aria-label="Ends" style={{ width: 'auto' }} value={rule.until ? 'on' : rule.count ? 'after' : 'never'}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'never') return set({ until: null, count: null });
                if (v === 'after') return set({ until: null, count: 10 });
                const d = new Date(a); d.setMonth(d.getMonth() + 3); set({ count: null, until: d.toISOString().slice(0, 10) });
              }}>
              <option value="never">Never</option><option value="on">On a date</option><option value="after">After a number of times</option>
            </select>
            {rule.until && <input type="date" className="field" aria-label="Last date" style={{ width: 'auto' }} value={rule.until} min={base} onChange={(e) => set({ until: e.target.value || null })} />}
            {rule.count && <><input type="number" min="1" max="999" className="field" aria-label="Number of times" style={{ width: 80 }} value={rule.count}
              onChange={(e) => set({ count: Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1)) })} /><span>{rule.count === 1 ? 'time' : 'times'}</span></>}
          </div>
          {rule.count && round > 1 && <div className="sub" style={{ fontSize: 12 }}>This is time {round} of {rule.count}.</div>}
          <div className="sub" style={{ fontSize: 13 }}>↻ {repeatLabel(rule, base)}{!anchor && rule.unit !== 'day' ? ' (counting from today; set a date to change that)' : ''}</div>
        </div>
      )}
    </div>
  );
}
