import { useState } from 'react';
import { save, remove } from '../db.js';
import { useItems, ownerLabel, todayStr } from '../store.js';
import { listName, useLists } from '../tasks.js';
import { PEOPLE } from '../config.js';
import { promptFor } from '../prompts.js';

// The app's start page. At the top: today's notes from Claude and the morning prompt (which goes away once
// answered, until tomorrow). Below: the day as a timeline of finished tasks (with their outcome notes) and thoughts.
export default function Journal({ me }) {
  const entries = useItems('journal');
  const claudeNotes = useItems('claudenote');
  const [skip, setSkip] = useState(0);
  const [answer, setAnswer] = useState('');
  const start = new Date().setHours(0, 0, 0, 0);
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  // Claude's notes: everything written for you today, or the latest one if there's nothing new yet.
  const mine = claudeNotes.filter((n) => (!n.for || n.for === me) && n.text).sort((a, b) => b.at - a.at);
  const notes = mine.filter((n) => n.at >= start).length ? mine.filter((n) => n.at >= start) : mine.slice(0, 1);
  // Morning prompt: Claude's morning note can set the question (field "prompt"); otherwise one from the list.
  const day = todayStr();
  const answered = entries.some((x) => x.type === 'prompt' && x.by === me && x.day === day);
  const fromClaude = claudeNotes.find((n) => n.prompt && (!n.for || n.for === me) && n.at >= start);
  const q = skip === 0 && fromClaude ? fromClaude.prompt : promptFor(day, skip);
  const submit = (e) => {
    e.preventDefault();
    if (!answer.trim()) return;
    save('journal', { type: 'prompt', prompt: q, text: answer.trim(), day, by: me, at: Date.now() });
    setAnswer('');
  };
  const lists = useLists();
  const [text, setText] = useState('');
  const [kind, setKind] = useState('all');
  const add = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    save('journal', { type: 'thought', text: text.trim(), by: me, at: Date.now() });
    setText('');
  };
  const shown = entries.filter((x) => kind === 'all' || x.type === kind).sort((a, b) => b.at - a.at);
  const days = [];
  for (const x of shown) {
    const label = new Date(x.at).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    if (!days.length || days[days.length - 1].label !== label) days.push({ label, items: [] });
    days[days.length - 1].items.push(x);
  }
  return (
    <>
      <header>
        <div className="sub">{new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <h1>{hello}, {PEOPLE[me].name}</h1>
      </header>
      {notes.map((n) => (
        <section key={n.id} className="card" aria-label="Note from Claude" style={{ borderColor: 'var(--accent)' }}>
          <div className="row between"><h2>{n.title || (new Date(n.at).getHours() < 12 ? 'Morning note from Claude' : 'Note from Claude')}</h2><span className="sub" style={{ fontSize: 12 }}>{new Date(n.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>
          <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{n.text}</div>
        </section>
      ))}
      {!answered && (
        <form className="card" aria-labelledby="prompt-h" onSubmit={submit}>
          <div className="row between"><h2 id="prompt-h">Morning journal</h2><button type="button" className="btn ghost small" onClick={() => setSkip(skip + 1)}>Another question</button></div>
          <div style={{ fontSize: 18, fontWeight: 600 }}>{q}</div>
          <textarea className="field" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Write as much or as little as you like" aria-label={q} />
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" type="submit">Save to Journal</button></div>
        </form>
      )}
      <h2 style={{ marginTop: 4 }}>Journal</h2>
      <form className="card" onSubmit={add}>
        <textarea className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="What's on your mind?" aria-label="New journal entry" />
        <div className="row between">
          <div className="seg" role="group" aria-label="Show">
            {[['all', 'Everything'], ['thought', 'Thoughts'], ['prompt', 'Morning prompts'], ['task', 'Tasks done'], ['focus', 'Focus'], ['media', 'Media notes'], ['health', 'Health']].map(([id, l]) => <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>{l}</button>)}
          </div>
          <button className="btn" type="submit">Save</button>
        </div>
      </form>
      {days.length === 0 && <div className="empty">No entries yet. Thoughts you write here and tasks you finish will show up as a timeline.</div>}
      {days.map((d) => (
        <section key={d.label} className="card" aria-label={d.label}>
          <h2>{d.label}</h2>
          {d.items.map((x) => (
            <div key={x.id} className="note" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <span className="sub" style={{ flex: '0 0 64px' }}>{new Date(x.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                {x.type === 'media'
                  ? <><span className="chip" style={{ background: 'var(--warm)', color: 'var(--on-accent)' }}>{x.label || 'Note'}</span> <b>{x.title}</b>{x.text && <div style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{x.text}</div>}</>
                  : x.type === 'health'
                  ? <><span className="chip" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Exercise</span> {x.text}</>
                  : x.type === 'prompt'
                  ? <><span className="chip" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Morning prompt</span> <b>{x.prompt}</b><div style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{x.text}</div></>
                  : x.type === 'focus'
                  ? <><span className="chip" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Focus</span> <b>{x.minutes >= 60 ? Math.floor(x.minutes / 60) + 'h ' + (x.minutes % 60 ? (x.minutes % 60) + 'm' : '') : x.minutes + ' min'}</b>{x.title && <> on <b>{x.title}</b></>} <span className="sub">· {x.sessions} session{x.sessions === 1 ? '' : 's'}</span>{x.text && <div style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{x.text}</div>}</>
                  : x.type === 'task'
                  ? <><span className="chip" style={{ background: 'var(--hi)', color: 'var(--on-accent)' }}>Task done</span> <b>{x.title}</b> <span className="sub">· {listName(x.list, lists)}</span>{x.text && <div style={{ marginTop: 6 }}>{x.text}</div>}</>
                  : <div style={{ whiteSpace: 'pre-wrap' }}>{x.text}</div>}
                <div className="sub" style={{ fontSize: 12, marginTop: 4 }}>{ownerLabel(x.by, me)}</div>
              </div>
              {x.by === me && <button type="button" className="btn ghost small" aria-label="Delete entry" onClick={() => confirm('Delete this entry?') && remove(x.id)}>✕</button>}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
