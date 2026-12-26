import type { Point } from './types';

export interface Size { w: number; h: number }
export interface GameLayout {
  mode: 'wide' | 'short' | 'tall';
  top: number; strip: number; side: number; gap: number; court: Size; card: Size; courtArea: Size;
  /** Campo na vertical (baliza própria em baixo), no telemóvel ao alto. */
  vertical: boolean;
  /** A equipa defende do lado oposto (trocou de campo). */
  flip?: boolean;
  bench: { area: Size; cols: number; rows: number; card: Size };
}
const TEXT = 46;
/** Número de colunas que dá as fotografias maiores, sem deslocar o banco. */
export function benchGrid(n: number, a: Size, gap: number, text = TEXT) {
  let best = { cols: 1, rows: Math.max(1, n), card: { w: 0, h: 0 } }, score = -Infinity;
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols) || 1, w = (a.w - (cols - 1) * gap) / cols, h = (a.h - (rows - 1) * gap) / rows, photo = Math.min(w, h - text);
    if (photo > score) { score = photo; best = { cols, rows, card: { w: Math.min(w, 190), h: Math.min(h, 236) } }; }
  }
  return best;
}
export function gameLayout(W: number, H: number, bench: number): GameLayout {
  if (W > H && H >= 540) {
    // iPad deitado: marcador único em cima, quartetos à direita, banco em toda a largura.
    const gap = 10, top = H < 700 ? 96 : 108, side = W > 1250 ? 320 : W > 1090 ? 284 : 262, bh = Math.max(136, H * (H < 700 ? 0.225 : 0.235)), courtArea = { w: W - side - gap, h: H - top - bh - 2 * gap };
    const cw = Math.min(courtArea.w, courtArea.h * 2.1), court = { w: cw, h: Math.min(courtArea.h, cw * 0.6) }, h = Math.min(230, court.h * 0.42), area = { w: W, h: bh };
    return { mode: 'wide', top, strip: 0, side, gap, court, courtArea, card: { w: Math.min(h * 0.8, court.w * 0.18), h }, vertical: false, bench: { area, ...benchGrid(bench + 1, area, 8, 46) } };
  }
  if (W > H) {
    const gap = 6, top = 50, strip = 44, h = H - top - strip - 2 * gap, court = { w: Math.min(W * 0.52, h * 2), h }, area = { w: W - court.w - gap, h };
    return { mode: 'short', top, strip, side: 0, gap, court, courtArea: court, card: { w: court.w * 0.195, h: h * 0.3 }, vertical: false, bench: { area, ...benchGrid(bench + 1, area, 5, 46) } };
  }
  const phone = W < 600, gap = phone ? 6 : 10, top = phone ? 142 : 176, tools = phone ? 44 : 66, strip = phone ? 48 : 62, bh = (H - top - tools - strip) * 0.35, rest = H - top - tools - strip - bh - 4 * gap, area = { w: W, h: bh };
  if (phone) {
    const court = { w: W, h: rest }, h = Math.min(130, rest * 0.21);
    return { mode: 'tall', top, strip, side: 0, gap, court, courtArea: court, card: { w: Math.min(h * 1.02, W * 0.25), h }, vertical: true, bench: { area, ...benchGrid(bench + 1, area, 5, 46) } };
  }
  const cw = Math.min(W, rest * 2), court = { w: cw, h: Math.min(rest, cw * 0.66) }, h = Math.min(204, court.h * 0.4);
  return { mode: 'tall', top, strip, side: 0, gap, court, courtArea: { w: W, h: rest }, card: { w: Math.min(h * 0.8, court.w * 0.18), h }, vertical: false, bench: { area, ...benchGrid(bench + 1, area, 8, 46) } };
}
/** Sistema fixo 1-3-1: baliza, linha de três e pivô. */
export const SYSTEM: Point[] = [{ x: 0.1, y: 0.5 }, { x: 0.32, y: 0.5 }, { x: 0.52, y: 0.23 }, { x: 0.52, y: 0.77 }, { x: 0.86, y: 0.5 }];
/** Na vertical, estica o campo útil para os cartões não se tocarem. */
const A = 0.1, B = 0.87;
export function toScreen(p: Point, g: GameLayout): { x: number; y: number } {
  const s = place(p, g);
  return g.flip ? { x: g.court.w - s.x, y: g.court.h - s.y } : s;
}
function place(p: Point, g: GameLayout): { x: number; y: number } {
  const { court: c, card: k } = g, cl = (v: number, half: number, max: number) => Math.min(Math.max(v, half + 2), max - half - 2);
  if (!g.vertical) return { x: cl(p.x * c.w, k.w / 2, c.w), y: cl(p.y * c.h, k.h / 2, c.h) };
  const t = (p.x - A) / (B - A);
  return { x: cl(p.y * c.w, k.w / 2, c.w), y: cl(c.h - k.h / 2 - t * (c.h - k.h), k.h / 2, c.h) };
}
export function fromScreen(x: number, y: number, g: GameLayout): Point {
  if (g.flip) { x = g.court.w - x; y = g.court.h - y; }
  const { court: c, card: k } = g, u = (v: number) => Math.min(1, Math.max(0, v));
  return g.vertical ? { x: u(A + ((c.h - k.h / 2 - y) / (c.h - k.h)) * (B - A)), y: u(x / c.w) } : { x: u(x / c.w), y: u(y / c.h) };
}
