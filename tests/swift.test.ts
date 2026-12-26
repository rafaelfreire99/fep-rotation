import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Match, Swap, change, Player } from '../src/core/types';
import { MatchSession } from '../src/core/session';
import { Table, csv, defaultStarts, sportscodeXML } from '../src/core/export';
import { integrity } from '../src/core/stats';

/** Os mesmos comandos, no motor Swift (referência) e neste, têm de dar o mesmo estado após cada passo. */
const games = JSON.parse(readFileSync(new URL('./swift-reference.json', import.meta.url), 'utf8')) as any[];

test(`${games.length} jogos aleatórios iguais ao motor de referência`, () => {
  let ok = 0, steps = 0, same = 0;
  for (const g of games) {
    const players: Player[] = g.players.map((p: any) => ({ id: p.id, fullName: '', shortName: p.shortName, number: p.number, position: p.position, isGoalkeeper: p.gk }));
    const m: Match = { id: 'm', teamID: 't', teamName: 'A', opponent: 'B', competition: '', label: '', date: 1.8e12, players, starters: g.starters, periodLengths: [g.len, g.len], formation: 'diamond', quartets: [] };
    let now = 0, moved = false;
    const s = new MatchSession(m, [], undefined, undefined, { now: () => now }, () => 1.8e12 + now);
    const id = (i: number) => players[i].id, ix = (x?: string | null) => (x ? players.findIndex((p) => p.id === x) : -1), sw = (a: number[][]): Swap[] => a.map(([o, i]) => ({ out: id(o), in: id(i) }));
    const run: Record<string, (c: any) => void> = {
      start: () => s.start(), pause: () => s.pause(), sub: (c) => s.substitute(sw(c.swaps)), remove: (c) => s.apply(change({ removed: [id(c.i)], expelled: c.x })), add: (c) => s.apply(change({ added: [id(c.i)] })),
      fly: (c) => s.apply(change({ flyingGoalkeeper: c.x })), correct: (c) => s.correct(c.visual ? 'visual' : 'counted', c.d, c.move), undo: () => s.undo(), void: (c) => s.void(s.state.operations[c.i].id),
      edit: (c) => s.edit(s.state.operations[c.i].id, change({ swaps: sw(c.swaps) }), c.at), insert: (c) => s.insert(change({ swaps: sw(c.swaps) }), c.p, c.at),
      endPeriod: () => { if (s.elapsed > 60000) s.endPeriod(); else throw new Error(); }, swapPos: (c) => s.swapPositions(id(c.a), id(c.b)), quartet: (c) => s.applyQuartet({ id: '', name: '', playerIDs: c.q.map(id) }), extra: () => s.addExtraPeriod(50000)
    };
    g.cmds.forEach((c: any, n: number) => {
      now += c.adv; s.tick();
      if (moved) return; // daqui em diante as regras são outras
      let done = true;
      try { run[c.op](c); } catch { done = false; }
      expect(done, `${n} ${c.op}`).toBe(c.ok);
      const t = s.state, e = s.elapsed;
      // Regra nova: quem ocupa a baliza sem ser guarda-redes é GR avançado, mesmo com um guarda-redes noutro lugar.
      if (t.slots[0] && !t.isGk(t.slots[0]) && (c.st[11] !== ix(t.slots[0]) || c.st[12] !== t.category)) moved = true;
      if (moved) return;
      expect([t.phase, t.period, t.running, e, s.remaining, t.slots.map(ix), t.bench.map(ix), players.map((p) => t.total(p.id, e)), players.map((p) => t.entries(p.id, e)), players.map((p) => t.sinceExit(p.id, e) ?? -1),
        t.currentLineupTime(e), ix(t.flying), t.category, s.undoTarget !== undefined], `${n} ${c.op}`).toEqual(c.st);
      steps++; if (done) ok++;
    });
    expect(integrity(s.state, s.elapsed).valid).toBe(true);
    const lines = (x: string) => x.split('\r\n').sort();
    if (moved) continue;
    same++;
    for (const k of ['players', 'substitutions', 'quartets', 'quintets'] as Table[]) { // as colunas dos golos só existem nesta versão
      const extra = k === 'players' ? 4 : k === 'substitutions' ? 0 : 2, cut = (t: string) => t.split('\r\n').map((l) => (l ? l.split(';').slice(0, extra ? -extra : undefined).join(';') : l)).join('\r\n');
      expect(lines(cut(csv(k, s.state, s.events, s.elapsed)))).toEqual(lines(g.csv[k])); }
    const drop = (x: string) => x.replace(/;[^;]*(?=\r\n)/g, ''); // a hora do registo tem outro formato
    expect(drop(csv('history', s.state, s.events, s.elapsed))).toBe(drop(g.csv.history));
    // As expulsões só têm linha própria nesta versão; o resto do XML tem de ser igual, sem contar com a numeração.
    const plain = (x: string) => x.replace(/<(instance|row)>(?:(?!<\/\1>)[^])*<code>EXPULSOES<\/code>(?:(?!<\/\1>)[^])*<\/\1>\n/g, '').replace(/<ID>\d+<\/ID>/g, '');
    for (const b of ['full', 'effective'] as const) expect(plain(sportscodeXML(s.state, s.events, b, defaultStarts(s.state, s.events, b, s.elapsed), s.elapsed))).toBe(plain(g.xml[b]));
  }
  expect(same).toBeGreaterThan(0); expect(steps).toBeGreaterThan(500);
  console.log(`${same} jogos comparados por completo;`, `${steps} operações comparadas, ${ok} aceites e ${steps - ok} recusadas por ambos`);
}, 120000);
