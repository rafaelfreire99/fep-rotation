import { Match, Player, Position, Team, uid } from './types';
import { MatchSession, MatchStore } from './session';

/** Dados fictícios. Os nomes não correspondem a jogadores reais. */
export function demoTeam(): Team {
  const raw: [number, string, string, Position][] = [[1, 'Tomás Vilar', 'Vilar', 'goalkeeper'], [12, 'Duarte Pena', 'Pena', 'goalkeeper'], [2, 'Simão Arouca', 'Simão', 'fixo'], [3, 'Lourenço Brito', 'Brito', 'fixo'],
    [4, 'Vasco Lameira', 'Vasco', 'fixo'], [5, 'Gil Marvão', 'Gil', 'ala'], [6, 'Rui Tábuas', 'Rui T.', 'ala'], [7, 'Salvador Reis', 'Salvador', 'ala'], [8, 'Xavier Couto', 'Xavier', 'ala'], [9, 'Martim Seixo', 'Martim', 'pivo'],
    [10, 'Afonso Quina', 'Quina', 'universal'], [11, 'Bento Falcão', 'Bento', 'pivo'], [13, 'Dinis Aveleda', 'Dinis', 'ala'], [14, 'Ivo Sarmento', 'Ivo', 'universal']];
  const players = raw.map(([number, fullName, shortName, position]): Player => ({ id: uid(), number, fullName, shortName, position, isGoalkeeper: position === 'goalkeeper' }));
  const ids = (n: number[]) => n.map((x) => players.find((p) => p.number === x)!.id);
  return { id: uid(), name: 'Equipa Demonstração', players, quartets: [{ id: uid(), name: 'Quarteto A', playerIDs: ids([2, 5, 7, 9]) }, { id: uid(), name: 'Quarteto B', playerIDs: ids([3, 6, 8, 11]) }] };
}
export function demoMatch(t: Team, date: number, opponent: string): Match {
  const ids = (n: number[]) => n.map((x) => t.players.find((p) => p.number === x)!.id);
  return { id: uid(), teamID: t.id, teamName: t.name, opponent, competition: 'Jogo de demonstração', label: '', date, players: [...t.players].sort((a, b) => a.number - b.number), starters: ids([1, 2, 5, 7, 9]), periodLengths: [1_200_000, 1_200_000], formation: 'diamond', quartets: t.quartets };
}
/** Joga um jogo completo com substituições variadas, incluindo guarda-redes avançado no fim. */
export function demoPlay(m: Match, store?: MatchStore): MatchSession {
  let now = 0, x = 7;
  const rnd = (n: number) => { x = (x * 48271) % 2147483647; return x % n; };
  const s = new MatchSession(m, [], undefined, store, { now: () => now }, () => m.date + now);
  for (let p = 1; p <= 2; p++) {
    s.start();
    while (s.isRunning) {
      now += 35_000 + rnd(70_000); s.tick();
      if (!s.isRunning) break;
      const st = s.state, court = st.onCourt.filter((i) => !st.isGk(i) && i !== st.flying), bench = st.bench.filter((i) => !st.isGk(i));
      if (p === 2 && s.remaining < 180_000 && st.hasGoalkeeper) { s.substitute([{ out: st.onCourt.find((i) => st.isGk(i))!, in: bench[rnd(bench.length)] }]); continue; }
      const n = [1, 1, 2, 1, 4][rnd(5)], o = rnd(court.length), b = rnd(bench.length);
      s.substitute([...Array(n).keys()].map((i) => ({ out: court[(o + i) % court.length], in: bench[(b + i) % bench.length] })));
      if (rnd(4) === 0) s.mark({ mark: 'foul', team: rnd(2) ? 'us' : 'them' });
      if (rnd(8) === 0) {
        now += 6_000 + rnd(9_000); s.tick();
        if (!s.isRunning) break;
        const us = rnd(5) < 3, field = s.state.onCourt.filter((i) => !s.state.isGk(i));
        s.mark({ mark: 'goal', team: us ? 'us' : 'them', playerID: us ? field[rnd(field.length)] : undefined }); now += 25_000; s.start();
      } else if (s.remaining < 600_000 && !s.state.timeoutUsed('us')) { s.mark({ mark: 'timeout', team: 'us' }); now += 60_000; s.start(); }
      if (rnd(3) === 0) { s.pause(); now += 8_000 + rnd(20_000); s.start(); }
    }
    s.endPeriod(); now += 600_000;
  }
  s.endMatch();
  return s;
}
