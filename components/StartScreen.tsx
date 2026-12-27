import type { Lang } from '@/lib/ocr';
import { setDefaultLang } from '@/lib/store';
import { Icon } from './Icon';
import { LangSelect } from './LangSelect';

interface Props { lang: Lang; isMac: boolean; canPaste: boolean; onBrowse: () => void; onPaste: () => void }

export function StartScreen({ lang, isMac, canPaste, onBrowse, onPaste }: Props) {
  return (
    <section className="start" id="start">
      <h2>Get the text out of any picture</h2>
      <p className="lead">Add a screenshot, scan or photo. The text appears in a few seconds, ready to copy.</p>
      {/* The whole box is clickable for the mouse. The button inside does the same for the keyboard. */}
      <div className="drop" onClick={(e) => { if (!(e.target as Element).closest('button')) onBrowse(); }}>
        <span className="corner tl" /><span className="corner tr" /><span className="corner bl" /><span className="corner br" />
        <Icon name="image" className="drop-icon" />
        <p className="drop-title"><span className="for-mouse">Drop your images here</span><span className="for-touch">Pick a screenshot or photo</span></p>
        <p className="drop-hint for-touch">Choose it from your gallery, or copy it first and press Paste</p>
        <p className="drop-hint for-mouse">or press <kbd>{isMac ? '⌘' : 'Ctrl'}</kbd> <kbd>V</kbd> to paste a screenshot</p>
        <div className="row">
          <button className="btn primary" type="button" onClick={onBrowse}>Choose images</button>
          {canPaste && <button className="btn" type="button" onClick={onPaste}>Paste</button>}
        </div>
      </div>
      <label className="lang-line">Language in the image <LangSelect value={lang} onChange={setDefaultLang} /></label>
      <p className="privacy">Free to use. Your images stay on this device.</p>
    </section>
  );
}
