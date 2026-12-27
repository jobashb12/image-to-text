import { useEffect, useRef, useState } from 'react';
import type { Word } from '@/lib/ocr';
import { changeLang, edit, retry, toast, type Item } from '@/lib/store';
import { Icon } from './Icon';
import { LangSelect } from './LangSelect';

const UNSURE = 70;
const STAGES = {
  start: 'Getting ready',
  read: 'Reading the text',
  again: 'Checking again for better accuracy',
  turn: 'Checking if the image is sideways',
};

function describe({ status, stage, progress, text, edited }: Item) {
  if (status === 'waiting') return { title: 'Waiting for the other images', progress: 0 };
  if (status === 'reading') return { title: STAGES[stage], progress: stage === 'start' ? 0 : progress * 100 };
  if (status === 'failed') return { title: 'This image could not be read', hint: 'Check your connection, then try again.', retry: true };
  if (!text && !edited) return { title: 'No text found in this image', hint: 'If the image is sideways, press Rotate. If it is blurry, try a clearer one.' };
  return null;
}

export function TextPane({ item }: { item: Item }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const { text, words } = item;
  const state = describe(item);
  const done = item.status === 'done';
  const blank = !text.trim();
  const count = blank ? 0 : text.trim().split(/\s+/).length;
  const urdu = (text.match(/[\u0600-\u06FF]/g) ?? []).length > text.length * 0.3;
  const unsure = done ? words.filter((w) => w.confidence < UNSURE && /[\p{L}\p{N}]/u.test(w.text)) : [];

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      box.current?.select();
      if (!document.execCommand('copy')) return toast('Could not copy. Select the text and press Ctrl+C.');
    }
    setCopied(true);
  }

  function save() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    link.download = `${item.name.replace(/\.[^.]+$/, '') || 'text'}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  function find(word: Word) {
    const area = box.current;
    if (!area) return;
    // Edits move the text around, so look for the match closest to where the word was.
    let at = -1;
    for (let i = text.indexOf(word.text); i >= 0; i = text.indexOf(word.text, i + 1)) {
      if (at < 0 || Math.abs(i - word.at) < Math.abs(at - word.at)) at = i;
    }
    if (at < 0) return toast('You have already changed this word.');
    area.focus();
    area.setSelectionRange(at, at);
    area.blur(); area.focus(); // makes the browser scroll to it
    area.setSelectionRange(at, at + word.text.length);
  }

  return (
    <section className="pane" aria-label="Text">
      <div className="pane-head">
        <LangSelect id="lang" label="Language in the image" value={item.lang} onChange={(lang) => changeLang(item.id, lang)} />
        <div className="actions">
          <button className="btn small" id="download" type="button" title="Save as a .txt file" disabled={blank} onClick={save}><Icon name="down" /><span>Save</span></button>
          <button className="btn small primary" id="copy" type="button" disabled={blank} onClick={copy}><Icon name={copied ? 'check' : 'copy'} /><span>{copied ? 'Copied' : 'Copy text'}</span></button>
        </div>
      </div>
      <div className="body">
        <textarea ref={box} id="text" dir="auto" spellCheck={false} className={urdu ? 'urdu' : undefined} aria-label="Text from the image. You can edit it." disabled={!!state} value={text} onChange={(e) => edit(item.id, e.target.value)} />
        {state && (
          <div className="state" id="state">
            <p className="state-title" id="state-title">{state.title}</p>
            {state.progress !== undefined && <progress id="bar" max={100} value={state.progress} aria-label="Progress" />}
            {state.hint && <p className="state-hint">{state.hint}</p>}
            {state.retry && <button className="btn" id="retry" type="button" onClick={() => retry(item.id)}>Try again</button>}
          </div>
        )}
      </div>
      {unsure.length > 0 && (
        <div className="check" id="check">
          <p>
            {unsure.length > words.length * 0.3
              ? 'This image was hard to read, so expect mistakes. A clearer or larger image will help. Press a word to find it:'
              : `${unsure.length === 1 ? 'This word was' : 'These words were'} hard to read. Press to find and check:`}
          </p>
          <div className="chips">
            {unsure.slice(0, 60).map((word) => <button key={word.at} type="button" className="chip" dir="auto" onClick={() => find(word)}>{word.text}</button>)}
          </div>
        </div>
      )}
      <p className="foot">{done && count > 0 && `${count} ${count === 1 ? 'word' : 'words'}. You can edit the text above.`}</p>
    </section>
  );
}
