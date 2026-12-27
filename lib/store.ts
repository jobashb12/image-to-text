// The list of images and the one-at-a-time reading queue. Lives outside React, so a reading
// in progress never depends on what happens to be on screen.
import { Cancelled, read, stop, turned, type Lang, type Stage, type Word } from './ocr';

export const LANGS: [Lang, string][] = [
  ['auto', 'Detect automatically'], ['eng', 'English'], ['urd', 'Urdu'], ['eng+urd', 'English and Urdu'],
];
const MAX_BYTES = 40 * 1024 * 1024;

export interface Item {
  id: number;
  name: string;
  bitmap: ImageBitmap;
  url: string;
  lang: Lang;
  status: 'waiting' | 'reading' | 'done' | 'failed';
  stage: Stage;
  progress: number;
  text: string;
  words: Word[];
  edited: boolean;
  rotating?: boolean;
  turnedByHand?: boolean;
}

export interface State {
  items: Item[];
  active: Item | null;
  defaultLang: Lang;
  toast: { message: string; id: number } | null;
}

const initial: State = { items: [], active: null, defaultLang: 'auto', toast: null };
let state = initial;
let running: Item | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getState = () => state;
export const getServerState = () => initial;

function set(change: Partial<State>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}
const find = (id: number) => state.items.find((i) => i.id === id);
function setItems(items: Item[], activeId = state.active?.id) {
  set({ items, active: items.find((i) => i.id === activeId) ?? null });
}
function patch(id: number, change: Partial<Item>) {
  setItems(state.items.map((i) => (i.id === id ? { ...i, ...change } : i)));
}

export function toast(message: string) {
  set({ toast: { message, id: nextId++ } });
}

export const saved = {
  get: (key: string) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } },
};
export function restoreLang() {
  const lang = LANGS.find(([value]) => value === saved.get('lang'))?.[0];
  if (lang) set({ defaultLang: lang });
}
export function setDefaultLang(lang: Lang) {
  saved.set('lang', lang);
  set({ defaultLang: lang });
}

// ---------- adding and removing ----------
async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch {
    // SVG and a few other formats only load through an <img>
    const img = new Image();
    const src = URL.createObjectURL(file);
    try {
      img.src = src;
      await img.decode();
      const canvas = new OffscreenCanvas(img.naturalWidth || 1000, img.naturalHeight || 1000);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.transferToImageBitmap();
    } finally {
      URL.revokeObjectURL(src);
    }
  }
}

export async function addFiles(list: Iterable<File>) {
  const problems: string[] = [];
  let first = true;
  for (const file of [...list]) {
    const name = file.name || 'Pasted image';
    if (file.type && !file.type.startsWith('image/')) { problems.push(`${name} is not an image`); continue; }
    if (file.size > MAX_BYTES) { problems.push(`${name} is larger than 40 MB`); continue; }
    try {
      const bitmap = await decode(file);
      const item: Item = {
        id: nextId++, name, bitmap, url: URL.createObjectURL(file), lang: state.defaultLang,
        status: 'waiting', stage: 'start', progress: 0, text: '', words: [], edited: false,
      };
      setItems([...state.items, item], first ? item.id : undefined);
      first = false;
      void work();
    } catch {
      problems.push(`${name} could not be opened. Try a JPG or PNG`);
    }
  }
  if (problems.length === 1) toast(`${problems[0]}.`);
  else if (problems.length) toast(`${problems.length} files could not be added. Use JPG or PNG images up to 40 MB.`);
}

export const show = (id: number) => setItems(state.items, id);

export function remove(id: number) {
  const index = state.items.findIndex((i) => i.id === id);
  const item = state.items[index];
  if (!item) return;
  if (item.edited && !confirm('Remove this image and the changes you made to its text?')) return;
  const items = state.items.filter((i) => i.id !== id);
  const next = state.active?.id === id ? (items[index] ?? items[index - 1])?.id : state.active?.id;
  URL.revokeObjectURL(item.url);
  if (running?.id === id) stop(); else item.bitmap.close();
  setItems(items, next);
}

// ---------- reading, one image at a time ----------
async function work() {
  if (running) return;
  const item = state.active?.status === 'waiting' ? state.active : state.items.find((i) => i.status === 'waiting');
  if (!item) return;
  const { id, bitmap } = item;
  running = item;
  patch(id, { status: 'reading', stage: 'start', progress: 0 });
  try {
    const result = await read(bitmap, item.lang, (stage, progress) => {
      if (find(id)?.status === 'reading') patch(id, { stage, progress });
    }, !item.turnedByHand);
    let upright: Partial<Item> = {};
    const before = find(id);
    if (result.bitmap && before) {
      const blob = await turned(result.bitmap, 0).convertToBlob({ type: 'image/png' });
      URL.revokeObjectURL(before.url);
      upright = { bitmap: result.bitmap, url: URL.createObjectURL(blob) };
    }
    // Skipped when it was sent back to the queue in the meantime, by Rotate or another language.
    if (find(id)?.status === 'reading') patch(id, { ...upright, status: 'done', text: result.text, words: result.words, edited: false });
    else if (upright.url) URL.revokeObjectURL(upright.url);
  } catch (error) {
    if (!(error instanceof Cancelled)) {
      console.error(error);
      stop();
      if (find(id)) patch(id, { status: 'failed' });
    }
  }
  running = null;
  if (!find(id)) bitmap.close();
  void work();
}

/** Puts an image back in the queue. Returns false when the person wants to keep their edits. */
function readAgain(id: number, change: Partial<Item> = {}) {
  const wasRunning = running?.id === id;
  patch(id, { ...change, status: 'waiting', edited: false, text: '', words: [] });
  if (wasRunning) stop(); // work() picks it up again as soon as it has stopped
  void work();
}

export const retry = (id: number) => readAgain(id);

export function changeLang(id: number, lang: Lang) {
  if (find(id)?.edited && !confirm('Read the image again? The changes you made to the text will be lost.')) return;
  readAgain(id, { lang });
  setDefaultLang(lang);
}

export async function rotate(id: number) {
  const item = find(id);
  if (!item || item.rotating) return;
  if (item.edited && !confirm('Rotate and read again? The changes you made to the text will be lost.')) return;
  patch(id, { rotating: true });
  try {
    const canvas = turned(item.bitmap, 90);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const now = find(id);
    if (!now) return;
    URL.revokeObjectURL(now.url);
    // The old bitmap may still be in use by a reading in progress, so it is left to the browser to free.
    // From now on the person decides which way is up.
    readAgain(id, { bitmap: canvas.transferToImageBitmap(), url: URL.createObjectURL(blob), turnedByHand: true });
  } catch (error) {
    console.error(error);
    toast('The image could not be rotated.');
  } finally {
    if (find(id)) patch(id, { rotating: false });
  }
}

export const edit = (id: number, text: string) => patch(id, { text, edited: true });
