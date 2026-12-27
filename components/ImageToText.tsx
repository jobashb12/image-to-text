'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { addFiles, getServerState, getState, restoreLang, rotate, saved, subscribe } from '@/lib/store';
import { pasteFromClipboard, useNewVersion, usePasteAndDrop } from './hooks';
import { Icon } from './Icon';
import { StartScreen } from './StartScreen';
import { TextPane } from './TextPane';
import { Thumbs } from './Thumbs';

function switchTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  saved.set('theme', root.dataset.theme);
}

const never = () => () => {};
const useBrowser = (test: () => boolean, onServer: boolean) => useSyncExternalStore(never, test, () => onServer);

export function ImageToText() {
  const { items, active, defaultLang, toast } = useSyncExternalStore(subscribe, getState, getServerState);
  const input = useRef<HTMLInputElement>(null);
  const dragging = usePasteAndDrop();
  const newVersion = useNewVersion();
  const isMac = useBrowser(() => /Mac|iPhone|iPad/.test(navigator.platform), false);
  const canPaste = useBrowser(() => !!navigator.clipboard?.read, true);
  const [hiddenToast, setHiddenToast] = useState(0);
  const browse = () => input.current?.click();

  useEffect(restoreLang, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setHiddenToast(toast.id), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <div className={active ? 'page working' : 'page'}>
      <header className="top">
        <h1 className="brand"><img src="/favicon.svg" alt="" width={30} height={30} />Image to Text</h1>
        <button className="icon-btn" id="theme" type="button" aria-label="Switch between light and dark" title="Light / dark" onClick={switchTheme}><Icon name="theme" /></button>
      </header>

      {newVersion && (
        <div className="update" id="update" role="status">
          <span>A newer version of this app is ready.</span>
          <button className="btn small primary" id="reload" type="button" onClick={() => location.reload()}>Refresh now</button>
        </div>
      )}

      <main>
        {active ? (
          <section className="work" id="work">
            <Thumbs items={items} activeId={active.id} canPaste={canPaste} onBrowse={browse} onPaste={pasteFromClipboard} />
            <div className="panes">
              <section className="pane" aria-label="Image">
                <div className="pane-head">
                  <h2 className="file" id="file" title={active.name}>{active.name}</h2>
                  <button className="btn small" id="rotate" type="button" title="Turn the image if it is sideways" onClick={() => rotate(active.id)}><Icon name="rotate" />Rotate</button>
                </div>
                <div className="preview"><img id="preview" src={active.url} alt="Selected image" /></div>
              </section>
              <TextPane key={active.id} item={active} />
            </div>
          </section>
        ) : (
          <StartScreen lang={defaultLang} isMac={isMac} canPaste={canPaste} onBrowse={browse} onPaste={pasteFromClipboard} />
        )}
      </main>

      {dragging && <div className="overlay" id="overlay"><p>Drop to read the text</p></div>}
      <div className={toast && toast.id !== hiddenToast ? 'toast show' : 'toast'} id="toast" role="status" aria-live="polite">{toast?.message}</div>
      <input ref={input} type="file" id="input" accept="image/*" multiple hidden onChange={(e) => { void addFiles(e.target.files ?? []); e.target.value = ''; }} />
      <noscript>Please turn on JavaScript to use this page.</noscript>
    </div>
  );
}
