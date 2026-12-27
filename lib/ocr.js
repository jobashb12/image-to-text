// Everything about reading text from an image. Runs fully in the browser.
const url = (path) => new URL(`/${path}`, window.location.origin).href;

let library = null;
/** Loads Tesseract.js once, the first time an image is read. */
function loadLibrary() {
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url('vendor/tesseract.min.js');
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => {
      library = null; // so that "Try again" really tries again
      script.remove();
      reject(new Error('The text reader could not be loaded'));
    };
    document.head.append(script);
  });
  return library;
}
const MAX_PIXELS = 14e6;
const MAX_SIDE = 8000;
const TEXT_HEIGHT = 36; // Tesseract reads best when words are about this tall
const SURE = 90;        // no second opinion needed above this confidence


// Two kinds of engine. The quick one looks first: which language, which way up, what light.
// The careful one then does the real reading, with the high-accuracy language files.
const engines = new Map();

export class Cancelled extends Error {}

/** Stops whatever is being read right now. The next read starts fresh engines. */
export function stop() {
  for (const key of [...engines.keys()]) shut(key);
}

function shut(key) {
  const old = engines.get(key);
  engines.delete(key);
  old?.cancel(new Cancelled());
  old?.ready.then((worker) => worker.terminate(), () => {});
}

async function startWorker(mine) {
  const Tesseract = await loadLibrary();
  return Tesseract.createWorker(mine.langs.split('+'), 1, {
    workerPath: url('vendor/worker.min.js'),
    // Given a folder, the fastest build this device supports is picked. Those builds
    // crash with the high-accuracy (tessdata_best) files, so careful names the plain one.
    corePath: url(mine.quick ? 'vendor/core' : 'vendor/core/tesseract-core-lstm.wasm.js'),
    langPath: url(mine.quick ? 'vendor/lang-fast' : 'vendor/lang'),
    workerBlobURL: false,
    gzip: false,
    cacheMethod: 'none', // the browser's normal cache already keeps these files
    logger: (m) => { if (m.status === 'recognizing text') mine.onProgress?.(m.progress); },
    errorHandler: () => {},
  });
}

async function getEngine(langs, quick) {
  const key = `${quick ? 'quick' : 'careful'} ${langs}`;
  // Careful engines are large, so only one language of them stays loaded.
  if (!quick) for (const other of [...engines.keys()]) if (other.startsWith('careful') && other !== key) shut(other);
  if (!engines.has(key)) {
    const fresh = { langs, quick, onProgress: null };
    fresh.cancelled = new Promise((_, reject) => { fresh.cancel = reject; });
    fresh.cancelled.catch(() => {});
    fresh.ready = startWorker(fresh);
    fresh.ready.catch(() => { if (engines.get(key) === fresh) engines.delete(key); });
    engines.set(key, fresh);
  }
  const mine = engines.get(key);
  await Promise.race([mine.cancelled, mine.ready]);
  return mine;
}

/** Runs one engine over one canvas and returns the blocks of text it found. */
async function recognise(canvas, langs, quick, onProgress, sparse = false) {
  const mine = await getEngine(langs, quick);
  mine.onProgress = onProgress;
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  // Plain bytes, and a last check for a stop, so nothing is sent to an engine that has been shut down.
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const worker = await Promise.race([mine.cancelled, mine.ready]);
  const job = worker.recognize(bytes, sparse ? { tessedit_pageseg_mode: '11' } : { rotateAuto: true }, { text: false, blocks: true });
  job.catch(() => {});
  const { data } = await Promise.race([mine.cancelled, job]);
  return data.blocks || [];
}

/** Turns a bitmap clockwise by 90, 180 or 270 degrees. */
export function turned(bitmap, degrees, area = { x: 0, y: 0, width: bitmap.width, height: bitmap.height }) {
  const side = degrees % 180 !== 0;
  const canvas = new OffscreenCanvas(side ? area.height : area.width, side ? area.width : area.height);
  const ctx = canvas.getContext('2d');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(bitmap, area.x, area.y, area.width, area.height, -area.width / 2, -area.height / 2, area.width, area.height);
  return canvas;
}

