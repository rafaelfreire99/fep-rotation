import { expect, test, vi } from 'vitest';
import { FORMATIONS, FormationKey, Checkpoint, MatchEvent, change } from '../src/core/types';
import { DeviceClock, MatchSession, MatchStore } from '../src/core/session';
import { demoMatch, demoPlay, demoTeam } from '../src/core/demo';
import { integrity } from '../src/core/stats';
import { gameLayout, toScreen, fromScreen } from '../src/core/layout';
import { dragAction, emptySelection, tapPlayer } from '../src/core/interact';
import { csvCell, parseVideoTime, videoTime } from '../src/core/export';
import { reportPDF } from '../src/pdf';

const game = () => demoMatch(demoTeam(), 1.8e12, 'B');
test('jogo completo: exatamente 200 minutos', () => {
  const s = demoPlay(game()), i = integrity(s.state, s.elapsed);
  expect(i).toMatchObject({ effective: 2_400_000, players: 12_000_000, valid: true });
  expect(new TextDecoder('latin1').decode(reportPDF(s.state, s.events, 0).slice(0, 5))).toBe('%PDF-');
});
test('fecho inesperado com o relógio a contar', () => {
  let now = 0; const w = 1.8e12, m = game(), mk = (e: MatchEvent[], c?: Checkpoint) => new MatchSession(m, e, c, undefined, { now: () => now }, () => w + now);
  const a = mk([]); a.start(); now = 60000; a.substitute([{ out: a.state.slots[1]!, in: a.state.bench[0] }]); now = 68000;
  const c = { seq: a.state.lastSeq, period: 1, elapsed: a.elapsed, wall: w + now }; now = 98000;
  const b = mk(a.events, c);
  expect(b.recovery).toMatchObject({ confirmed: 68000, estimated: 98000 });
  now += 50000; expect(b.elapsed).toBe(68000);
  expect(() => b.pause()).toThrow(); expect(() => b.resolveRecovery(1_170_000, false)).toThrow();
  b.resolveRecovery(1_110_000, true); now += 10000;
  expect(b.elapsed).toBe(100000); expect(b.isRunning).toBe(true); expect(integrity(b.state, b.elapsed).valid).toBe(true);
});
test('falha de gravação: o jogo continua e volta a gravar', async () => {
  let fail = false; const saved: MatchEvent[] = [];
  const st: MatchStore = { append: async (e) => { if (fail) throw new Error(); saved.push(...e); }, checkpoint: () => {} }, s = new MatchSession(game(), [], undefined, st, { now: () => 0 });
  const wait = () => new Promise((r) => setTimeout(r, 5));
  s.start(); await wait(); fail = true; s.pause(); await wait(); expect(s.warning).toBeTruthy();
  fail = false; s.tick(); await wait(); expect(s.warning).toBeUndefined(); expect(saved).toEqual(s.events);
});
test('iPad bloqueado: o relógio recupera o tempo dormido e ignora mudanças de hora', () => {
  let perf = 0, wall = 1e6; vi.spyOn(performance, 'now').mockImplementation(() => perf); vi.spyOn(Date, 'now').mockImplementation(() => wall);
  const c = new DeviceClock(); perf += 1000; wall += 1000; expect(c.now()).toBe(1000);
  c.onHide(); perf += 200; wall += 30000; c.onShow(); expect(c.now()).toBe(31000);
  wall -= 3.6e6; perf += 1000; expect(c.now()).toBe(32000); c.onHide(); perf += 500; wall -= 5000; c.onShow(); expect(c.now()).toBe(32500);
  vi.restoreAllMocks();
});
test('cartões cabem e não se sobrepõem em iPad e telemóvel', () => {
  for (const [w, h] of [[1170, 810], [1342, 1000], [1109, 720], [796, 1100], [374, 740], [359, 560], [750, 365], [640, 340]]) for (const n of [5, 9, 11]) {
    const g = gameLayout(w, h, n), b = g.bench;
    expect(b.rows * b.card.h).toBeLessThanOrEqual(b.area.h + 0.1); expect(b.cols * b.card.w).toBeLessThanOrEqual(b.area.w + 0.1); expect(b.cols * b.rows).toBeGreaterThanOrEqual(n);
    for (const f of Object.keys(FORMATIONS) as FormationKey[]) {
      const p = FORMATIONS[f].points.map((x) => toScreen(x, g));
      p.forEach((a, i) => { expect(a.x - g.card.w / 2).toBeGreaterThanOrEqual(0); expect(a.y + g.card.h / 2).toBeLessThanOrEqual(g.court.h);
        p.slice(i + 1).forEach((q) => expect(Math.abs(a.x - q.x) >= g.card.w - 1 || Math.abs(a.y - q.y) >= g.card.h - 1, `${w}x${h} ${f} ${i}`).toBe(true)); });
    }
    const z = fromScreen(toScreen({ x: 0.5, y: 0.5 }, g).x, toScreen({ x: 0.5, y: 0.5 }, g).y, g); expect(z.x).toBeCloseTo(0.5); expect(z.y).toBeCloseTo(0.5);
  }
});
test('arrastar e tocar', () => {
  const s = new MatchSession(game(), [], undefined, undefined, { now: () => 0 }).state, o = s.slots[1]!, i = s.bench[0], c = change({ swaps: [{ out: o, in: i }] });
  expect(dragAction(i, { t: 'slot', i: 1 }, s)).toEqual({ t: 'change', c }); expect(dragAction(o, { t: 'bench', id: i }, s)).toEqual({ t: 'change', c });
  for (const [a, t] of [[i, { t: 'none' }], [i, { t: 'field', p: { x: 0, y: 0 } }], [o, { t: 'slot', i: 1 }], [i, { t: 'bench', id: s.bench[1] }]] as any) expect(dragAction(a, t, s).t).toBe('cancel');
  const one = tapPlayer(emptySelection(), i, s); expect(one.run).toBeUndefined(); expect(tapPlayer(one.sel, o, s).run).toEqual(c);
});
test('formatos', () => {
  expect(csvCell('=1')).toBe("'=1"); expect(csvCell('a;b')).toBe('"a;b"'); expect(parseVideoTime('1:02:03')).toBe(3723); expect(parseVideoTime('1:75')).toBeUndefined(); expect(videoTime(3723)).toBe('1:02:03');
});
test('cores por tempo em campo', async () => {
  const { tone } = await import('../src/ui/app');
  expect([119_999, 120_000, 179_999, 180_000].map((x) => tone(x, 120, 180))).toEqual(['', 'warn', 'warn', 'late']);
  expect(tone(1e7, 0, 0)).toBe(''); expect(tone(200_000, 120, 0)).toBe('warn'); expect(tone(100_000, 0, 90)).toBe('late');
});
