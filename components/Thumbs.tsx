import { remove, show, type Item } from '@/lib/store';
import { Icon } from './Icon';

export function Thumbs({ items, activeId, canPaste, onBrowse, onPaste }: { items: Item[]; activeId: number; canPaste: boolean; onBrowse: () => void; onPaste: () => void }) {
  return (
    <div className="strip-wrap">
      <ul className="strip" id="strip" aria-label="Your images">
        {items.map((item, i) => {
          const active = item.id === activeId;
          const busy = item.status === 'reading' || item.status === 'waiting';
          return (
            <li key={item.id} className={`thumb${active ? ' active' : ''}${busy ? ' busy' : ''}${item.status === 'failed' ? ' failed' : ''}`}>
              <button type="button" className="thumb-btn" title={item.name} aria-label={`Show image ${i + 1}: ${item.name}`} aria-current={active || undefined} onClick={() => show(item.id)}>
                {/* Local blob: addresses, so there is nothing for next/image to optimise. */}
                <img src={item.url} alt="" />
              </button>
              <button type="button" className="remove" title="Remove" aria-label={`Remove ${item.name}`} onClick={() => remove(item.id)}><Icon name="x" /></button>
            </li>
          );
        })}
      </ul>
      <div className="add">
        <button className="btn" type="button" onClick={onBrowse}><Icon name="plus" />Add images</button>
        {canPaste && <button className="btn" type="button" onClick={onPaste}>Paste</button>}
      </div>
    </div>
  );
}
