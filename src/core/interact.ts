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
