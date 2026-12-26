import { describe, expect, it } from 'vitest';
import { Boxes, dropTarget, expulsionWaits } from '../src/core/interact';
import { fromScreen, gameLayout, toScreen } from '../src/core/layout';
import { demoMatch, demoTeam } from '../src/core/demo';
import { change } from '../src/core/types';
import { MatchSession } from '../src/core/session';

const box = (left: number, top: number) => ({ left, top, width: 100, height: 130 });
const b: Boxes = { slots: [[0, box(0, 0)], [1, box(300, 0)]], bench: [['s', box(0, 400)]], field: { left: 0, top: 0, width: 600, height: 300 } }, f = (x: number, y: number) => ({ x, y });

describe('largar', () => {
  it('conta o dedo e, na falta dele, a fotografia', () => {
    expect(dropTarget(350, 60, 64, false, b, f)).toEqual({ t: 'slot', i: 1 });
    expect(dropTarget(350, 175, 64, false, b, f)).toEqual({ t: 'slot', i: 1 });
    expect(dropTarget(350, 260, 64, false, b, f).t).toBe('field');
    expect(dropTarget(550, 390, 64, false, b, f).t).toBe('none');
  });
  it('quem já está em campo só troca de lugar com o dedo em cima do colega', () => expect(dropTarget(350, 175, 64, true, b, f).t).toBe('field'));
});
it('campo virado: ida e volta dão a mesma posição', () => {
  for (const [w, h] of [[1194, 834], [390, 844], [844, 390]]) for (const flip of [false, true]) {
    const g = { ...gameLayout(w, h, 9), flip }, p = { x: 0.45, y: 0.4 }, s = toScreen(p, g), q = fromScreen(s.x, s.y, g);
    expect(q.x).toBeCloseTo(p.x, 6); expect(q.y).toBeCloseTo(p.y, 6);
  }
});
it('expulsão: 2 minutos de tempo de jogo, mesmo com intervalo pelo meio', () => {
  let now = 0; const s = new MatchSession(demoMatch(demoTeam(), 1.8e12, 'B'), [], undefined, undefined, { now: () => now }), w = () => expulsionWaits(s.state, s.elapsed);
  expect(w()).toEqual([]);
  s.start(); now += 1_150_000; s.apply(change({ removed: [s.state.slots[2]!], expelled: true })); expect(w()).toEqual([120_000]);
  now += 50_000; s.tick(); if (s.state.phase === 'inPeriod') s.endPeriod(); expect(s.state.phase).toBe('interval'); expect(w()).toEqual([70_000]);
  now += 600_000; expect(w()).toEqual([70_000]);
  s.start(); now += 69_000; expect(w()).toEqual([1_000]); now += 5_000; expect(w()).toEqual([0]);
  s.apply(change({ added: [s.state.bench[0]] })); expect(w()).toEqual([]);
});
