import { useEffect, useRef, useState } from 'react';
import { ArrowUp, CheckCircle2, ChevronRight, Folder, FolderOpen, FolderPlus, HardDrive, LoaderCircle, Save, Trash2, X } from 'lucide-react';
import { api } from './api';
import type { DirectoryCheckResult, PackageSource, SourcesResponse } from './api';

interface DraftSource {
  key: string;
  id: string;
  path: string;
  check?: DirectoryCheckResult | null;
  checking?: boolean;
  checkError?: string;
  original?: PackageSource;
}

const errorMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'Request failed.';

export default function Sources({
  onSaved,
  reportError,
  reportNotice,
}: {
  onSaved: () => Promise<void>;
  reportError: (text: string) => void;
  reportNotice: (text: string) => void;
}) {
  const [info, setInfo] = useState<SourcesResponse | null>(null);
  const [rows, setRows] = useState<DraftSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pickerRowKey, setPickerRowKey] = useState<string | null>(null);
  const [pickerPath, setPickerPath] = useState('');
  const [pickerInput, setPickerInput] = useState('');
  const [pickerParent, setPickerParent] = useState('');
  const [pickerEntries, setPickerEntries] = useState<string[]>([]);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [pickerError, setPickerError] = useState('');
  const pickerReq = useRef(0);
  const nextKey = useRef(1);

  async function load() {
    setLoading(true);
    try {
      const data = await api.sources();
      setInfo(data);
      setRows(
        data.sources.map(src => ({
          key: `src-${nextKey.current++}`,
          original: src,
          id: src.id,
          path: src.path,
        }))
      );
    } catch (cause) {
      reportError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function addRow() {
    setRows(current => [
      ...current,
      { key: `src-${nextKey.current++}`, id: '', path: '' },
    ]);
  }

  function removeRow(key: string) {
    setRows(current => (current.length > 1 ? current.filter(r => r.key !== key) : current));
  }

  function updateRow(key: string, patch: Partial<DraftSource>) {
    setRows(current => current.map(r => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function checkRow(key: string, overridePath?: string) {
    const target = rows.find(r => r.key === key);
    const dir = (overridePath ?? target?.path ?? '').trim();
    if (!dir) {
      updateRow(key, { check: null, checkError: 'Enter or browse to a folder path first.' });
      return;
    }
    function finishCheck(patch: Partial<DraftSource>) {
      setRows(current => current.map(row => row.key === key && row.path.trim() === dir ?
        { ...row, ...patch, checking: false } : row));
    }
    updateRow(key, { checking: true, checkError: '' });
    try {
      const result = await api.checkDirectory(dir, true);
      finishCheck({
        check: result,
        path: result.readable ? result.path : dir,
        checkError: result.readable ? '' : result.message,
      });
    } catch (cause) {
      finishCheck({ check: null, checkError: errorMessage(cause) });
    }
  }

  async function navigatePicker(targetPath: string) {
    const reqId = ++pickerReq.current;
    setPickerBusy(true);
    setPickerError('');
    try {
      const result = await api.listDirectories(targetPath);
      if (reqId !== pickerReq.current) return;
      setPickerPath(result.path);
      setPickerInput(result.path);
      setPickerParent(result.parent);
      setPickerEntries(result.entries);
    } catch (cause) {
      if (reqId !== pickerReq.current) return;
      setPickerError(errorMessage(cause));
      setPickerEntries([]);
    } finally {
      if (reqId === pickerReq.current) setPickerBusy(false);
    }
  }

  function openPicker(row: DraftSource) {
    setPickerPath(''); setPickerParent('');
    setPickerRowKey(row.key);
    const start = row.path.trim() || info?.homeDirectory || info?.roots?.[0] || '/';
    setPickerInput(start);
    void navigatePicker(start);
  }

  function selectPickedFolder() {
    if (!pickerRowKey || !pickerPath || pickerError || pickerBusy || pickerInput !== pickerPath) return;
    const key = pickerRowKey;
    const chosen = pickerPath;
    updateRow(key, { path: chosen, check: null, checkError: '' });
    setPickerRowKey(null);
    void checkRow(key, chosen);
  }

  async function saveSources(event: React.FormEvent) {
    event.preventDefault();
    const cleaned = rows.map(r => ({ id: r.id.trim(), path: r.path.trim() }));
    if (!cleaned.length || cleaned.some(r => !r.path)) {
      reportError('Every source folder must have a path.');
      return;
    }
    setSaving(true);
    reportError('');
    reportNotice('');
    try {
      const result = await api.updateSources(cleaned);
      setInfo(current => (current ? { ...current, sources: result.sources } : current));
      setRows(
        result.sources.map(src => ({
          key: `src-${nextKey.current++}`,
          original: src,
          id: src.id,
          path: src.path,
        }))
      );
      await onSaved();
      const total = result.scan?.indexed ?? result.sources.reduce((n, s) => n + (s.indexedPackages || 0), 0);
      reportNotice(
        `Saved ${result.sources.length} source folder${result.sources.length === 1 ? '' : 's'} live and scanned ${total} packages.`
      );
    } catch (cause) {
      reportError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!pickerRowKey) return;
    const opener = document.activeElement;
    document.getElementById('picker-location')?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setPickerRowKey(null);
    }
    document.addEventListener('keydown', onKey);
    return () => {
      pickerReq.current++;
      document.removeEventListener('keydown', onKey);
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [pickerRowKey]);

  if (loading) {
    return (
      <div className="inline-loading">
        <LoaderCircle className="spin" size={16} /> Loading package folders…
      </div>
    );
  }

  return (
    <div className="stack">
      <form className="surface-panel sources-panel" onSubmit={event => void saveSources(event)}>
        <div className="sources-heading">
          <div>
            <h2><FolderOpen size={18} aria-hidden="true" />Package folders <span>{rows.length}</span></h2>
            <p>Save your folders to scan them and their subfolders for PS5 and PS4 packages.</p>
          </div>
          <div className="panel-actions">
            <button className="btn btn-soft btn-small" type="button" onClick={addRow} disabled={saving || rows.length >= 32}>
              <FolderPlus size={15} /> Add folder
            </button>
            <button className="btn btn-primary btn-small" type="submit" disabled={saving}>
              {saving ? <LoaderCircle className="spin" size={15} /> : <Save size={15} />}
              {saving ? 'Saving & scanning…' : 'Save & rescan'}
            </button>
          </div>
        </div>

        <div className="source-list">
          {rows.map(row => {
            const changed = !row.original || row.path !== row.original.path || row.id !== row.original.id;
            const live = changed ? undefined : row.original;
            const check = row.check;
            const breakdown: string[] = [];
            if (check?.ps5Packages) breakdown.push(`${check.ps5Packages} PS5`);
            if (check?.ps4Packages) breakdown.push(`${check.ps4Packages} PS4`);
            return (
              <fieldset className="source-row" key={row.key} disabled={saving} aria-label={row.id || 'New source folder'}>
                <div className="source-row-top">
                  <label className="field source-id-field">
                    <span>{row.id !== row.original?.id && <b className="unsaved-mark" title="Unsaved change">*</b>}Source name</span>
                    <input
                      value={row.id}
                      maxLength={40}
                      placeholder="Auto-generated"
                      onChange={event => updateRow(row.key, { id: event.target.value })}
                    />
                  </label>
                  <label className="field source-path-field">
                    <span>{row.path !== row.original?.path && <b className="unsaved-mark" title="Unsaved change">*</b>}Folder path</span>
                    <input
                      value={row.path}
                      required
                      placeholder="Browse or paste a server path"
                      onChange={event =>
                        updateRow(row.key, { path: event.target.value, checking: false, check: null, checkError: '' })
                      }
                    />
                  </label>
                  <div className="source-row-actions">
                    <button
                      className="btn btn-soft btn-small"
                      type="button"
                      onClick={() => openPicker(row)}
                      disabled={saving}
                    >
                      <FolderOpen size={14} /> Browse
                    </button>
                    <button
                      className="btn btn-soft btn-small"
                      type="button"
                      onClick={() => void checkRow(row.key)}
                      disabled={saving || row.checking}
                    >
                      {row.checking ? <LoaderCircle className="spin" size={14} /> : <CheckCircle2 size={14} />}
                      Check
                    </button>
                    <button
                      className="btn btn-soft btn-small"
                      type="button"
                      onClick={() => removeRow(row.key)}
                      disabled={saving || rows.length <= 1}
                      title={rows.length <= 1 ? 'At least one folder is required' : 'Remove folder'}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <div className="source-row-meta">
                  {!check && !live && !row.checkError && <span className="muted">{row.checking ? 'Checking folder…' : 'Unsaved folder'}</span>}
                  {row.checkError && <span className="status-pill">{row.checkError}</span>}
                  {check && check.readable && (
                    <span className="status-pill status-ok">
                      ✓ Readable · {check.pkgFilesTotal ?? 0}
                      {check.pkgFilesTruncated ? '+' : ''} PKGs
                      {breakdown.length ? ` (${breakdown.join(', ')})` : ''}
                    </span>
                  )}
                  {!check && !row.checkError && live && (
                    <span className={`status-pill${live.readable ? ' status-ok' : ''}`}>
                      {live.readable
                        ? `✓ Active · ${live.indexedPackages ?? 0} indexed (${live.ps5Packages ?? 0} PS5, ${live.ps4Packages ?? 0} PS4)`
                        : `⚠ ${live.message}`}
                    </span>
                  )}
                </div>
              </fieldset>
            );
          })}
        </div>
        <details className="source-help">
          <summary>Source names and network paths</summary>
          <p>Keep source names stable to preserve package IDs and Store layout pins. For a network share,
            use a path the server account can read.</p>
        </details>
      </form>

      {pickerRowKey && (
        <div
          className="editor-overlay"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setPickerRowKey(null);
          }}
        >
          <div className="surface-panel panel-pad picker-dialog" role="dialog" aria-modal="true" aria-label="Choose folder">
            <div className="panel-heading">
              <div>
                <h2><FolderOpen size={18} aria-hidden="true" />Choose a package folder</h2>
                <p>Browse folders on the Store server.</p>
              </div>
              <button className="game-editor-close" type="button" aria-label="Close folder picker" onClick={() => setPickerRowKey(null)}>
                <X size={17} />
              </button>
            </div>

            {info?.roots && info.roots.length > 0 && (
              <div className="panel-actions" style={{ marginTop: 14 }}>
                {info.roots.map(drive => (
                  <button
                    key={drive}
                    type="button"
                    className="btn btn-soft btn-small"
                    onClick={() => void navigatePicker(drive)}
                  >
                    <HardDrive size={14} />{drive}
                  </button>
                ))}
              </div>
            )}

            <div className="picker-path-bar">
              <input
                id="picker-location" value={pickerInput}
                onChange={event => setPickerInput(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void navigatePicker(pickerInput);
                  }
                }}
                aria-label="Folder path"
              />
              <button
                className="btn btn-soft btn-small"
                type="button"
                onClick={() => void navigatePicker(pickerInput)}
                disabled={pickerBusy}
              >
                Go
              </button>
            </div>

            {pickerError && <div className="alert" role="alert">{pickerError}</div>}

            <div className="picker-list">
              {pickerBusy && (
                <div className="inline-loading">
                  <LoaderCircle className="spin" size={15} /> Opening folder…
                </div>
              )}
              {!pickerBusy && !pickerEntries.length && !pickerError && (
                <div className="empty" style={{ padding: 24 }}>
                  No subfolders here. You can select this folder.
                </div>
              )}
              {!pickerBusy &&
                pickerEntries.map(name => {
                  const sep = pickerPath.includes('\\') ? '\\' : '/';
                  const next = pickerPath.replace(/[\\/]$/, '') + sep + name;
                  return (
                    <button
                      key={name}
                      type="button"
                      className="picker-entry"
                      onClick={() => void navigatePicker(next)}
                    >
                      <Folder size={15} /><span>{name}</span><ChevronRight size={14} />
                    </button>
                  );
                })}
            </div>

            <div className="panel-actions" style={{ justifyContent: 'space-between', marginTop: 16 }}>
              <button
                className="btn btn-soft btn-small"
                type="button"
                disabled={pickerBusy || !pickerParent || pickerParent === pickerPath}
                onClick={() => void navigatePicker(pickerParent)}
              >
                <ArrowUp size={14} />Up one folder
              </button>
              <button
                className="btn btn-primary btn-small"
                type="button"
                disabled={pickerBusy || !!pickerError || !pickerPath || pickerInput !== pickerPath}
                onClick={selectPickedFolder}
              >
                Select this folder
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
