import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, Image as ImageIcon, Package, Pencil, EyeOff, Users, Plus, Trash2, CheckCircle2, X, Database, Download, FileText, FolderOpen, Gamepad2, LayoutDashboard, LoaderCircle, LogOut,
  RefreshCw, Save, Search, Server as ServerIcon, ShieldCheck } from 'lucide-react';
import { api, ApiError, clearToken, getToken, setToken } from './api';
import type { CatalogAdmin, CatalogGame, CatalogPackage, ScanStatus,
  SetupStatus, StoreConsole, StoreGroup } from './api';
import NativeStoreEditor from './NativeStoreEditor';
import Downloads from './Downloads';
import Sources from './Sources';

function Ps5Console({ size }: { size: number }) {
  return <span aria-hidden="true" className="ps5-console-icon" style={{ width: size, height: size }} />;
}

type Page = 'overview' | 'sources' | 'catalog' | 'native-store' | 'downloads' | 'consoles';
const pages: Array<{ id: Page; title: string; icon: typeof Database | typeof Ps5Console }> = [
  { id: 'overview', title: 'Overview', icon: LayoutDashboard },
  { id: 'sources', title: 'Sources', icon: FolderOpen },
  { id: 'catalog', title: 'Catalog', icon: Gamepad2 },
  { id: 'native-store', title: 'Native Store', icon: Database },
  { id: 'downloads', title: 'Downloads', icon: Download },
  { id: 'consoles', title: 'Consoles', icon: Ps5Console },
];
function pageFromUrl(): Page {
  const section = window.location.pathname.replace(/\/$/, '').split('/').pop();
  return pages.find(item => item.id === section)?.id ?? 'overview';
}

const message = (cause: unknown) => cause instanceof Error ? cause.message : 'Request failed.';
const gameArt = (game: CatalogGame, products: Map<string, string>) =>
  game.packages.map(pkg => products.get(pkg.id)).find(Boolean) || '';
