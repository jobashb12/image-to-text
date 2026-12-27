import { useEffect, useEffectEvent, useState } from 'react';
import { addFiles, getState, toast } from '@/lib/store';

const isTouch = () => matchMedia('(pointer: coarse)').matches;
// On a phone a new screenshot is saved to the gallery, not copied, so Paste often has nothing to use.
const noImage = () => (isTouch()
  ? 'No copied image found. To use a saved screenshot, press “Choose images” or “Add images”.'
  : 'There is no image to paste. Take a screenshot or copy an image first.');

export async function pasteFromClipboard() {
  try {
    const files: File[] = [];
    for (const entry of await navigator.clipboard.read()) {
      const type = entry.types.find((t) => t.startsWith('image/'));
      if (type) files.push(new File([await entry.getType(type)], 'Pasted image.png', { type }));
    }
    if (files.length) void addFiles(files);
    else toast(noImage());
  } catch {
    toast(isTouch()
      ? 'The browser did not allow pasting. Press “Choose images” or “Add images” instead.'
      : 'The browser blocked pasting. Press Ctrl+V instead.');
  }
}

/** Ctrl+V and dropping files work anywhere on the page. Returns whether files are being dragged over it. */
export function usePasteAndDrop() {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const events = new AbortController();
    const options = { signal: events.signal };
    addEventListener('paste', (event) => {
      const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        event.preventDefault();
        void addFiles(files);
      } else if (!(event.target instanceof HTMLTextAreaElement)) toast(noImage());
    }, options);

    let depth = 0;
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].some((t) => t === 'Files' || t === 'text/uri-list');
    addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); depth++; setDragging(true); } }, options);
    addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; } }, options);
    addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } }, options);
    addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (e.dataTransfer!.files.length) void addFiles(e.dataTransfer!.files);
      else toast('Save that image to your computer first, then drop it here.');
    }, options);
    addEventListener('beforeunload', (e) => { if (getState().items.some((i) => i.edited)) e.preventDefault(); }, options);
    return () => events.abort();
  }, []);
  return dragging;
}

/**
 * An open tab keeps running the code it started with, so look for a newer version whenever it is
 * used again. An empty page refreshes by itself; otherwise this returns true and the person decides.
 */
export function useNewVersion() {
  const [ready, setReady] = useState(false);
  const check = useEffectEvent(async () => {
    const version = await fetch('/version', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    if (!version || version === process.env.NEXT_PUBLIC_VERSION) return;
    if (getState().items.length) setReady(true);
    else location.reload();
  });
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return; // next dev updates the page by itself
    const events = new AbortController();
    addEventListener('focus', () => void check(), { signal: events.signal });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); }, { signal: events.signal });
    return () => events.abort();
  }, []);
  return ready;
}
