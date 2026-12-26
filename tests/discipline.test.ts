import { expect, test } from 'vitest';
import { demoMatch, demoTeam } from '../src/core/demo';
import { MatchSession } from '../src/core/session';
import { vacancies } from '../src/core/interact';
import { goals, history, integrity, playerStats, quartetStats } from '../src/core/stats';
import { Side, change } from '../src/core/types';
import { csv, instances, json } from '../src/core/export';
import { reportPDF } from '../src/pdf';
import { replay } from '../src/core/state';

function setup() {
  let now = 0; const w = 1.8e12, s = new MatchSession(demoMatch(demoTeam(), w, 'B'), [], undefined, undefined, { now: () => now }, () => w + now);
  /** Joga `sec` segundos e deixa o relógio parado. */
  const play = (sec: number) => { s.start(); now += sec * 1000; s.pause(); };
  const goal = (team: Side, playerID?: string) => s.mark({ mark: 'goal', team, playerID }), red = () => s.mark({ mark: 'expulsion', team: 'them' });
  const out = (n = 1) => { const id = s.state.slots.filter((x) => x && !s.state.isGk(x))[n - 1]!; s.expel(id); return id; };
  const us = () => vacancies(s.state, s.elapsed).map((x) => x / 1000), them = () => s.state.serving('them', s.elapsed).map((p) => s.state.waiting(p, s.elapsed) / 1000);
  s.start(); s.pause();
  return { s, play, goal, red, out, us, them, wait: (sec: number) => { now += sec * 1000; } };
}

