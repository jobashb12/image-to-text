import type { Lang } from '@/lib/ocr';
import { LANGS } from '@/lib/store';

interface Props { value: Lang; onChange: (lang: Lang) => void; id?: string; label?: string }

export function LangSelect({ value, onChange, id, label }: Props) {
  return (
    <select className="lang" data-lang id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Lang)}>
      {LANGS.map(([lang, name]) => <option key={lang} value={lang}>{name}</option>)}
    </select>
  );
}
