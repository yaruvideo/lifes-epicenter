import { useEffect, useState } from 'react';
import { save } from '../db.js';
import { useItems } from '../store.js';
import { IDEA_TYPES, DEFAULT_IDEA_TEMPLATES, templateFor, onVault, pickFolder, forgetFolder, reconnect } from '../ideas.js';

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
    </div>
  );
}


function Templates() {
  const saved = useItems('ideatemplates')[0]?.templates || {};
  const [type, setType] = useState('Video');
  const [text, setText] = useState(null);
  const value = text ?? templateFor(type, saved);
  const store = (t) => save('ideatemplates', { id: 'ideatemplates', templates: { ...saved, [type]: t } });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 6 }}>
      <h3 style={{ margin: 0 }}>Idea templates</h3>
      <p className="sub">What goes in the file under the date and type. <b>{'{{idea}}'}</b> is replaced by what you typed. "None" is used when no type is picked.</p>
      <div className="seg" role="group" aria-label="Idea type">
        {[...IDEA_TYPES, ''].map((t) => <button key={t || 'none'} type="button" aria-pressed={type === t} onClick={() => { setType(t); setText(null); }}>{t || 'None'}</button>)}
      </div>
      <textarea className="field" rows={9} style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }} value={value} aria-label={'Template for ' + (type || 'no type')}
        onChange={(e) => setText(e.target.value)} onBlur={() => { if (text != null) { store(text); setText(null); } }} />
      <div className="row"><button type="button" className="btn ghost small" onClick={() => { store(DEFAULT_IDEA_TEMPLATES[type]); setText(null); }}>Reset to default</button><span className="sub">Saves when you click away.</span></div>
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
