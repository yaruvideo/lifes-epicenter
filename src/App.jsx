import { useEffect, useState } from 'react';
import { applyLook, DEFAULT_LOOK } from './themes.js';
import { useItems, useMe } from './store.js';
import { onStatus, start } from './sync.js';
import { PEOPLE, PREVIEW } from './config.js';
import { ProjectsProvider } from './projectlinks.js';
import Tasks from './screens/Tasks.jsx';
import Journal from './screens/Journal.jsx';
import Appearance from './screens/Appearance.jsx';
import Settings from './screens/Settings.jsx';
import Soon from './screens/Soon.jsx';
import Health from './screens/Health.jsx';
import Recipes from './screens/Recipes.jsx';
import Calendar from './screens/Calendar.jsx';
import Shared from './screens/Shared.jsx';
import Library from './screens/Library.jsx';
import GameDev from './screens/GameDev.jsx';
import Video from './screens/Video.jsx';
import Client from './screens/Client.jsx';
import Hub from './screens/Hub.jsx';
import Ideas, { IdeaCapture } from './screens/Ideas.jsx';
import { startVault } from './ideas.js';
import { startReminders } from './reminders.js';
import { startFocusTicker } from './focus.js';
import { device } from './db.js';
import { refreshApp } from './refresh.js';

const MAIN = [
  ['journal', 'Journal'], ['tasks', 'Tasks'], ['ideas', 'Ideas'],
  ['calendar', 'Calendar'], ['health', 'Health & macros'], ['recipes', 'Recipes'], ['shared', 'Shared with Hannah']
];
const LIBRARY = [['games', 'Games'], ['books', 'Books & manga'], ['shows', 'Shows & movies']];
const SECTIONS = [['gamedev', 'Game Dev', '#FF9F45'], ['video', 'Video Projects', '#F2545B'], ['client', 'Client Work', '#7FA8F5']];
const NAMES = Object.fromEntries([...MAIN, ...LIBRARY, ...SECTIONS, ['hub', 'Hub'], ['appearance', 'Appearance'], ['settings', 'Settings']].map(([id, n]) => [id, n]));

// Today was retired on 2026-12-01: the Hub covers it, and Journal is the start page. Old #/today links land on Journal.
const route = () => { const r = location.hash.replace(/^#\/?/, ''); return !r || r === 'today' || r === 'idea' ? 'journal' : r; };
// #/idea (the "New idea" shortcut on the app icon) opens the quick-capture pop-up.
const wantsIdea = () => /^#\/?idea$/.test(location.hash);

export default function App() {
  const [page, setPage] = useState(route);
  const [me] = useMe();
  const [refreshing, setRefreshing] = useState(false);
  const [idea, setIdea] = useState(wantsIdea);
  const [sync, setSync] = useState(null);
  const looks = useItems('look');

  useEffect(() => {
    const h = () => { setPage(route()); if (wantsIdea()) setIdea(true); };
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  useEffect(() => onStatus(setSync), []);
  useEffect(() => startFocusTicker(), []);
  useEffect(() => startVault(), []);
  // Alt+I opens the Idea pop-up from anywhere in the app.
  useEffect(() => {
    const k = (e) => { if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'i') { e.preventDefault(); setIdea(true); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const closeIdea = () => { setIdea(false); if (wantsIdea()) history.replaceState(null, '', '#/journal'); };
  useEffect(() => { start(); return startReminders(() => device.get('me', 'yaru')); }, []);

  const look = looks.find((l) => l.id === 'look-' + me) || { ...DEFAULT_LOOK, theme: me === 'hannah' ? 'classic' : 'eva01' };
  useEffect(() => { applyLook(look); }, [JSON.stringify(look)]);

  const link = (id, label, extra) => (
    <a key={id} href={'#/' + id} className={'nav' + (page === id ? ' on' : '')} aria-current={page === id ? 'page' : undefined}>{extra}{label}</a>
  );

  let screen;
  if (page === 'hub') screen = <Hub me={me} asPage />;
  else if (page === 'tasks') screen = <Tasks me={me} />;
  else if (page === 'journal') screen = <Journal me={me} />;
  else if (page === 'ideas') screen = <Ideas me={me} onNew={() => setIdea(true)} />;
  else if (page === 'health') screen = <Health me={me} />;
  else if (page === 'recipes') screen = <Recipes me={me} />;
  else if (page === 'calendar') screen = <Calendar me={me} />;
  else if (page === 'shared') screen = <Shared me={me} />;
  else if (page === 'gamedev') screen = <GameDev me={me} />;
  else if (page === 'video') screen = <Video me={me} />;
  else if (page === 'client') screen = <Client me={me} />;
  else if (page === 'games') screen = <Library key="games" me={me} title="Games" sub="Playing, backlog and session notes" types={['game']} addPlaceholder="Add a game…" />;
  else if (page === 'books') screen = <Library key="books" me={me} title="Books & manga" sub="Manga, webtoons, comics and books" types={['manga', 'webtoon', 'comic', 'book']} addPlaceholder="Add something to read…" />;
  else if (page === 'shows') screen = <Library key="shows" me={me} title="Shows & movies" sub="What you're watching, episode by episode" types={['show', 'movie']} addPlaceholder="Add a show or movie…" />;
  else if (page === 'appearance') screen = <Appearance me={me} look={look} />;
  else if (page === 'settings') screen = <Settings />;
  else screen = <Soon name={NAMES[page] || 'This page'} />;

  return (
    <ProjectsProvider>
    <div className="shell">
      <nav className="side" aria-label="Main">
        <div className="brand"><div className="logo">E</div>Life's Epicenter</div>
        <button type="button" className="btn small ideabtn" onClick={() => setIdea(true)} title="New idea (Alt+I)">💡 Idea</button>
        <div className="navgroup">{MAIN.map(([id, label]) => link(id, id === 'shared' ? 'Shared with ' + PEOPLE[me === 'yaru' ? 'hannah' : 'yaru'].name : label))}<span className="navhub">{link('hub', 'Hub')}</span></div>
        <div className="navgroup"><div className="navlabel">Library</div>{LIBRARY.map(([id, label]) => link(id, label))}</div>
        <div className="navgroup"><div className="navlabel">Sections</div>{SECTIONS.map(([id, label, c]) => link(id, label, <span className="dot" style={{ background: c }} />))}</div>
        <div className="navgroup bottom">
          {link('appearance', 'Appearance')}
          {link('settings', 'Settings & sync')}
          <button type="button" className="nav navbtn" disabled={refreshing} onClick={() => { setRefreshing(true); refreshApp(); }}>{refreshing ? 'Refreshing…' : '⟳ Refresh'}</button>
          {sync && <div className="syncpill" role="status">{sync.message}</div>}
        </div>
      </nav>
      <main>{PREVIEW && <div className="previewbar" role="note"><b>Preview copy.</b> It shows your real data, but changes you make here stay here and won't reach your real app.</div>}{screen}</main>
      {page !== 'hub' && <Hub me={me} />}
      <nav className="mobilebar" aria-label="Main">
        {[['journal', 'Journal'], ['hub', 'Hub'], ['tasks', 'Tasks'], ['health', 'Health'], ['settings', 'More']].map(([id, label]) => (
          <a key={id} href={'#/' + id} className={page === id ? 'on' : ''}>{label}</a>
        ))}
      </nav>
      <button type="button" className="ideafab" onClick={() => setIdea(true)} aria-label="New idea">💡</button>
      {idea && <IdeaCapture me={me} onClose={closeIdea} />}
    </div>
    </ProjectsProvider>
  );
}