/** Draws the image at a size and cleans it up: grey, dark text on light, shadows removed.
 * evenLight: true, false, or null to decide from the image. */
function prepare(bitmap, scale, evenLight) {
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const pad = 20; // text touching the edge is often missed
  const canvas = new OffscreenCanvas(width + pad * 2, height + pad * 2);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const inner = new OffscreenCanvas(width, height);
  const ictx = inner.getContext('2d', { willReadFrequently: true });
  ictx.imageSmoothingQuality = 'high';
  ictx.drawImage(bitmap, 0, 0, width, height);

  const image = ictx.getImageData(0, 0, width, height);
  const px = image.data;
  fillTransparent(px);
  const grey = new Uint8ClampedArray(width * height);
  const histogram = new Uint32Array(256);
  for (let i = 0, p = 0; i < grey.length; i++, p += 4) {
    grey[i] = px[p] * 0.299 + px[p + 1] * 0.587 + px[p + 2] * 0.114;
    histogram[grey[i]]++;
  }
  const at = (share) => {
    let sum = 0;
    for (let v = 0; v < 256; v++) { sum += histogram[v]; if (sum >= grey.length * share) return v; }
    return 255;
  };
  const dark = at(0.5) < 110;
  if (dark) for (let i = 0; i < grey.length; i++) grey[i] = 255 - grey[i];

  const flatness = flatnessOf(grey.slice(), width, height, pad);
  const map = paperMap(grey, width, height);
  const uneven = isUneven(map);
  const behind = background(map);
  if (evenLight ?? uneven) flatten(grey, width, height, map);

  for (let i = 0, p = 0; i < grey.length; i++, p += 4) px[p] = px[p + 1] = px[p + 2] = grey[i];
  ictx.putImageData(image, 0, 0);
  const edge = (evenLight ?? uneven) ? 255 : dark ? 255 - at(0.5) : at(0.5);
  ctx.fillStyle = `rgb(${edge},${edge},${edge})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(inner, pad, pad);
  return { canvas, evened: evenLight ?? uneven, uneven, look: { ...behind, flatness, height: height + pad * 2, pad } };
}

/** Puts white behind see-through images, or black when what is drawn on them is light. */
function fillTransparent(px) {
  let light = 0; let solid = 0; let clear = 0;
  for (let p = 0; p < px.length; p += 4) {
    if (px[p + 3] < 128) clear++;
    else { solid++; light += px[p] * 0.299 + px[p + 1] * 0.587 + px[p + 2] * 0.114; }
  }
  const behind = clear > px.length / 40 && light / solid > 150 ? 0 : 255;
  for (let p = 0; p < px.length; p += 4) {
    const a = px[p + 3] / 255;
    if (a === 1) continue;
    for (let c = 0; c < 3; c++) px[p + c] = px[p + c] * a + behind * (1 - a);
    px[p + 3] = 255;
  }
}

/**
 * Returns a function that tells how plain the background of a box is: the share of it that has
 * (almost) one single brightness. Text on paper scores 0.6 or more, bits of a photo score less.
 */
function flatnessOf(grey, width, height, pad) {
  return ({ x0, y0, x1, y1 }) => {
    const histogram = new Uint32Array(256);
    let count = 0;
    for (let y = Math.max(0, y0 - pad - 6); y < Math.min(height, y1 - pad + 6); y += 2) {
      for (let x = Math.max(0, x0 - pad - 6); x < Math.min(width, x1 - pad + 6); x += 2) { histogram[grey[y * width + x]]++; count++; }
    }
    if (!count) return 1;
    let near = 0; let most = 0;
    for (let v = 0; v < 256 + 8; v++) { // a window 17 shades wide
      near += (histogram[v] || 0) - (histogram[v - 17] || 0);
      most = Math.max(most, near);
    }
    return most / count;
  };
}

/** The paper brightness around each spot of the image, on a coarse grid. */
function paperMap(grey, width, height) {
  const cell = Math.max(16, Math.round(Math.min(width, height) / 40));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const paper = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const values = [];
      for (let y = r * cell; y < Math.min(height, (r + 1) * cell); y += 2) {
        for (let x = c * cell; x < Math.min(width, (c + 1) * cell); x += 2) values.push(grey[y * width + x]);
      }
      values.sort((a, b) => a - b);
      paper[r * cols + c] = values[Math.floor(values.length * 0.85)];
    }
  }
  return { paper, cell, cols, rows };
}

/** True when parts of the background are clearly darker than others: shadows, photos, panels. */
function isUneven({ paper }) {
  const sorted = [...paper].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.95)] - sorted[Math.floor(sorted.length * 0.05)] > 25;
}

/**
 * Tells what is behind the text. `jumpy`: brightness changes suddenly in places.
 * `scene`: there is a scene behind the text, such as a film frame with subtitles. A scene has both
 * sudden changes in brightness and many different shades. App windows have sudden changes but only
 * a few shades, and paper in shadow has many shades but no sudden changes.
 */
function background({ paper, cols, rows }) {
  let jumps = 0; let pairs = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const here = paper[r * cols + c];
      if (c + 1 < cols) { pairs++; if (Math.abs(here - paper[r * cols + c + 1]) > 10) jumps++; }
      if (r + 1 < rows) { pairs++; if (Math.abs(here - paper[(r + 1) * cols + c]) > 10) jumps++; }
    }
  }
  const jumpy = jumps / pairs >= 0.04;
  if (!jumpy) return { jumpy, scene: false };
  let rest = [...paper];
  for (let k = 0; k < 5 && rest.length; k++) { // set aside the five most common shades
    let most = 0; let shade = 0;
    for (let v = 0; v < 256; v += 2) {
      const count = rest.filter((x) => Math.abs(x - v) <= 5).length;
      if (count > most) { most = count; shade = v; }
    }
    rest = rest.filter((x) => Math.abs(x - shade) > 5);
  }
  return { jumpy, scene: rest.length / paper.length > 0.09 };
}

/** Removes shadows by dividing by the paper brightness, then stretches faint text to full contrast. */
function flatten(grey, width, height, { paper, cell, cols, rows }) {
  const smooth = new Float32Array(paper.length);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0; let n = 0;
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
        for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) { sum += paper[y * cols + x]; n++; }
      }
      smooth[r * cols + c] = sum / n;
    }
  }
  for (let y = 0; y < height; y++) {
    const fy = Math.min(rows - 1, Math.max(0, y / cell - 0.5));
    const r = Math.floor(fy); const r2 = Math.min(rows - 1, r + 1); const wy = fy - r;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(cols - 1, Math.max(0, x / cell - 0.5));
      const c = Math.floor(fx); const c2 = Math.min(cols - 1, c + 1); const wx = fx - c;
      const top = smooth[r * cols + c] * (1 - wx) + smooth[r * cols + c2] * wx;
      const low = smooth[r2 * cols + c] * (1 - wx) + smooth[r2 * cols + c2] * wx;
      const i = y * width + x;
      grey[i] = (grey[i] / Math.max(30, top * (1 - wy) + low * wy)) * 255;
    }
  }
  const histogram = new Uint32Array(256);
  for (const v of grey) histogram[v]++;
  let ink = 0;
  for (let sum = 0; ink < 200; ink++) { sum += histogram[ink]; if (sum > grey.length * 0.005) break; }
  for (let i = 0; i < grey.length; i++) grey[i] = ((grey[i] - ink) / (255 - ink)) * 255;
}

/**
 * Two columns of prose often come back as single lines running across both. When several
 * lines share the same wide gap, with sentences on each side, each column is put back together.
 * Tables and receipts have only a word or two per side and are left alone.
 */
function splitColumns(lines) {
  if (lines.length < 4) return lines;
  const rtl = (lines.map((l) => l.content).join('').match(/[\u0600-\u06FF]/g) || []).length > lines.length * 8;
  const height = lines.map((l) => l.y1 - l.y0).sort((a, b) => a - b)[Math.floor(lines.length / 2)];
  const spread = lines.map((line) => {
    const words = [...line.found].sort((a, b) => a.bbox.x0 - b.bbox.x0);
    let widest = null;
    for (let i = 1; i < words.length; i++) {
      const gap = words[i].bbox.x0 - words[i - 1].bbox.x1;
      if (gap > height * 0.7 && gap > (widest?.gap || 0)) widest = { gap, edge: rtl ? words[i - 1].bbox.x1 : words[i].bbox.x0 };
    }
    return { line, words, edge: widest?.edge };
  });
  const edges = spread.filter((s) => s.edge !== undefined).map((s) => s.edge).sort((a, b) => a - b);
  if (edges.length < 4) return lines;
  const middle = edges[Math.floor(edges.length / 2)] + (rtl ? 1 : -1) * height * 0.3;
  const crosses = (s) => s.words.some((w) => w.bbox.x0 < middle && w.bbox.x1 > middle);
  const splits = (s) => s.edge !== undefined && Math.abs(s.edge - middle) < height && !crosses(s);

  const start = spread.findIndex(splits);
  if (start < 0) return lines;
  let end = start;
  while (end < spread.length && !crosses(spread[end])) end++;
  const inside = spread.slice(start, end);
  const both = inside.filter(splits);
  const side = (s, left) => s.words.filter((w) => (w.bbox.x1 <= middle) === left);
  const average = (left) => both.reduce((n, s) => n + side(s, left).length, 0) / both.length;
  if (both.length < 4 || average(true) < 3 || average(false) < 3) return lines;

  const column = (left) => {
    const out = [];
    for (const s of inside) {
      const found = s.line.found.filter((w) => (w.bbox.x1 <= middle) === left);
      if (!found.length) continue;
      const { y0, y1 } = s.line;
      out.push({ found, content: found.map((w) => w.text).join(' '), y0, y1, x0: Math.min(...found.map((w) => w.bbox.x0)), gap: !out.length || y0 - out.at(-1).y1 > (y1 - y0) * 0.9 });
    }
    return splitColumns(out);
  };
  return [
    ...lines.slice(0, start),
    ...column(!rtl), ...column(rtl),
    ...splitColumns(lines.slice(end)),
  ];
}

const DIVIDER = /^([_\-–—=~|.\s]{6,}|[|[\]\s]*\|[|[\]\s]*)$/; // borders in the picture, not text
const CODE = /[{};]$|^[})\]]|^(def|class|import|from|return|if|elif|else|for|while|function|const|let|var)\b.*[:;({]$/;

const letters = (text) => (text.match(/[\p{L}\p{N}]/gu) || []).length;

const isSure = (w) => w.confidence >= 85 && letters(w.text) >= 2;

/**
 * Shapes in a photo get read as stray letters. This keeps what looks like the real text.
 *
 * With a film frame or photo behind it, a word stays when it is sure, or when it fits in with the
 * sure words: about as tall, close to them, and not cut off by the edge of the picture.
 * On a plain background, doubtful text is always kept.
 */
function dropScenery(lines, { scene, jumpy, flatness, height, pad }) {
  const all = lines.flatMap((l) => l.found);
  const plainness = (words) => words.reduce((n, w) => n + flatness(w.bbox) * w.text.length, 0) / words.reduce((n, w) => n + w.text.length, 0);
  const sure = all.filter(isSure);
  const busy = scene || (jumpy && all.length < 60 && sure.length && plainness(sure) < 0.58);
  if (!busy) return lines.filter((l) => l.found.some((w) => w.confidence >= 80 && letters(w.text) >= 2) || plainness(l.found) >= 0.6);
  if (!sure.length) return [];

  const tall = (w) => w.bbox.y1 - w.bbox.y0;
  const usual = sure.map(tall).sort((a, b) => a - b)[Math.floor(sure.length / 2)];
  const cutOff = (w) => w.bbox.y0 <= pad + 2 || w.bbox.y1 >= height - pad - 2;
  const nearSure = (w) => sure.some((s) => {
    const gapY = Math.max(s.bbox.y0 - w.bbox.y1, w.bbox.y0 - s.bbox.y1);
    const gapX = Math.max(s.bbox.x0 - w.bbox.x1, w.bbox.x0 - s.bbox.x1);
    return gapY < usual * 1.2 && gapX < usual * 2;
  });
  const fits = (w, line) => {
    if (isSure(w)) return true;
    // Losing a real word is worse than keeping a stray one, so fairly good words always stay.
    if (letters(w.text) >= 2 && w.confidence >= 60 && line.some(isSure)) return true;
    if (!letters(w.text)) return /^[.,!?…"'“”‘’()[\]♪♫-]+$/.test(w.text) && w.confidence >= 80 && tall(w) < usual * 1.3;
    // Standing level with a sure word on the same line, and right next to a word: part of the sentence.
    const level = line.some((s) => isSure(s) && Math.abs(s.bbox.y1 - w.bbox.y1) < usual * 0.2 && Math.abs(s.bbox.y0 - w.bbox.y0) < usual * 0.35);
    const beside = line.some((s) => s !== w && Math.max(s.bbox.x0 - w.bbox.x1, w.bbox.x0 - s.bbox.x1) < usual * 0.6);
    if (level && beside && !cutOff(w)) return true;
    if (cutOff(w) || tall(w) < usual * 0.4 || tall(w) > usual * 1.7 || !nearSure(w)) return false;
    return w.confidence >= (letters(w.text) >= 2 ? 40 : 80);
  };
  return lines.map((line) => {
    // Only the ends are trimmed: a badly read word between two good ones is a real word.
    let from = 0; let to = line.found.length;
    while (from < to && !fits(line.found[from], line.found)) from++;
    while (to > from && !fits(line.found[to - 1], line.found)) to--;
    return { ...line, found: line.found.slice(from, to) };
  }).filter((l) => l.found.some(isSure) || l.found.reduce((n, w) => n + letters(w.text), 0) > 2);
}

const BEFORE_I = /^(if|and|but|that|when|what|because|so|where|how|why|do|did|can|am|should|could|would|think|know)$/i;
const AFTER_I = /^(am|was|were|have|had|do|don['’]t|did|will|would|can|can['’]t|could|should|think|know|want|need|love|hope|guess|mean|said|see|get|got|go)$/i;

/** In many fonts a capital I is a plain bar, and comes back as "|" or a small L. */
function fixCapitalI(words) {
  return words.map((w, i) => {
    const before = words[i - 1]; const after = words[i + 1];
    let { text } = w;
    if (text === '|' || text === 'l') {
      const inSentence = after ? /^[a-z]/i.test(after.text) : /^[a-z]+$/i.test(before?.text || '');
      const isUnit = /\d$/.test(before?.text || '');
      // A real "|" reaches below the line the letters stand on. A capital I does not.
      const beside = [after, before].filter((n) => n && /^[a-z0-9]+$/i.test(n.text));
      const flat = beside.find((n) => !/[gjpqyQJ]/.test(n.text));
      const near = flat || beside[0];
      const drop = near ? (w.bbox.y1 - near.bbox.y1) / (near.bbox.y1 - near.bbox.y0) : 0;
      const reachesLow = near && drop > (flat ? 0.15 : -0.08); // letters like g and y reach low too
      if (inSentence && !isUnit && !reachesLow) text = 'I';
    } else if (text === '1') {
      // Only where a number makes no sense: "if 1 were", but not "option 1 was".
      if (BEFORE_I.test(before?.text || '') && AFTER_I.test(after?.text || '')) text = 'I';
    } else {
      text = text.replace(/^(["'“‘(-]*)[|l](?=['’](m|ll|ve|d)\b)/, '$1I').replace(/^(["'“‘(-]*)\|(?=[a-z])/, '$1I').replace(/^l(?=[tf]$)/, 'I');
    }
    return text === w.text ? w : { ...w, text, confidence: Math.max(w.confidence, 90) };
  });
}

function summarise(blocks, look) {
  const { scene } = look;
  let lines = [];
  for (const block of blocks) {
    for (const paragraph of block.paragraphs) {
      let gap = true;
      for (const line of paragraph.lines) {
        let found = line.words
          // Invisible direction marks would end up in the copied text.
          .map((w) => ({ ...w, text: w.text.replace(/[\u200e\u200f]/g, '').trim() }))
          .filter((w) => w.text);
        found = fixCapitalI(found);
        const content = found.map((w) => w.text).join(' ');
        if (!found.length || DIVIDER.test(content)) continue;
        lines.push({ found, gap, y0: line.bbox.y0, y1: line.bbox.y1, x0: line.bbox.x0 });
        gap = false;
      }
    }
  }

  lines = dropScenery(lines, look).map((l) => ({ ...l, content: l.found.map((w) => w.text).join(' ') }));
  lines = splitColumns(lines);

  // Leading spaces matter in code, and only there.
  const isCode = lines.length > 2 && lines.filter((l) => CODE.test(l.content)).length > lines.length * 0.4;
  const left = Math.min(...lines.map((l) => l.x0));
  const widths = lines.flatMap((l) => l.found.filter((w) => w.text.length > 3).map((w) => (w.bbox.x1 - w.bbox.x0) / w.text.length)).sort((a, b) => a - b);
  const letter = widths[Math.floor(widths.length / 2)] || Infinity;

  let text = '';
  const words = [];
  lines.forEach((line, i) => {
    if (i) text += line.gap && !isCode && !scene ? '\n\n' : '\n';
    if (isCode) text += ' '.repeat(Math.round((line.x0 - left) / letter));
    line.found.forEach((w, k) => {
      if (k) text += ' ';
      words.push({ text: w.text, confidence: w.confidence, at: text.length, x: (w.bbox.x0 + w.bbox.x1) / 2, y: (line.y0 + line.y1) / 2 });
      text += w.text;
    });
  });
  // Words, not lines: the box around a slanted line is much taller than its text.
  const heights = lines.flatMap((l) => l.found.filter((w) => w.text.length > 2).map((w) => w.bbox.y1 - w.bbox.y0));
  const total = words.reduce((n, w) => n + w.text.length, 0);
  const mean = (f) => (total ? words.reduce((n, w) => n + f(w) * w.text.length, 0) / total : 0);
  heights.sort((a, b) => a - b);
  return {
    text: text.trimEnd(),
    words,
    confidence: mean((w) => w.confidence),
    weak: mean((w) => (w.confidence < 60 ? 1 : 0)), // share of the text that is doubtful
    // Rewards text that is both plentiful and certain, so losing half the page never wins.
    score: words.reduce((n, w) => n + (w.confidence - 45) * w.text.length, 0),
    lowest: Math.min(100, ...words.filter((w) => /[\p{L}\p{N}]/u.test(w.text)).map((w) => w.confidence)),
    textHeight: heights[Math.floor(heights.length / 2)] || 0,
  };
}

/** Tries a piece of the picture turned each way. Returns the degrees that make it readable, or 0. */
async function findTurn(bitmap, scale, best, lang, onTry) {
  const middle = (key) => best.words.map((w) => w[key]).sort((a, b) => a - b)[Math.floor(best.words.length / 2)] / best.scale;
  const size = Math.max(900 / scale, Math.max(bitmap.width, bitmap.height) * 0.3);
  const width = Math.min(bitmap.width, Math.round(size));
  const height = Math.min(bitmap.height, Math.round(size));
  const place = (centre, length, total) => Math.round(Math.min(total - length, Math.max(0, (centre || total / 2) - length / 2)));
  const area = { x: place(middle('x'), width, bitmap.width), y: place(middle('y'), height, bitmap.height), width, height };
  for (const langs of lang === 'auto' ? ['eng', 'urd'] : [lang]) {
    for (const degrees of [90, 270, 180]) {
      onTry();
      const { canvas, look } = prepare(turned(bitmap, degrees, area), scale, null);
      const result = summarise(await recognise(canvas, langs, true, () => {}), look);
      const length = result.words.reduce((n, w) => n + w.text.length, 0);
      if (length >= 8 && result.confidence > 75 && result.confidence > best.confidence + 12) return degrees;
    }
  }
  return 0;
}

/**
 * Reads the text of a bitmap.
 * lang: 'auto' | 'eng' | 'urd' | 'eng+urd'
 * mayTurn: whether a sideways picture may be turned upright. The result then has the new `bitmap`.
 */
export async function read(bitmap, lang, onProgress, mayTurn = true) {
  const limit = Math.min(Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)), MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const fit = (scale) => Math.min(scale, limit, 4);
  const size = bitmap.width * bitmap.height;
  const first = fit(size < 1.6e6 ? 2 : Math.min(1, Math.sqrt(5e6 / size)));
  const better = (a, b) => (!a || b.score > a.score ? b : a);

  const attempt = async (langs, scale, evenLight, quick, stage, sparse) => {
    const { canvas, evened, uneven, look } = prepare(bitmap, scale, evenLight);
    const blocks = await recognise(canvas, langs, quick, (p) => { if (stage) onProgress(stage, p); }, sparse);
    return { ...summarise(blocks, look), langs, scale, evened, uneven };
  };

  // 1. A quick look, to find out what kind of picture this is.
  onProgress('start', 0);
  const doubtful = (r) => r.confidence < 85 || r.weak > 0.08;
  const look = async (langs) => {
    const seen = await attempt(langs, first, null, true);
    // With uneven light a whole area can go missing while the rest looks certain, so compare.
    const best = seen.uneven || seen.confidence < 60 ? better(seen, await attempt(langs, first, !seen.evened, true)) : seen;
    // A few sure words next to doubtful ones, as in a subtitle: are the doubtful ones really there?
    // Searching for scattered text shows real text again, even if badly read, but not specks.
    const length = (words) => words.filter((w) => letters(w.text) >= 2).reduce((n, w) => n + w.text.length, 0);
    if (best.lowest < 75 && best.words.length < 40 && length(best.words)) {
      const check = await attempt(langs, first, best.evened, true, null, true);
      if (check.lowest >= 75 && check.confidence >= SURE && length(check.words) >= length(best.words)) return check;
    }
    return best;
  };
  let seen = await look(lang === 'auto' ? 'eng' : lang);
  if (lang === 'auto' && doubtful(seen)) {
    // Urdu read as English comes out as uncertain nonsense. The mix is only tried when real
    // English words were found too, because it can swap short Urdu words for Latin letters.
    const english = seen.words.filter((w) => w.confidence > 88 && /[a-z]{4}/i.test(w.text));
    const urdu = await look('urd');
    seen = better(seen, urdu);
    if (doubtful(urdu) && english.length > 1) seen = better(seen, await look('eng+urd'));
  }
  // One or two words alone in a picture are easily taken for a part of the picture. Searching for
  // scattered text finds them, but also finds things that are not there, so only sure words count.
  if (seen.confidence < 60) {
    for (const langs of lang === 'auto' ? ['eng', 'urd'] : [lang]) {
      for (const evenLight of [false, true]) {
        const found = await attempt(langs, first, evenLight, true, null, true);
        const sure = found.words.filter(isSure);
        if (sure.length && sure.length >= found.words.length / 2) return found;
      }
    }
  }
  // Nonsense in every language usually means the picture is sideways or upside down.
  if (mayTurn && seen.confidence < 70) {
    const degrees = await findTurn(bitmap, first, seen, lang, () => onProgress('turn', 0));
    if (degrees) {
      const upright = turned(bitmap, degrees).transferToImageBitmap();
      return { ...await read(upright, lang, onProgress, false), bitmap: upright };
    }
  }

  // Tested side by side, both engines make the same few mistakes when the quick one is sure of
  // every word, and it is about five times faster. Any doubt goes to the careful one.
  if (seen.confidence >= SURE && seen.lowest >= 75) return seen;

  // 2. The careful reading.
  const { langs } = seen;
  // Nonsense has no real text size, and reading it over and over only wastes time.
  const hopeless = seen.confidence < 50;
  const ideal = seen.textHeight && !hopeless ? fit(first * (TEXT_HEIGHT / seen.textHeight)) : first;
  const scale = ideal / first > 1.25 || ideal / first < 0.75 ? ideal : first;
  onProgress('read', 0);
  let best = await attempt(langs, scale, seen.evened, false, 'read');

  // 3. Second opinions, only when that was not certain or the quick look found clearly more.
  if (best.confidence < SURE && scale !== first) best = better(best, await attempt(langs, first, seen.evened, false, 'again'));
  if (!hopeless && (best.confidence < SURE || (best.uneven && best.lowest < 75))) best = better(best, await attempt(langs, best.scale, !best.evened, false, 'again'));
  if (seen.score > best.score * 1.15) best = seen;
  // Below this it is noise from a picture without text, not words.
  if (best.confidence < 30) return { ...best, text: '', words: [] };
  return best;
}
