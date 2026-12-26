import { Change, Id, Point, change } from './types';
import type { MatchState } from './state';

export type Target = { t: 'slot'; i: number } | { t: 'bench'; id: Id } | { t: 'field'; p: Point } | { t: 'none' };
export type Action = { t: 'change'; c: Change } | { t: 'swap'; a: Id; b: Id } | { t: 'move'; id: Id; p: Point } | { t: 'cancel' };

/** O que acontece se o dedo levantar agora. Fora de um destino claro, nada. */
export function dragAction(id: Id, o: Target, s: MatchState): Action {
  const court = s.isOnCourt(id), cancel: Action = { t: 'cancel' };
  if (!court && s.expelled.has(id)) return cancel;
  if (o.t === 'slot') {
    const x = s.slots[o.i];
    if (x === undefined || x === id) return cancel;
    if (x === null) return court ? cancel : { t: 'change', c: change({ added: [id] }) };
    return court ? { t: 'swap', a: id, b: x } : { t: 'change', c: change({ swaps: [{ out: x, in: id }] }) };
  }
  if (o.t === 'bench') return court && !s.isOnCourt(o.id) && !s.expelled.has(o.id) ? { t: 'change', c: change({ swaps: [{ out: id, in: o.id }] }) } : cancel;
  return o.t === 'field' && court ? { t: 'move', id, p: o.p } : cancel;
}

export interface Box { left: number; top: number; width: number; height: number }
export interface Boxes { slots: [number, Box][]; bench: [Id, Box][]; field: Box }
const hit = (x: number, y: number, b: Boxes, margin: number): Target | undefined => {
  let best: Target | undefined, near = Infinity;
  const test = (r: Box, m: number, t: Target) => {
    if (x < r.left - m || x > r.left + r.width + m || y < r.top - m || y > r.top + r.height + m) return;
    const d = Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2);
    if (d < near) { near = d; best = t; }
  };
  b.slots.forEach(([i, r]) => test(r, margin, { t: 'slot', i }));
  b.bench.forEach(([id, r]) => test(r, 0, { t: 'bench', id }));
  return best;
};
/**
 * Destino do arrastamento. Conta o cartão por baixo do dedo e, se não houver nenhum, o que está por baixo
 * da fotografia que o acompanha (`lift` píxeis acima): as pessoas apontam com uma coisa ou com a outra.
 */
export function dropTarget(x: number, y: number, lift: number, fromCourt: boolean, b: Boxes, toField: (x: number, y: number) => Point): Target {
  const finger = hit(x, y, b, 10), photo = hit(x, y - lift, b, 10);
  if (finger) return finger;
  if (photo && (!fromCourt || photo.t === 'bench')) return photo;
  const f = b.field, inside = (v: number) => x >= f.left && x <= f.left + f.width && v >= f.top && v <= f.top + f.height;
  return inside(y) || inside(y - lift) ? { t: 'field', p: toField(x - f.left, Math.min(f.height, Math.max(0, y - lift - f.top))) } : { t: 'none' };
}

/** Estado de cada lugar vazio, por ordem: 0 se já pode entrar alguém, ou o tempo que falta. */
export function vacancies(s: MatchState, live: number): number[] {
  const n = 5 - s.onCourt.length, ready = s.ready(live);
  return [...Array(Math.max(0, ready)).fill(0), ...s.serving('us', live).map((p) => s.waiting(p, live))].slice(0, n);
}

/** Mantém uma troca múltipla em preparação depois de outra substituição, sem quem já mudou de lado. */
export const keepValid = (x: Selection, s: MatchState): Selection => (x.multiple ? { ...x, outs: x.outs.filter((i) => s.isOnCourt(i)), ins: x.ins.filter((i) => s.bench.includes(i)) } : emptySelection());

export interface Selection { outs: Id[]; ins: Id[]; multiple: boolean }
export const emptySelection = (multiple = false): Selection => ({ outs: [], ins: [], multiple });
/** Toque num jogador. Em modo individual, o segundo toque devolve a troca a executar. */
export function tapPlayer(x: Selection, id: Id, s: MatchState): { sel: Selection; run?: Change } {
  const court = s.isOnCourt(id), key = court ? 'outs' : 'ins';
  if (!court && s.expelled.has(id)) return { sel: x };
  if (x[key].includes(id)) return { sel: { ...x, [key]: x[key].filter((i) => i !== id) } };
  if (x.multiple) return { sel: { ...x, [key]: [...x[key], id] } };
  const n = { ...x, [key]: [id] };
  return n.outs[0] && n.ins[0] ? { sel: emptySelection(), run: change({ swaps: [{ out: n.outs[0], in: n.ins[0] }] }) } : { sel: n };
}