test('5x4: o golo sofrido termina a redução e pode entrar um jogador', () => {
  const g = setup(); g.play(10); const id = g.out(); g.play(40); expect(g.us()).toEqual([80]); expect(g.s.state.ready(g.s.elapsed)).toBe(0);
  g.goal('them'); expect(g.us()).toEqual([0]); expect(g.s.state.ready(g.s.elapsed)).toBe(1);
  expect(() => g.s.apply(change({ added: [id] }))).toThrow(/expulso/);
  g.s.apply(change({ added: [g.s.state.bench[0]] })); expect(g.us()).toEqual([]); expect(g.s.state.strength(g.s.elapsed)).toEqual([5, 5]);
  expect(integrity(g.s.state, g.s.elapsed).valid).toBe(true);
});
test('4x5: se marcar quem tem menos jogadores, a contagem continua', () => { const g = setup(); g.out(); g.play(30); g.goal('us'); expect(g.us()).toEqual([90]); });
test('4x4: nenhum golo repõe jogadores', () => {
  const g = setup(); g.out(); g.red(); g.play(30); expect(g.s.state.strength(g.s.elapsed)).toEqual([4, 4]);
  g.goal('them'); g.goal('us'); expect(g.us()).toEqual([90]); expect(g.them()).toEqual([90]);
});
test('dois expulsos: cada um tem a sua contagem e um golo só repõe o primeiro', () => {
  const g = setup(); g.out(); g.play(30); g.out(); g.play(20); expect(g.us()).toEqual([70, 100]);
  g.goal('them'); expect(g.us()).toEqual([0, 100]); g.goal('them'); expect(g.us()).toEqual([0, 0]);
});
test('5x3 sem golos: entram à medida que cada contagem termina', () => {
  const g = setup(); g.out(); g.play(30); g.out(); g.play(90); expect(g.us()).toEqual([0, 30]); g.s.apply(change({ added: [g.s.state.bench[0]] })); expect(g.us()).toEqual([30]); g.play(30); expect(g.us()).toEqual([0]);
});
test('3x4: marcar em superioridade repõe um jogador a quem tem três', () => { const g = setup(); g.out(); g.red(); g.red(); g.play(10); g.goal('us'); expect(g.them()).toEqual([110]); expect(g.us()).toEqual([110]); });
test('golo já depois dos 2 minutos não mexe na expulsão seguinte por engano', () => { const g = setup(); g.red(); g.play(130); g.goal('us'); expect(g.them()).toEqual([]); g.red(); expect(g.them()).toEqual([120]); });
test('anular ou corrigir o golo refaz a contagem', () => {
  const g = setup(); g.out(); g.play(40); const e = g.goal('them'); expect(g.us()).toEqual([0]); g.s.undo(); expect(g.us()).toEqual([80]);
  const f = g.goal('them'); g.s.editMark(f.id, { mark: 'goal', team: 'us' }, 40_000); expect(g.us()).toEqual([80]); expect([g.s.state.score('us'), g.s.state.score('them')]).toEqual([1, 0]); expect(e.id).not.toBe(f.id);
});
test('repor antes do tempo termina a redução', () => { const g = setup(); g.out(); g.play(40); g.s.apply(change({ added: [g.s.state.bench[0]] })); expect(g.us()).toEqual([]); expect(g.s.state.serving('us', g.s.elapsed)).toEqual([]); });
test('a contagem só anda com o relógio e passa de uma parte para a outra', () => {
  const g = setup(); g.play(1150); g.red(); g.out(); g.wait(300); expect(g.us()).toEqual([120]); g.play(50); g.s.endPeriod(); g.wait(900); expect(g.us()).toEqual([70]); expect(g.them()).toEqual([70]);
  g.s.start(); g.wait(60); g.s.pause(); expect(g.us()).toEqual([10]);
});
test('guarda-redes expulso: entra o suplente para a baliza e sai um jogador de campo', () => {
  const g = setup(), st = g.s.state, gk = st.slots[0]!, second = st.bench.find((i) => st.isGk(i))!, field = st.slots[3]!;
  g.s.expel(gk, { in: second, out: field }); expect(g.s.state.slots[0]).toBe(second); expect(g.s.state.slots[3]).toBeNull(); expect(g.s.state.expelled.has(gk)).toBe(true); expect(g.s.state.bench).toContain(field); expect(g.us()).toEqual([120]);
  g.s.undo(); expect(g.s.state.slots[0]).toBe(gk); expect(g.s.state.onCourt.length).toBe(5);
  g.s.expel(gk, { keeper: field }); expect(g.s.state.slots[0]).toBe(field); expect(g.s.state.flying).toBe(field); expect(g.s.state.onCourt.length).toBe(4);
});
test('suplente expulso: a equipa continua com cinco e ele não volta', () => {
  const g = setup(), id = g.s.state.bench[2]; g.s.expel(id); expect(g.s.state.onCourt.length).toBe(5); expect(g.us()).toEqual([]); expect(g.s.state.bench).not.toContain(id);
  expect(() => g.s.substitute([{ out: g.s.state.slots[1]!, in: id }])).toThrow(/expulso/);
});
test('golos contam para o cinco certo e o autor pode ser indicado depois', () => {
  const g = setup(); g.play(20); const before = g.s.state.slots[1]!, sub = g.s.state.bench.find((i) => !g.s.state.isGk(i))!;
  g.s.substitute([{ out: before, in: sub }]); const e = g.goal('us'); // registado já depois da troca, na mesma paragem
  let p = playerStats(g.s.state, g.s.elapsed); expect(p.find((x) => x.id === before)!.scored).toBe(1); expect(p.find((x) => x.id === sub)!.scored).toBe(0);
  g.s.editMark(e.id, { mark: 'goal', team: 'us', playerID: before }, 20_000); g.play(10); g.goal('them'); p = playerStats(g.s.state, g.s.elapsed);
  expect(p.find((x) => x.id === before)).toMatchObject({ goals: 1, scored: 1, conceded: 0 }); expect(p.find((x) => x.id === sub)).toMatchObject({ goals: 0, scored: 0, conceded: 1 });
  expect(quartetStats(g.s.state, g.s.elapsed).map((q) => [q.scored, q.conceded]).sort()).toEqual([[0, 1], [1, 0]]);
});
test('situação numérica de cada golo', () => {
  const g = setup(); g.play(5); g.goal('us'); g.red(); g.play(5); g.goal('us'); g.play(5); g.goal('us'); g.out(); g.play(5); g.goal('them');
  expect(goals(g.s.state).map((x) => `${x.us}-${x.them} ${x.situation}`)).toEqual(['1-0 5x5', '2-0 5x4', '3-0 5x5', '3-1 4x5']);
});
test('penálti logo após a expulsão: o golo conta em superioridade', () => { const g = setup(); g.play(5); g.out(); g.goal('them'); expect(goals(g.s.state)[0].situation).toBe('4x5'); expect(g.us()).toEqual([0]); });
test('faltas por parte, e as da 2.ª continuam no prolongamento', () => {
  const g = setup(), f = (t: Side) => g.s.mark({ mark: 'foul', team: t }); f('us'); f('us'); f('them'); expect([g.s.state.fouls('us'), g.s.state.fouls('them')]).toEqual([2, 1]);
  g.s.endPeriod(); expect(g.s.state.fouls('us')).toBe(0); g.s.start(); f('us'); f('us'); f('us'); g.s.endPeriod(); g.s.addExtraPeriod(300_000); g.s.start(); f('us'); expect(g.s.state.fouls('us')).toBe(4); expect(g.s.state.fouls('us', 1)).toBe(2);
  expect(() => g.s.mark({ mark: 'timeout', team: 'us' })).toThrow(/prolongamento/);
});
test('um desconto por equipa e por parte; pára o relógio', () => {
  const g = setup(); g.s.start(); g.wait(5); g.s.mark({ mark: 'timeout', team: 'us' }); expect(g.s.isRunning).toBe(false); expect(() => g.s.mark({ mark: 'timeout', team: 'us' })).toThrow(/já usou/); g.s.mark({ mark: 'timeout', team: 'them' });
  g.s.endPeriod(); g.s.start(); g.s.mark({ mark: 'timeout', team: 'us' }); expect(g.s.state.timeoutUsed('us')).toBe(true);
});
test('correção do relógio move também golos e faltas; reabrir dá o mesmo estado', () => {
  const g = setup(); g.play(60); g.goal('us'); g.out(); expect(() => g.s.correct('counted', 10_000)).toThrow(/recua/); g.s.correct('counted', 10_000, true); expect(g.s.state.marks[0].at).toBe(50_000);
  const r = replay(g.s.match, g.s.events); expect(r.penalties).toEqual(g.s.state.penalties); expect(r.marks).toEqual(g.s.state.marks); expect(history(r, g.s.events).some((l) => l.title === 'Golo' && l.detail.startsWith('1-0'))).toBe(true);
});
test('anular depois de indicar o marcador retira o golo de uma vez', () => {
  const g = setup(); g.play(10); g.s.mark({ mark: 'foul', team: 'us' }); const e = g.goal('us'); g.s.editMark(e.id, { mark: 'goal', team: 'us', playerID: g.s.state.slots[1]! }, 10_000);
  g.s.undo(); expect(g.s.state.score('us')).toBe(0); expect(g.s.state.fouls('us')).toBe(1); g.s.undo(); expect(g.s.state.fouls('us')).toBe(0);
});
test('exportação: XML, CSV, JSON e PDF com golos, faltas e expulsões', () => {
  const g = setup(); g.play(60); const e = g.goal('us'); g.s.editMark(e.id, { mark: 'goal', team: 'us', playerID: g.s.state.slots[1]! }, 60_000); g.red(); g.play(30); g.s.mark({ mark: 'foul', team: 'them' }); g.goal('us'); g.out(); g.s.mark({ mark: 'timeout', team: 'them' }); g.play(20);
  expect(g.s.state.marks[0].edited).toBe(false);
  for (const b of ['full', 'effective'] as const) {
    const x = instances(g.s.state, g.s.events, b, { 1: 0 }, g.s.elapsed), of = (c: string) => x.filter((i) => i.code === c);
    expect(of('GOLO MARCADO').length).toBe(2); expect(of('GOLO MARCADO')[1].labels).toContainEqual(['Situacao numerica', '5x4']); expect(of('EXPULSOES').length).toBe(2); expect(of('FALTAS').length).toBe(1); expect(of('DESCONTO DE TEMPO').length).toBe(1);
    const r = of('ADVERSARIO REDUZIDO'); expect(r.length).toBe(1); expect(r[0].labels).toContainEqual(['Duracao', '00:30']);
  }
  const t = csv('marks', g.s.state, g.s.events, g.s.elapsed); expect(t.split('\r\n').length).toBe(1 + 6 + 1); expect(t).toContain('2 a 0;5x4');
  expect(JSON.parse(json(g.s.state, g.s.events, g.s.elapsed))).toMatchObject({ score: { us: 2, them: 0 } });
  expect(reportPDF(g.s.state, g.s.events, g.s.elapsed).byteLength).toBeGreaterThan(5000);
});
test('quem ocupa a baliza é guarda-redes avançado; o guarda-redes que entra volta ao lugar dele', () => {
  const g = setup(), st = () => g.s.state, gk = st().slots[0]!, second = st().bench.find((i) => st().isGk(i))!, field = st().bench.find((i) => !st().isGk(i))!, fixo = st().slots[1]!;
  g.s.play(change({ swaps: [{ out: gk, in: field }] })); expect(st().flying).toBe(field); expect(st().category).toBe('flyingGoalkeeper');
  g.s.swapPositions(field, fixo); expect(st().flying).toBe(fixo); expect(st().slots[0]).toBe(fixo); g.play(30);
  g.s.play(change({ swaps: [{ out: st().slots[3]!, in: second }] })); expect(st().slots[0]).toBe(second); expect(st().slots[3]).toBe(fixo); expect(st().flying).toBeUndefined(); expect(st().category).toBe('standard'); expect(integrity(st(), g.s.elapsed).valid).toBe(true);
  g.s.undo(); expect(st().flying).toBe(fixo); expect(st().onCourt.length).toBe(5);
});
