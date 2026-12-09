import { useEffect, useState } from 'react';
import { todayStr } from '../store.js';
import { IDEA_TYPES, loadTemplates, markdown, onVault, pickFolder, forgetFolder, reconnect } from '../ideas.js';

// Settings > Ideas and Obsidian: which vault folder this device writes to, and the template each idea type uses.
function VaultCard() {
  const [v, setV] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => onVault(setV), []);
  if (!v) return null;
  const go = (fn) => () => fn().catch((e) => e?.name !== 'AbortError' && setErr(e.message || String(e)));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 6 }}>
      <h3 style={{ margin: 0 }}>Obsidian vault</h3>
      {v.status === 'unsupported' && <p className="sub">This device can't write to folders (phones and some browsers can't). Ideas you save here sync to your PC, and the PC app puts them in Obsidian.</p>}
      {v.status === 'none' && (<>
        <p className="sub">Pick your <b>TCoFN</b> vault folder (in OneDrive › Obsidian Shtuff). New ideas will be written to <b>00 Inbox</b>. When the browser asks, choose <b>Allow on every visit</b> so it keeps working without asking again.</p>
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
    </div>
  );
}


function Templates() {
  const [v, setV] = useState(null);
  const [tpl, setTpl] = useState(null);
  const [type, setType] = useState('Video');
  useEffect(() => onVault(setV), []);
  useEffect(() => { loadTemplates().then(setTpl); }, [v?.status, v?.folder]);
  if (!tpl) return null;
  const t = tpl[type];
  const sample = markdown({ text: 'Your idea goes here', for: type, captured: todayStr() }, t.text);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 6 }}>
      <h3 style={{ margin: 0 }}>Idea templates</h3>
      <p className="sub">Each type uses your Obsidian template from <b>08 Templates</b>, so to change one, edit it in Obsidian. Every file keeps <b>type: idea</b>, <b>for</b> and <b>captured</b> on top so your Creative Dashboard's Inbox Ideas view finds it.</p>
      <div className="seg" role="group" aria-label="Idea type">
        {[...IDEA_TYPES, ''].map((x) => <button key={x || 'none'} type="button" aria-pressed={type === x} onClick={() => setType(x)}>{x || 'None'}</button>)}
      </div>
      <div className="sub" style={{ fontSize: 13 }}>{t.source ? 'From your vault: ' + t.source : 'Built-in copy of your template (connect the TCoFN folder to read the live one).'}</div>
      <pre className="note" style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }}>{sample}</pre>
    </div>
  );
}

export default function IdeaSettings() {
  return (
    <section className="card" aria-labelledby="ideas-h">
      <h2 id="ideas-h">Ideas and Obsidian</h2>
      <VaultCard />
      <Templates />
    </section>
  );
}
