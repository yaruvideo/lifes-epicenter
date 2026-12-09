import { useEffect, useRef, useState } from 'react';
import { remove } from '../db.js';
import { useItems, ownerLabel } from '../store.js';
import { PREVIEW } from '../config.js';
import { IDEA_TYPES, addIdea, ideaToTask, flush, onVault, pickFolder, forgetFolder, reconnect, writtenHere } from '../ideas.js';

// The tiny pop-up behind the Idea button (and Alt+I): one line, an optional type, Enter saves.
export function IdeaCapture({ me, onClose }) {
  const [text, setText] = useState('');
  const [type, setType] = useState('');
  const [saved, setSaved] = useState(false);
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    await addIdea(text, type, me);
    flush();
    setSaved(true);
    setTimeout(onClose, 700);
  };
  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal ideacap" role="dialog" aria-modal="true" aria-label="New idea" onSubmit={submit}>
        <h2>💡 New idea</h2>
        <input ref={input} className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="What's the idea?" aria-label="Idea" disabled={saved} />
        <div className="seg" role="group" aria-label="Type (optional)">
          {IDEA_TYPES.map((t) => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => { setType(type === t ? '' : t); input.current?.focus(); }}>{t}</button>
          ))}
        </div>
        <div className="row between">
          <span className="sub">{saved ? 'Saved ✓' : <>Enter to save · <a href="#/ideas" onClick={onClose}>All ideas</a></>}</span>
          <div className="row">
            <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn small" disabled={!text.trim() || saved}>Save idea</button>
          </div>
        </div>
      </form>
    </div>
  );
}

function VaultCard() {
  const [v, setV] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => onVault(setV), []);
  if (!v) return null;
  const go = (fn) => () => fn().catch((e) => e?.name !== 'AbortError' && setErr(e.message || String(e)));
  return (
    <section className="card" aria-label="Obsidian vault">
      <h2>Obsidian vault</h2>
      {v.status === 'unsupported' && <p className="sub">This device can't write to folders (phones and some browsers can't). Ideas you save here sync to your PC, and the PC app puts them in Obsidian.</p>}
      {v.status === 'none' && (<>
        <p className="sub">Pick your <b>TCoFN</b> vault folder (in OneDrive › Obsidian Shtuff). New ideas will be written to <b>Creative/00 Inbox</b>. When the browser asks, choose <b>Allow on every visit</b> so it keeps working without asking again.</p>
        <div><button className="btn" onClick={go(pickFolder)}>Connect vault folder</button></div>
      </>)}
      {v.status === 'needs-click' && (<>
        <p className="sub">The browser wants you to OK folder access again for <b>{v.folder}</b>.</p>
        <div><button className="btn" onClick={go(reconnect)}>Allow and write ideas</button></div>
      </>)}
      {v.status === 'ready' && (<>
        <p className="sub">Writing new ideas to <b>{v.folder}</b> whenever this app is open on this device.{v.written ? ' ' + v.written + ' written this session.' : ''}</p>
        <div className="row"><button className="btn ghost small" onClick={go(pickFolder)}>Change folder</button><button className="btn ghost small" onClick={go(forgetFolder)}>Disconnect</button></div>
      </>)}
      {(err || v.error) && <p className="err">{err || v.error}</p>}
    </section>
  );
}

export default function Ideas({ me, onNew }) {
  const ideas = useItems('idea');
  const tasks = useItems('task');
  const [type, setType] = useState('all');
  const [made, setMade] = useState(null);
  const shown = ideas.filter((i) => type === 'all' || i.for === type).sort((a, b) => b.created - a.created);
  const taskIds = new Set(tasks.map((t) => t.id));
  return (
    <>
      <header className="row between">
        <div><h1>Ideas</h1><div className="sub">Quick captures. They stay ideas until you choose to act on one.</div></div>
        <button className="btn" onClick={onNew}>💡 New idea</button>
      </header>
      <VaultCard />
      <section className="card" aria-label="Captured ideas">
        <div className="seg" role="group" aria-label="Filter by type">
          {['all', ...IDEA_TYPES].map((t) => <button key={t} aria-pressed={type === t} onClick={() => setType(t)}>{t === 'all' ? 'All' : t}</button>)}
        </div>
        {!shown.length && <div className="empty">No ideas yet. Press 💡 Idea (or Alt+I) any time.</div>}
        {shown.map((i) => {
          const inVault = i.vaultFile || writtenHere(i.id);
          const hasTask = i.taskId && taskIds.has(i.taskId);
          return (
            <div key={i.id} className="note idearow">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ whiteSpace: 'pre-wrap' }}>{i.text}</div>
                <div className="row sub" style={{ fontSize: 12, gap: 8, marginTop: 4 }}>
                  {i.for && <span className="chip projchip">{i.for}</span>}
                  <span>{new Date(i.created).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                  {i.by !== me && <span>· {ownerLabel(i.by, me)}</span>}
                  <span>· {inVault ? 'In Obsidian ✓' : i.by === me ? 'Waiting for the PC app' : 'Not for your vault'}</span>
                  {hasTask && <span>· Task made</span>}
                </div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {!hasTask && <button className="btn ghost tiny" onClick={() => ideaToTask(i, me).then(() => setMade(i.id))}>Make into task</button>}
                <button className="btn ghost tiny" aria-label="Delete idea" onClick={() => remove(i.id)}>Delete</button>
              </div>
            </div>
          );
        })}
        {made && <p className="sub" role="status">Added to your Tasks inbox.</p>}
        {PREVIEW && <p className="sub">Preview copy: ideas saved here stay in the preview, but files written to your vault are real.</p>}
      </section>
    </>
  );
}