const size = (bytes?: number) => !bytes ? 'Size unknown' :
  bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(1)} GB` :
    `${(bytes / 1048576).toFixed(1)} MB`;

function UnsavedMark({ changed }: { changed: boolean }) {
  return changed ? <b className="unsaved-mark" role="img" aria-label="Unsaved change" title="Unsaved change">*</b> : null;
}

type TrackDraft = (key: string, dirty: boolean) => void;

function useDraftWarning(track: TrackDraft, key: string, dirty: boolean) {
  useEffect(() => {
    track(key, dirty);
    return () => track(key, false);
  }, [track, key, dirty]);
}

function samePermissions(left: string[], right: string[]) {
  return left.length === right.length && left.every(value => right.includes(value));
}

export default function App() {
  const [tokenText, setTokenText] = useState('');
  const [session, setSession] = useState<'restoring' | 'signed-in' | 'signed-out'>('restoring');
  const signedIn = session === 'signed-in';
  const [page, setPage] = useState<Page>(pageFromUrl);
  const [catalog, setCatalog] = useState<CatalogAdmin | null>(null);
  const [scan, setScan] = useState<ScanStatus | null>(null);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [consoles, setConsoles] = useState<StoreConsole[]>([]);
  const [groups, setGroups] = useState<{ revision: number; items: StoreGroup[] } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const historyIndex = useRef<number>(window.history.state?.adminIndex ?? 0);
  const dirtyDrafts = useRef(new Set<string>());
  const [consoleView, setConsoleView] = useState(0);
  const trackDraft = useCallback<TrackDraft>((key, dirty) => {
    if (dirty) dirtyDrafts.current.add(key);
    else dirtyDrafts.current.delete(key);
  }, []);

  function confirmDiscard() {
    return dirtyDrafts.current.size === 0 || window.confirm('Discard unsaved console and access group changes?');
  }

  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (!dirtyDrafts.current.size) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  const showNotice = useCallback((text: string, isError = false) => {
    setNotice(text ? { text, isError } : null);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function followLocation() {
    setPage(pageFromUrl());
    setNotice(null);
    setError('');
  }
  useEffect(() => {
    window.history.replaceState({ ...window.history.state, adminIndex: historyIndex.current }, '');
    function onPopState(event: PopStateEvent) {
      const nextIndex: number = event.state?.adminIndex ?? 0;
      const undo = historyIndex.current - nextIndex;
      // A canceled traversal keeps the editor mounted. The return traversal
      // lands on our current index, so it does not prompt a second time.
      if (undo && !confirmDiscard()) {
        window.history.go(undo);
        return;
      }
      historyIndex.current = nextIndex;
      followLocation();
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function followSection(event: React.MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    const path = event.currentTarget.pathname;
    if (window.location.pathname === path || !confirmDiscard()) return;
    const nextIndex = historyIndex.current + 1;
    window.history.pushState({ adminIndex: nextIndex }, '', path);
    historyIndex.current = nextIndex;
    followLocation();
  }

  async function load(signal?: AbortSignal) {
    const token = getToken();
    const [nextCatalog, nextScan, nextConsoles, nextGroups, nextSetup] = await Promise.all([
      api.catalogAdmin(), api.scanStatus().catch(() => null), api.consoles(), api.groups(),
      api.setupStatus().catch(() => null),
    ]);
    if (signal?.aborted || token !== getToken()) return;
    setCatalog(nextCatalog); setScan(nextScan); setConsoles(nextConsoles.items);
    setGroups(nextGroups); setSetup(nextSetup); setSession('signed-in'); setError('');
  }
  useEffect(() => {
    if (session !== 'restoring') return;
    const controller = new AbortController();
    let retry: number;
    async function restore() {
      try { await load(controller.signal); }
      catch (cause) {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) {
          setError(getToken() ? 'Your session expired. Sign in again.' : '');
          clearToken();
          setSession('signed-out');
        } else {
          setError('Waiting for the Store server. Reconnecting…');
          retry = window.setTimeout(restore, 2000);
        }
      }
    }
    void restore();
    return () => { controller.abort(); window.clearTimeout(retry); };
  }, [session]);
  useEffect(() => {
    if (!signedIn || (scan?.status !== 'idle' && scan?.status !== 'scanning')) return;
    const timer = setInterval(() => {
      void load().catch(cause => setError(message(cause)));
    }, 3000);
    return () => clearInterval(timer);
  }, [signedIn, scan?.status]);
  async function connect(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await api.adminLogin(tokenText);
      setToken(result.token);
      setTokenText(''); setSession('restoring');
    }
    catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  async function refresh() {
    setBusy(true); setError('');
    try { await load(); } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  function refreshPage() {
    if (!confirmDiscard()) return;
    if (dirtyDrafts.current.size) setConsoleView(current => current + 1);
    void refresh();
  }
  function logout() {
    if (!confirmDiscard()) return;
    void api.adminLogout().catch(() => {});
    clearToken(); setSession('signed-out'); setCatalog(null); setScan(null); setSetup(null);
    setConsoles([]); setGroups(null); setNotice(null);
  }
  if (session === 'restoring') return <main className="login-screen">
    <div className="inline-loading" role="status"><LoaderCircle className="spin" size={16} />
      {error || 'Opening administration…'}</div>
  </main>;
  if (!signedIn) return <div className="login-screen"><div className="login-layout">
    <div className="login-copy"><span className="eyebrow">NATIVE PLAYSTATION STORE</span>
      <h1>Your Store.<br /><em>Your catalog.</em></h1>
      <p>Manage packages found in your media folders, arrange the native Store, and control which consoles can download.</p>
    </div>
    <form className="login-panel" onSubmit={event => void connect(event)}>
      <h2>Administrator access</h2>
      <p>Enter the password you chose during setup. Legacy admin tokens still work. Your session stays in this browser tab.</p>
      <label className="field"><span>Admin password</span><input type="password" value={tokenText}
        onChange={event => setTokenText(event.target.value)} autoComplete="current-password" required autoFocus /></label>
      <p className="hint">Use HTTPS for remote administration, or connect on a trusted private network.</p>
      {error && <div className="alert" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy} type="submit">
        {busy && <LoaderCircle className="spin" size={17} />} Open administration</button>
    </form>
  </div></div>;

  const title = pages.find(item => item.id === page)?.title || 'Overview';
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="sidebar-brand"><div className="brand-mark">N</div><div className="brand-copy">
        <strong>NATIVE STORE</strong><span>ADMINISTRATION</span></div></div>
      <div className="sidebar-divider" /><span className="sidebar-caption">MANAGE STORE</span>
      <nav className="sidebar-nav" aria-label="Administration">
        {pages.map(item => <a className={`nav-item${page === item.id ? ' active' : ''}`}
          key={item.id} onClick={followSection} href={`/admin/${item.id}`} aria-current={page === item.id ? 'page' : undefined}>
          <item.icon size={18} aria-hidden="true" />{item.title}</a>)}
      </nav>
      <div className="sidebar-bottom"><span>Self hosted · Native Store only</span><br />
        <button className="logout" onClick={logout}><LogOut size={14} /> Sign out</button></div>
    </aside>
    <div className="main-area">
      <main className="content">
        <div className="page-title-block"><div>
          <h1>{title}</h1><p>{page === 'native-store' ? 'Arrange tabs, shelves, artwork and the games they show.' :
            page === 'sources' ? 'Add, browse, and manage multiple PS5 and PS4 PKG folders live.' :
            page === 'catalog' ? scan ? 'PS5 and PS4 PKGs found automatically across your configured folders.' :
              'Review the packages in your catalog file.' :
              page === 'downloads' ? 'Watch active and queued package transfers.' :
              page === 'consoles' ? 'Approve consoles and choose their download access.' :
                'Your catalog and Store at a glance.'}</p></div>
          {page !== 'native-store' && <button className="btn btn-soft btn-small" disabled={busy}
            onClick={refreshPage}><RefreshCw size={15} /> Refresh</button>}
        </div>
        {error && <div className="alert" role="alert">{error}</div>}
        <div className="notification-region" role={notice?.isError ? 'alert' : 'status'}>
          {notice && <button className={`success-notification${notice.isError ? ' error-notification' : ''}`} type="button"
            aria-label={`${notice.text} Dismiss notification`} onClick={() => setNotice(null)}>
            {notice.isError ? <AlertCircle size={17} aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}
            <span>{notice.text}</span>
            <X size={15} aria-hidden="true" />
          </button>}
        </div>
        {page === 'overview' && <Overview catalog={catalog} scan={scan} setup={setup} consoles={consoles}
          onScan={async () => { setBusy(true); setError(''); try {
            const result = await api.scan(); await load();
            showNotice(`Scan complete: ${result.indexed} indexed, ${result.errors} errors.`);
          } catch (cause) { setError(message(cause)); } finally { setBusy(false); } }}
          busy={busy} followSection={followSection} />}
        {page === 'sources' && <Sources onSaved={load} reportError={setError} reportNotice={showNotice} />}
        {page === 'catalog' && catalog && <Catalog catalog={catalog}
          refresh={refresh} reportError={setError} reportNotice={showNotice} />}
        {page === 'native-store' && <NativeStoreEditor />}
        {page === 'downloads' && <Downloads consoles={consoles} />}
        {page === 'consoles' && <ConsoleAccess key={consoleView} trackDraft={trackDraft} consoles={consoles} groups={groups}
          refresh={refresh} reportError={setError} reportNotice={showNotice} />}
      </main>
    </div>
  </div>;
}

function Overview({ catalog, scan, setup, consoles, onScan, busy, followSection }: {
  catalog: CatalogAdmin | null; scan: ScanStatus | null; setup: SetupStatus | null;
  consoles: StoreConsole[];
  onScan: () => Promise<void>; busy: boolean;
  followSection: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  const games = catalog?.catalog.games || [];
  const packages = games.reduce((count, game) => count + game.packages.length, 0);
  const ps5Packages = games.reduce((count, game) =>
    count + game.packages.filter(item => (item.platform || game.platform) === 'PS5').length, 0);
  const ps4Packages = games.reduce((count, game) =>
    count + game.packages.filter(item => (item.platform || game.platform) === 'PS4').length, 0);
  const basePackages = games.reduce((count, game) =>
    count + game.packages.filter(item => item.type === 'base').length, 0);
  const missingBaseGames = scan?.status === 'ready' && packages > 0 && basePackages === 0;
  const foldersReady = setup?.directories.length && setup.directories.every(item => item.readable);
  const serverReady = !!foldersReady && !!setup?.origin.reachable;
  const scanProblem = !!setup?.scan && (setup.scan.status === 'error' ||
    !!setup.scan.errors || !!setup.scan.unavailableRoots || !!setup.scan.unreadableDirectories);
  const statusTitle = !setup ? 'Setup status unavailable' : !serverReady ? 'Check your connection' :
    scanProblem ? 'Check your package scan' : missingBaseGames ? 'No base games found' :
    setup.packages > 0 ? 'Ready for your PS5' : setup.scan?.pending ? 'Waiting for files to finish copying' :
    'Ready to add packages';
  const StatusIcon = serverReady && !scanProblem && !missingBaseGames ? CheckCircle2 : AlertCircle;
  return <div className="overview">
    <dl className="overview-metrics surface-panel" aria-label="Store totals">
      {[
        { label: 'Games', icon: Gamepad2, value: games.length, detail: setup ?
          `${setup.directories.length} source folder${setup.directories.length === 1 ? '' : 's'}` : 'In the catalog' },
        { label: 'Packages', icon: Package, value: packages, detail: `${ps5Packages} PS5 · ${ps4Packages} PS4` },
        { label: 'Consoles', icon: Ps5Console, value: consoles.length, detail: `${consoles.filter(item => item.approved && !item.revoked).length} approved` },
        { label: 'Catalog revision', icon: Database, value: catalog?.revision ?? '—', detail: 'Published version' },
      ].map(({ label, icon: Icon, value, detail }) => <div key={label}>
        <dt><Icon size={16} aria-hidden="true" />{label}</dt>
        <dd><strong>{value}</strong><small>{detail}</small></dd>
      </div>)}
    </dl>
    <div className="overview-panels">
      <section className="surface-panel overview-panel">
        <h2><ServerIcon size={17} aria-hidden="true" />Server and folders</h2>
        <div className="overview-readiness" data-ready={StatusIcon === CheckCircle2}>
          <StatusIcon size={16} aria-hidden="true" /><strong>{statusTitle}</strong>
        </div>
        {missingBaseGames && <p>Add a folder with base game packages. The current catalog contains only updates or add-ons.</p>}
        {setup && <ul className="overview-checks">
          <li><div><strong>PS5 server address</strong><code>{setup.publicOrigin}</code></div>
            <small>{setup.origin.reachable ? 'Reachable' : setup.origin.message}</small></li>
          {setup.directories.map(item => <li key={item.id}>
            <div><strong>{item.id}</strong><code>{item.path}</code></div>
            <small>{item.readable ? `Readable · ${item.indexedPackages ?? 0} indexed (${item.ps5Packages ?? 0} PS5, ${item.ps4Packages ?? 0} PS4)` : item.message}</small>
          </li>)}
        </ul>}
      </section>
      <section className="surface-panel overview-panel">
        <div className="overview-panel-head"><h2><Search size={17} aria-hidden="true" />Package discovery</h2>
          {scan && <button className="btn btn-soft btn-small" onClick={() => void onScan()} disabled={busy}>
            <RefreshCw size={14} />Rescan folders</button>}
        </div>
        <p>{scan ? 'Package folders and their subfolders are scanned automatically.' :
          'Automatic scanning is off. Edit the catalog file to add packages.'}</p>
        <dl className="overview-scan">{[
          ['Scan status', scan?.status ?? 'Unavailable'], ['Indexed packages', scan?.indexed ?? '—'],
          ['Base games', basePackages], ['Pending files', scan?.pending ?? '—'], ['Errors', scan?.errors ?? '—'],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {setup?.scan?.error && <p className="download-attention">{setup.scan.error}</p>}
        {!!setup?.scan?.pending && <p>Pending files appear after copying finishes and their sizes settle.</p>}
      </section>
    </div>
    <nav className="surface-panel overview-panel" aria-label="Store shortcuts">
      <h2><LayoutDashboard size={17} aria-hidden="true" />Manage your Store</h2>
      <div className="overview-links">{[
        { title: 'Manage folders', page: 'sources', icon: FolderOpen },
        { title: 'Edit catalog', page: 'catalog', icon: Gamepad2 },
        { title: 'Edit layout', page: 'native-store', icon: LayoutDashboard },
        { title: 'Manage consoles', page: 'consoles', icon: Ps5Console },
      ].map(({ title, page, icon: Icon }) => <a key={page} className="btn btn-soft btn-small"
        href={`/admin/${page}`} onClick={followSection}><Icon size={15} aria-hidden="true" />{title}</a>)}</div>
    </nav>
  </div>;
}

const GAMES_PER_PAGE = 10;

function Catalog({ catalog, refresh, reportNotice }: {
  catalog: CatalogAdmin; refresh: () => Promise<void>;
  reportError: (text: string) => void; reportNotice: (text: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [gamePage, setGamePage] = useState(1);
  const [platformFilter, setPlatformFilter] = useState<'ALL' | 'PS5' | 'PS4'>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [selected, setSelected] = useState<CatalogGame | null>(null);
  const [editorSection, setEditorSection] = useState<'details' | 'packages'>('details');
  const [editorError, setEditorError] = useState('');
  const [artworkExpanded, setArtworkExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const [packageEdit, setPackageEdit] = useState<CatalogPackage | null>(null);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [genres, setGenres] = useState('');
  const [hidden, setHidden] = useState(false);
  const [coverDirectory, setCoverDirectory] = useState('');
  const [coverFile, setCoverFile] = useState('');
  const [heroDirectory, setHeroDirectory] = useState('');
  const [heroFile, setHeroFile] = useState('');
  const [pkgType, setPkgType] = useState<'base' | 'update' | 'dlc'>('base');
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgGameId, setPkgGameId] = useState('');
  const art = useMemo(() => new Map<string, string>(), []);
  const [artMap, setArtMap] = useState<Map<string, string>>(art);
  useEffect(() => {
    if (!selected) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setClosing(true);
      if (event.key !== 'Tab') return;
      const controls = Array.from(document.querySelectorAll<HTMLElement>(
        '#catalog-editor :is(button,input,select,textarea,summary):not(:disabled)'
      )).filter(control => !control.closest('[inert]') && control.getClientRects().length > 0);
      const first = controls[0], last = controls.at(-1);
      const target = event.shiftKey ? last : first;
      if (target && (document.activeElement === (event.shiftKey ? first : last) ||
          (event.shiftKey && document.activeElement?.id === 'catalog-editor'))) {
        event.preventDefault(); target.focus();
      }
    };
    document.addEventListener('keydown', close);
    document.getElementById('catalog-editor')?.focus();
    return () => {
      document.removeEventListener('keydown', close);
      openerRef.current?.focus({ preventScroll: true });
    };
  }, [selected?.id]);
  useEffect(() => {
    if (!closing) return;
    function finish() {
      setSelected(null);
      setPackageEdit(null);
      setClosing(false);
    }
    const overlay = overlayRef.current;
    if (!overlay || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
      return;
    }
    const fade = overlay.animate([{ opacity: getComputedStyle(overlay).opacity }, { opacity: 0 }],
      { duration: 160, easing: 'ease-out', fill: 'forwards' });
    fade.onfinish = finish;
    return () => fade.cancel();
  }, [closing]);
  useEffect(() => { let live = true; void api.nativeStoreLayout().then(result => {
    if (live) setArtMap(new Map(result.products.filter(product => product.packageId)
      .map(product => [product.packageId!, product.coverUrl || product.tileUrl])));
  }).catch(() => {}); return () => { live = false; }; }, [catalog.revision]);
  const sourceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const game of catalog.catalog.games)
      for (const pkg of game.packages)
        if (pkg.file?.directory) ids.add(pkg.file.directory);
    return [...ids].sort();
  }, [catalog.catalog.games]);
  const games = catalog.catalog.games.filter(game => {
    if (platformFilter !== 'ALL') {
      const hasPlatform = game.platform === platformFilter ||
        game.packages.some(pkg => (pkg.platform || game.platform) === platformFilter);
      if (!hasPlatform) return false;
    }
    if (sourceFilter !== 'ALL' && !game.packages.some(pkg => pkg.file?.directory === sourceFilter))
      return false;
    return !query || `${game.title} ${game.id} ${game.packages.map(pkg => pkg.title).join(' ')}`
      .toLowerCase().includes(query.toLowerCase());
  });
  const pageCount = Math.max(1, Math.ceil(games.length / GAMES_PER_PAGE));
  const currentPage = Math.min(gamePage, pageCount);
  const start = (currentPage - 1) * GAMES_PER_PAGE;
  const visibleGames = games.slice(start, start + GAMES_PER_PAGE);
  function open(game: CatalogGame) {
    setEditorSection('details'); setArtworkExpanded(false); setEditorError('');
    setSelected(game); setPackageEdit(null); setTitle(game.title);
    setDescription(game.description || ''); setGenres((game.genres || []).join(', '));
    setHidden(!!game.hidden); setCoverDirectory(game.cover?.directory || '');
    setCoverFile(game.cover?.file || ''); setHeroDirectory(game.hero?.directory || '');
    setHeroFile(game.hero?.file || '');
  }
  async function saveGame(event: React.FormEvent) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setEditorError('');
    try {
      const updated = structuredClone(catalog.catalog);
      const game = updated.games.find(item => item.id === selected.id);
      if (!game) throw new Error('Game is no longer in the catalog.');
      game.title = title.trim(); game.description = description.trim();
      game.genres = genres.split(',').map(item => item.trim()).filter(Boolean);
      game.hidden = hidden;
      const detected = catalog.detected?.games.find(item => item.id === selected.id);
      game.cover = coverDirectory && coverFile.trim() ?
        { directory: coverDirectory, file: coverFile.trim() } : detected?.cover ?? selected.cover ?? null;
      game.hero = heroDirectory && heroFile.trim() ?
        { directory: heroDirectory, file: heroFile.trim() } : detected?.hero ?? selected.hero ?? null;
      await api.updateCatalog(catalog.revision, updated);
      await refresh(); setClosing(true); reportNotice(`${game.title} saved.`);
    } catch (cause) { setEditorError(message(cause)); } finally { setBusy(false); }
  }
  function openPackage(pkg: CatalogPackage, game: CatalogGame) {
    setPackageEdit(pkg); setPkgType(pkg.type); setPkgTitle(pkg.title);
    setPkgGameId(game.id);
    requestAnimationFrame(() => document.getElementById('package-editor')?.scrollIntoView({ block: 'nearest' }));
  }
  async function savePackage(event: React.FormEvent) {
    event.preventDefault(); if (!packageEdit) return;
    setBusy(true); setEditorError('');
    try {
      await api.updatePackage(packageEdit.id, { type: pkgType, title: pkgTitle.trim(), gameId: pkgGameId.trim() });
      await refresh(); setClosing(true);
      reportNotice('Package correction saved.');
    } catch (cause) { setEditorError(message(cause)); } finally { setBusy(false); }
  }
  const coverUrl = selected ? gameArt(selected, artMap) : '';
  return <div className="stack">
    <section className="surface-panel" aria-labelledby="catalog-library-title">
      <div className="toolbar catalog-toolbar">
        <h2 id="catalog-library-title"><Gamepad2 size={18} aria-hidden="true" />Game library</h2>
        <div className="catalog-filters">
          <label className="search-box"><Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Search games or packages" placeholder="Search games or packages"
              value={query} onChange={event => { setQuery(event.target.value); setGamePage(1); }} /></label>
        <div className="filter-pills" role="group" aria-label="Platform filter">
          {(['ALL', 'PS5', 'PS4'] as const).map(item => (
            <button key={item} type="button"
              className={`filter-pill${platformFilter === item ? ' active' : ''}`}
              aria-pressed={platformFilter === item} onClick={() => { setPlatformFilter(item); setGamePage(1); }}>{item === 'ALL' ? 'All platforms' : item}</button>
          ))}
        </div>
        {sourceIds.length > 1 && (
          <div className="folder-filter"><select aria-label="Source folder filter" className="filter-select"
            value={sourceFilter} onChange={event => { setSourceFilter(event.target.value); setGamePage(1); }}>
            <option value="ALL">All folders</option>
            {sourceIds.map(id => <option key={id} value={id}>{id}</option>)}
          </select><ChevronDown size={14} aria-hidden="true" /></div>
        )}
        </div>
      </div>
      <div className="table-scroll"><table><thead><tr><th>GAME</th><th>PLATFORM</th><th>SOURCE</th><th>PACKAGES</th><th>STATUS</th><th></th></tr></thead>
        <tbody>{visibleGames.map(game => {
          const platforms = [...new Set(game.packages.map(pkg => pkg.platform || game.platform || 'PS5'))];
          const dirs = [...new Set(game.packages.map(pkg => pkg.file?.directory).filter(Boolean))];
          return <tr key={game.id} className="editable-game" onClick={event => {
            openerRef.current = event.currentTarget.querySelector('button');
            open(game);
          }}><td><div className="table-game">
            {gameArt(game, artMap) && <img src={gameArt(game, artMap)} alt="" />}
            <div><strong>{game.title}</strong><small>{game.id}</small></div></div></td>
            <td><div className="badge-row">{platforms.map(p => (
              <span key={p} className={`platform-pill platform-${p.toLowerCase()}`}>{p}</span>
            ))}</div></td>
            <td><span className="muted">{dirs.join(', ') || '—'}</span></td>
            <td>{game.packages.length}</td><td><span className={`status-pill${game.hidden ? '' : ' status-ok'}`}>
              {game.hidden ? 'Hidden' : 'Visible'}</span></td><td>
              <button className="table-action" type="button" aria-label={`Edit ${game.title}`} aria-haspopup="dialog">Edit game</button></td></tr>;
        })}</tbody>
      </table>{!games.length && <div className="empty">No matching games.</div>}</div>
      {games.length > 0 && <div className="catalog-page-footer">
        <span className="muted" role="status">{start + 1}–{start + visibleGames.length} of {games.length} {games.length === 1 ? 'game' : 'games'}</span>
        {pageCount > 1 && <nav aria-label="Game library pages">
          <button type="button" className="btn btn-soft btn-small" disabled={currentPage === 1}
            onClick={() => setGamePage(currentPage - 1)}>Previous</button>
          <span>Page {currentPage} of {pageCount}</span>
          <button type="button" className="btn btn-soft btn-small" disabled={currentPage === pageCount}
            onClick={() => setGamePage(currentPage + 1)}>Next</button>
        </nav>}
      </div>}
    </section>
    {selected && <div ref={overlayRef} className="editor-overlay catalog-editor-overlay" onMouseDown={event => {
      if (event.target === event.currentTarget) setClosing(true);
    }}><div className="surface-panel editor-dialog game-editor" id="catalog-editor" inert={closing}
      role="dialog" aria-modal="true" aria-label={`Edit ${selected.title}`} tabIndex={-1}>
      <header className="game-editor-header">
        <div className="game-editor-cover">{coverUrl ? <img src={coverUrl} alt="" /> : <Gamepad2 size={26} />}</div>
        <div className="game-editor-identity"><h2>{selected.title}</h2>
          <small>{[selected.platform, selected.id].filter(Boolean).join(' · ')}</small></div>
        <button type="button" className="game-editor-close" aria-label="Close game editor"
          onClick={() => setClosing(true)}><X size={18} /></button>
      </header>
      <div className="game-editor-nav" role="group" aria-label="Game editor sections">
        <button type="button" aria-pressed={editorSection === 'details'} onClick={() => setEditorSection('details')}>
          <Pencil size={14} />Game details</button>
        <button type="button" aria-pressed={editorSection === 'packages'} onClick={() => setEditorSection('packages')}>
          <Package size={15} />Packages <span>{selected.packages.length}</span></button>
      </div>
      {editorError && <p className="alert" role="alert">{editorError}</p>}
      <div className="game-editor-scroll">
      <form hidden={editorSection !== 'details'} id="game-metadata" onSubmit={event => void saveGame(event)}>
        <div className="form-grid"><label className="field"><span>Game title</span><input value={title} required
          onChange={event => setTitle(event.target.value)} /></label>
          <label className="field"><span>Genres <small>(comma-separated)</small></span><input value={genres}
            onChange={event => setGenres(event.target.value)} /></label></div>
        <label className="field"><span>Description</span><textarea value={description}
          onChange={event => setDescription(event.target.value)} /></label>
        <label className="game-visibility"><EyeOff size={16} /><span>Hide from Store</span>
          <input type="checkbox" role="switch" checked={hidden} onChange={event => setHidden(event.target.checked)} /></label>
        <div className="game-art-settings">
          <button type="button" aria-expanded={artworkExpanded} aria-controls="game-art-fields"
            onClick={() => setArtworkExpanded(open => !open)}>
            <ImageIcon size={16} aria-hidden="true" />Artwork settings
            <span aria-hidden="true">{artworkExpanded ? '▾' : '▸'}</span>
          </button>
          <div className="console-disclosure" id="game-art-fields" inert={!artworkExpanded}>
            <div className="console-disclosure-clip">
        <div className="form-grid"><label className="field"><span>Cover artwork folder</span>
          <select value={coverDirectory} onChange={event => setCoverDirectory(event.target.value)}>
            <option value="">Detected artwork</option>{catalog.artworkRoots.map(root => <option key={root}>{root}</option>)}</select></label>
          <label className="field"><span>Cover file</span><input value={coverFile} placeholder="Optional image file"
            onChange={event => setCoverFile(event.target.value)} /></label>
          <label className="field"><span>Hero artwork folder</span>
            <select value={heroDirectory} onChange={event => setHeroDirectory(event.target.value)}>
              <option value="">Detected artwork</option>{catalog.artworkRoots.map(root => <option key={root}>{root}</option>)}</select></label>
          <label className="field"><span>Hero file</span><input value={heroFile} placeholder="Optional image file"
            onChange={event => setHeroFile(event.target.value)} /></label></div>
            </div>
          </div>
        </div>
      </form>
      {editorSection === 'packages' && <div>
        {!selected.packages.length && <p className="muted">No packages for this game.</p>}
        <div className="game-package-list">{selected.packages.map(pkg => <div className="game-package-row" key={pkg.id}>
          <Package size={16} aria-hidden="true" />
          <div><strong>{pkg.title}</strong><small>{[pkg.type === 'base' ? 'Base game' : pkg.type === 'update' ? 'Update' : 'Add-on',
            pkg.platform || selected.platform, size(pkg.sizeBytes), pkg.file?.directory].filter(Boolean).join(' · ')}</small></div>
          <button className="btn btn-soft btn-small" onClick={() => openPackage(pkg, selected)}
            aria-label={`Edit package ${pkg.title}`}><Pencil size={13} />Edit</button>
        </div>)}</div>
      {packageEdit && <form className="surface-panel panel-pad stack" id="package-editor" style={{ marginTop: 16 }}
        onSubmit={event => void savePackage(event)}><h3>Correct package</h3>
        <div className="form-grid"><label className="field"><span>Package type</span><select value={pkgType}
          onChange={event => setPkgType(event.target.value as typeof pkgType)}>
          <option value="base">Base game</option><option value="update">Update</option>
          <option value="dlc">Add-on</option></select></label>
          <label className="field"><span>Package title</span><input value={pkgTitle}
            onChange={event => setPkgTitle(event.target.value)} /></label>
          <label className="field"><span>Group under game ID</span><input value={pkgGameId}
            onChange={event => setPkgGameId(event.target.value)} /></label></div>
        <div className="panel-actions"><button className="btn btn-primary btn-small" disabled={busy} type="submit">Save package</button>
          <button className="btn btn-soft btn-small" type="button" onClick={() => setPackageEdit(null)}>Cancel</button></div>
      </form>}</div>}
      </div>
      {editorSection === 'details' && <footer className="game-editor-footer">
        <button className="btn btn-soft btn-small" type="button" onClick={() => setClosing(true)}>Cancel</button>
        <button className="btn btn-primary btn-small" disabled={busy} form="game-metadata" type="submit">
          <Save size={15} />{busy ? 'Saving…' : 'Save game'}</button>
      </footer>}
    </div></div>}
  </div>;
}

function ConsoleAccess({ trackDraft, consoles, groups, refresh, reportError, reportNotice }: {
  trackDraft: TrackDraft; consoles: StoreConsole[]; groups: { revision: number; items: StoreGroup[] } | null;
  refresh: () => Promise<void>; reportError: (text: string) => void;
  reportNotice: (text: string, isError?: boolean) => void;
}) {
  const [draftGroups, setDraftGroups] = useState<StoreGroup[]>(groups?.items || []);
  const [busy, setBusy] = useState(false);
  const [zipExpanded, setZipExpanded] = useState(false);
  const [reportIp, setReportIp] = useState(() => sessionStorage.getItem('admin.reportIp') ?? '');
  const [collecting, setCollecting] = useState(false);
  const ftpCheck = useRef<AbortController | null>(null);
  const savedGroups = groups?.items ?? [];
  const groupsDirty = draftGroups.length !== savedGroups.length || draftGroups.some((group, index) => {
    const saved = savedGroups[index];
    return !saved || group.id !== saved.id || group.name !== saved.name ||
      !samePermissions(group.permissions, saved.permissions);
  });
  useDraftWarning(trackDraft, 'access-groups', groupsDirty);
  const previousGroupRevision = useRef(groups?.revision);
  useEffect(() => {
    if (groups?.revision !== previousGroupRevision.current) {
      previousGroupRevision.current = groups?.revision;
      setDraftGroups(groups?.items ?? []);
    }
  }, [groups]);
  useEffect(() => {
    const ip = reportIp.trim();
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) return;
    const controller = new AbortController();
    ftpCheck.current = controller;
    const timer = window.setTimeout(async () => {
      if (controller.signal.aborted) return;
      try {
        const { active } = await api.checkPs5Ftp(ip, controller.signal);
        if (!active && !controller.signal.aborted)
          reportNotice(`FTP is unreachable at ${ip}. Start the PS5 FTP server on port 2121 and check the IP address.`, true);
      } catch (cause) {
        if (!controller.signal.aborted) reportNotice(message(cause), true);
      }
    }, 750);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [reportIp, reportNotice]);
  async function collectReport(event: React.FormEvent) {
    event.preventDefault(); ftpCheck.current?.abort(); setCollecting(true); reportError('');
    try {
      const { archive, availability } = await api.downloadCompatibilityReport(reportIp.trim());
      if (availability === 'ftp-unavailable') {
        reportNotice('Could not read the PS5 status files. Make sure FTP is active on port 2121 and try again.', true);
        return;
      }
      const url = URL.createObjectURL(archive);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'NativeStore-compatibility-report.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      const notices: Record<string, string> = {
        complete: 'Compatibility report downloaded with both PS5 status files.',
        partial: 'Report downloaded, but one PS5 status file was missing. Check report.json before sharing.',
        'no-files': 'Report downloaded, but no PS5 status files exist yet. Open Store for 30 seconds, then collect again.',
      };
      reportNotice(notices[availability] || 'Compatibility report downloaded. Check report.json before sharing.');
    } catch (cause) { reportNotice(message(cause), true); }
    finally { setCollecting(false); }
  }
  async function saveConsole(consoleId: string, patch: Record<string, unknown>) {
    setBusy(true); reportError('');
    try { await api.updateConsole(consoleId, patch); await refresh(); reportNotice('Console access saved.'); }
    catch (cause) { reportError(message(cause)); } finally { setBusy(false); }
  }
  async function saveGroups() {
    if (!groups) return;
    setBusy(true); reportError('');
    try { await api.updateGroups(groups.revision, draftGroups); await refresh(); reportNotice('Groups saved.'); }
    catch (cause) { reportError(message(cause)); } finally { setBusy(false); }
  }
  function addGroup() {
    const used = new Set(draftGroups.map(item => item.id));
    let number = 1; while (used.has(`group-${number}`)) number++;
    setDraftGroups([...draftGroups, { id: `group-${number}`, name: `New group ${number}`, permissions: ['catalog.read'] }]);
  }
  return <div className="stack"><section className="surface-panel console-list-panel">
    <h2 className="console-list-title"><Ps5Console size={18} />Registered consoles <span className="console-count">{consoles.length}</span></h2>
    <div className="list-grid console-grid">{consoles.map(item =>
      <ConsoleCard key={item.consoleId} trackDraft={trackDraft} item={item} groups={groups?.items ?? []} busy={busy}
        save={patch => void saveConsole(item.consoleId, patch)} />)}
      </div>
    {!consoles.length && <p className="console-list-empty">Connect a console to the Store to see it here.</p>}
    </section>
    <form className="surface-panel firmware-report" aria-labelledby="firmware-report-title"
      onSubmit={event => void collectReport(event)}>
      <h2 id="firmware-report-title"><FileText size={17} aria-hidden="true" /> Firmware compatibility report</h2>
      <p id="firmware-report-help">If the original Store is blank or says “Can’t load,” leave it open for
        30 seconds. Then start FTP on your PS5 on port <strong>2121</strong>.</p>
      <div className="firmware-report-controls">
        <label className="field"><span>PS5 LAN IP address</span><input value={reportIp} disabled={collecting}
          onChange={event => {
            setReportIp(event.target.value);
            sessionStorage.setItem('admin.reportIp', event.target.value);
          }} inputMode="decimal"
          aria-describedby="firmware-report-help" placeholder="e.g. 192.168.1.42" required /></label>
        <button className="btn btn-primary btn-small" disabled={collecting} type="submit">
          {collecting ? <LoaderCircle className="spin" size={15} aria-hidden="true" /> :
            <Download size={15} aria-hidden="true" />}
          {collecting ? 'Collecting…' : 'Download report'}
        </button>
      </div>
      <div className="firmware-report-details">
        <button type="button" aria-expanded={zipExpanded} aria-controls="firmware-zip-contents"
          onClick={() => setZipExpanded(open => !open)}>
          <span aria-hidden="true">{zipExpanded ? '▾' : '▸'}</span> What’s in the ZIP?
        </button>
        <div id="firmware-zip-contents" className="console-disclosure" inert={!zipExpanded}>
          <div className="console-disclosure-clip">
            <p>Only validated status fields are collected. Check <code>report.json</code> for missing files before sharing.</p>
          </div>
        </div>
      </div>
    </form>
    <section className="surface-panel access-groups" aria-labelledby="access-groups-title">
      <div className="access-groups-heading">
        <div><h2 id="access-groups-title"><Users size={17} aria-hidden="true" /><span><UnsavedMark changed={groupsDirty} />Access groups</span></h2>
          <p>Assigned consoles share these permissions. Enable Browse catalog so they can connect.</p></div>
        <div className="panel-actions">
          <button className="btn btn-soft btn-small" disabled={busy} onClick={addGroup}><Plus size={14} />Add group</button>
          <button className="btn btn-primary btn-small" disabled={busy} onClick={() => void saveGroups()}><Save size={14} />Save groups</button>
        </div>
      </div>
      {!draftGroups.length && <p>Add a group to give multiple consoles the same permissions.</p>}
      <div className="group-list">{draftGroups.map((group, index) => {
        const saved = savedGroups.find(row => row.id === group.id);
        return <div className="group-row" key={group.id}>
          <label className="field"><span><UnsavedMark changed={!saved || saved.name !== group.name} />Group name</span><input value={group.name} maxLength={80}
            onChange={event => setDraftGroups(current => current.map((row, i) => i === index ?
              { ...row, name: event.target.value } : row))} /></label>
          <div className="group-switches">{(['catalog.read', 'package.download'] as const).map(permission =>
            <label key={permission}><input type="checkbox" role="switch" checked={group.permissions.includes(permission)}
              onChange={event => setDraftGroups(current => current.map((row, i) => i === index ?
                { ...row, permissions: event.target.checked ? [...row.permissions, permission] :
                  row.permissions.filter(value => value !== permission) } : row))} />
              <span><UnsavedMark changed={!!saved && saved.permissions.includes(permission) !== group.permissions.includes(permission)} />
                {permission === 'catalog.read' ? 'Browse catalog' : 'Download packages'}</span></label>)}</div>
          <button className="group-remove" aria-label={`Remove ${group.name || group.id}`}
            onClick={() => setDraftGroups(current => current.filter(row => row.id !== group.id))}>
            <Trash2 size={14} aria-hidden="true" />Remove</button>
        </div>;
      })}</div>
    </section>
  </div>;
}

function ConsoleCard({ trackDraft, item, groups, busy, save }: {
  trackDraft: TrackDraft; item: StoreConsole; groups: StoreGroup[]; busy: boolean;
  save: (patch: Record<string, unknown>) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = `console-settings-${item.consoleId}`;
  const [name, setName] = useState(item.name ?? '');
  const [approved, setApproved] = useState(item.approved);
  const [speed, setSpeed] = useState(item.speedLimitMbps);
  const [selectedGroups, setSelectedGroups] = useState(item.groups);
  const [permissions, setPermissions] = useState(item.permissions);
  const dirty = name.trim() !== (item.name ?? '') || approved !== item.approved ||
    speed !== item.speedLimitMbps || !samePermissions(selectedGroups, item.groups) ||
    !samePermissions(permissions, item.permissions);
  useDraftWarning(trackDraft, item.consoleId, dirty);
  const serverFields = JSON.stringify([item.name, item.approved, item.speedLimitMbps,
    item.groups, item.permissions]);
  const previousServer = useRef({ consoleId: item.consoleId, name: item.name ?? '',
    approved: item.approved, speed: item.speedLimitMbps,
    groups: [...item.groups], permissions: [...item.permissions] });
  useEffect(() => {
    const previous = previousServer.current;
    const differentConsole = item.consoleId !== previous.consoleId;
    const sameList = (left: string[], right: string[]) =>
      left.length === right.length && left.every((value, index) => value === right[index]);
    // Refresh each untouched field without erasing edits during scan polling.
    if (differentConsole || name === previous.name) setName(item.name ?? '');
    if (differentConsole || approved === previous.approved) setApproved(item.approved);
    if (differentConsole || speed === previous.speed) setSpeed(item.speedLimitMbps);
    if (differentConsole || sameList(selectedGroups, previous.groups)) setSelectedGroups(item.groups);
    if (differentConsole || sameList(permissions, previous.permissions)) setPermissions(item.permissions);
    previousServer.current = { consoleId: item.consoleId, name: item.name ?? '',
      approved: item.approved, speed: item.speedLimitMbps,
      groups: [...item.groups], permissions: [...item.permissions] };
  }, [item.consoleId, serverFields]);
  const needsGroupChoice = selectedGroups.length > 1 ||
    selectedGroups.some(id => !groups.some(group => group.id === id));
  const groupManaged = selectedGroups.length > 0;
  const assignedGroups = groups.filter(group => selectedGroups.includes(group.id));
  const effectivePermissions = new Set(groupManaged ?
    assignedGroups.flatMap(group => group.permissions) : permissions);
  const downloadWithoutBrowse = effectivePermissions.has('package.download') &&
    !effectivePermissions.has('catalog.read');
  return <div className="list-card console-card">
    <button type="button" className="console-card-head" aria-expanded={expanded}
      aria-controls={panelId} onClick={() => setExpanded(open => !open)}>
      <strong className="console-card-id" title={item.consoleId}><UnsavedMark changed={dirty} />{item.name || item.consoleId}</strong>
      <span className={`status-pill${item.approved && !item.revoked ? ' status-ok' : ''}`}>
        {item.revoked ? 'Revoked' : item.approved ? 'Approved' : 'Waiting'}</span>
    </button>
    <div id={panelId} className="console-disclosure" inert={!expanded}>
      <div className="console-disclosure-clip">
    <div className="console-card-body">
      <small className="console-full-id">Console ID · {item.consoleId}</small>
      <label className="field"><span><UnsavedMark changed={name.trim() !== (item.name ?? '')} />Console name</span><input value={name} maxLength={80}
        placeholder="e.g. Living room PS5" onChange={event => setName(event.target.value)} /></label>
      <div className="console-bandwidth">
        <label className="field"><span><UnsavedMark changed={speed !== item.speedLimitMbps} />Download limit</span>
          <span className="console-rate"><input type="number" min={1} max={10000}
            value={speed || ''} onChange={event => setSpeed(Number(event.target.value))} />
            <span>Mb/s</span></span>
        </label>
        <div className="console-presets" role="group" aria-label="Download limit presets">
          {[100, 250, 500, 750, 1000].map(limit => <button key={limit} type="button"
            aria-label={`${limit} Mb/s`} aria-pressed={speed === limit}
            onClick={() => setSpeed(limit)}>{limit} Mb/s</button>)}
        </div>
      </div>
      <fieldset className="console-permissions">
        <legend>Permissions for this console</legend>
        <label className="permission-option">
          <ShieldCheck size={17} aria-hidden="true" />
          <span><strong><UnsavedMark changed={approved !== item.approved} />Approve store access</strong>
            <small>Allow this console to connect to the Store with its assigned permissions.</small></span>
          <input type="checkbox" role="switch" disabled={item.revoked} checked={approved}
            onChange={event => setApproved(event.target.checked)} />
        </label>
        {(['catalog.read', 'package.download'] as const).map(permission => {
          const browse = permission === 'catalog.read';
          const Icon = browse ? FolderOpen : Download;
          return <label className="permission-option" key={permission}>
            <Icon size={17} aria-hidden="true" />
            <span><strong><UnsavedMark changed={!groupManaged && permissions.includes(permission) !== item.permissions.includes(permission)} />{browse ? 'Browse catalog' : 'Download packages'}</strong>
              <small>{groupManaged ? `Managed by ${assignedGroups.map(group => group.name).join(', ') || 'access group'}` :
                browse ? 'View games in the Store.' : 'Download games from the catalog.'}</small></span>
            <input type="checkbox" role="switch" disabled={groupManaged} checked={effectivePermissions.has(permission)}
              onChange={event => setPermissions(current => event.target.checked ?
                [...current, permission] : current.filter(value => value !== permission))} />
          </label>;
        })}
      </fieldset>
      <label className="field"><span><UnsavedMark changed={!samePermissions(selectedGroups, item.groups)} />Access group</span>
        <select value={needsGroupChoice ? ':choose' : selectedGroups[0] ?? ''}
          onChange={event => setSelectedGroups(event.target.value ? [event.target.value] : [])}>
          {needsGroupChoice && <option value=":choose" disabled>Choose one group or no group</option>}
          <option value="">No group</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select>
      </label>
    {downloadWithoutBrowse && <p className="hint" role="alert">{groupManaged ?
      'Download requires Browse. Enable Browse in the access group or choose a different group.' :
      'Download requires Browse. Enable it before saving.'}</p>}
    <div className="panel-actions"><button className="btn btn-primary btn-small" disabled={busy || item.revoked || needsGroupChoice || downloadWithoutBrowse || !Number.isInteger(speed) || speed < 1 || speed > 10000}
      onClick={() => save({ name: name.trim(), approved, speedLimitMbps: speed, groups: selectedGroups, permissions })}>Save changes</button></div>
    </div>
      </div>
    </div>
  </div>;
}
