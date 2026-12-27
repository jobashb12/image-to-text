export type Lang = 'auto' | 'eng' | 'urd' | 'eng+urd';
export type Stage = 'start' | 'read' | 'again' | 'turn';
export interface Word { text: string; confidence: number; at: number }
export interface Reading {
  text: string;
  words: Word[];
  confidence: number;
  /** Set when a sideways picture was turned upright. */
  bitmap?: ImageBitmap;
}
export class Cancelled extends Error {}
export function stop(): void;
export function turned(bitmap: ImageBitmap, degrees: number): OffscreenCanvas;
export function read(
  bitmap: ImageBitmap,
  lang: Lang,
  onProgress: (stage: Stage, progress: number) => void,
  mayTurn?: boolean,
): Promise<Reading>;
