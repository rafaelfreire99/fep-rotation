import { CATEGORIES, Category, Change, Id, LineupStint, Match, MatchEvent, Ms, clock, countdown, displayName, dur, sum } from './types';
import { MatchState, quartetOf } from './state';

export interface PlayerStats {
  id: Id; number: number; name: string; total: Ms; byPeriod: Ms[]; entries: number; rotations: number;
  average: Ms; longest: Ms; shortest: Ms; usage: number; offCourt: Ms; flying: Ms;
}
export interface LineupStats { key: string; kind: 'quartet' | 'quintet' | 'special'; category: Category; ids: Id[]; names: string[]; flying?: Id; situation: string; total: Ms; uses: number; average: Ms; share: number }

export function playerStats(s: MatchState, live: Ms): PlayerStats[] {
  const played = s.totalPlayed(live), stints = s.stints(live), lineups = s.lineups(live);
  return s.match.players.map((p) => {
    const d = stints.filter((x) => x.playerID === p.id && dur(x) > 0), all = d.map(dur), total = sum(all, (x) => x);
    return {
      id: p.id, number: p.number, name: displayName(p), total,
      byPeriod: s.clock.lengths.map((_, i) => sum(d.filter((x) => x.period === i + 1), dur)),
      entries: s.entries(p.id, live), rotations: d.length, average: d.length ? Math.floor(total / d.length) : 0,
      longest: Math.max(0, ...all), shortest: all.length ? Math.min(...all) : 0,
      usage: played ? (total / played) * 100 : 0, offCourt: played - total,
      flying: sum(lineups.filter((l) => l.flying === p.id), dur)
    };
  });
}

function group(s: MatchState, live: Ms, f: (l: LineupStint) => [LineupStats['kind'], Id[]]): LineupStats[] {
  const played = s.totalPlayed(live), map = new Map<string, LineupStats>();
  let prev: { key: string; l: LineupStint } | undefined;
  for (const l of s.lineups(live)) {
    if (dur(l) <= 0) continue;
    const [kind, raw] = f(l), key = [kind, l.category, l.flying ?? '', ...raw].join('|');
    let g = map.get(key);
    if (!g) {
      const ids = [...raw].sort((a, b) => (s.player(a)?.number ?? 0) - (s.player(b)?.number ?? 0));
      g = { key, kind, category: l.category, ids, names: ids.map((i) => s.name(i)), flying: l.flying, situation: CATEGORIES[l.category] + (l.flying ? `: ${s.name(l.flying)}` : ''), total: 0, uses: 0, average: 0, share: 0 };
      map.set(key, g);
    }
    g.total += dur(l);
    // Trocar só o guarda-redes não cria uma nova utilização do quarteto.
    if (!(prev && prev.key === key && prev.l.period === l.period && prev.l.end === l.start)) g.uses++;
    prev = { key, l };
  }
  return [...map.values()].map((g) => ({ ...g, average: Math.floor(g.total / g.uses), share: played ? (g.total / played) * 100 : 0 })).sort((a, b) => b.total - a.total);
}
export const quintetStats = (s: MatchState, live: Ms) => group(s, live, (l) => [l.ids.length === 5 ? 'quintet' : 'special', l.ids]);
export const quartetStats = (s: MatchState, live: Ms) => group(s, live, (l) => { const q = quartetOf(l); return q ? ['quartet', q] : ['special', l.ids]; });

/** A soma dos tempos individuais tem de ser igual ao integral dos jogadores em campo. */
export function integrity(s: MatchState, live: Ms) {
  const effective = s.totalPlayed(live), players = sum(s.match.players, (p) => s.total(p.id, live)), court = sum(s.lineups(live), (l) => dur(l) * l.ids.length);
  const quintets = sum(quintetStats(s, live), (x) => x.total), quartets = sum(quartetStats(s, live), (x) => x.total);
  return { effective, players, court, quintets, quartets, valid: players === court && quintets === effective && quartets === effective };
}

// Histórico legível
export const periodName = (p: number, regular: number) => (p <= regular ? `${p}.ª parte` : `${p - regular}.ª parte do prolongamento`);
export function describe(c: Change, m: Match): string {
  const tag = (id: Id) => { const p = m.players.find((x) => x.id === id); return p ? `n.º ${p.number} ${displayName(p)}` : '?'; };
  return [
    ...c.swaps.map((s) => `Sai ${tag(s.out)} / Entra ${tag(s.in)}`), ...c.removed.map((i) => (c.expelled ? 'Expulso ' : 'Sai sem substituto ') + tag(i)),
    ...c.added.map((i) => 'Entra ' + tag(i)), ...(c.flyingGoalkeeper === undefined ? [] : [c.flyingGoalkeeper ? 'Guarda-redes joga avançado' : 'Guarda-redes recua'])
  ].join('; ');
}
export function changeTitle(c: Change): string {
  if (c.swaps.length) return ['Substituição', 'Substituição dupla', 'Substituição tripla', 'Troca de quarteto', 'Troca do cinco completo'][Math.min(c.swaps.length, 5) - 1];
  if (c.removed.length) return c.expelled ? 'Expulsão' : 'Inferioridade numérica';
  return c.added.length ? 'Reposição de jogador' : 'Guarda-redes avançado';
}
export interface HistoryLine { id: Id; seq: number; period: number; clock: string; wall: number; title: string; detail: string; isOp: boolean; voided: boolean; edited: boolean }
export function history(s: MatchState, events: MatchEvent[]): HistoryLine[] {
  const m = s.match, reg = m.periodLengths.length, ops = new Map(s.operations.map((o) => [o.id, o])), byID = new Map(events.map((e) => [e.id, e])), out: HistoryLine[] = [];
  const at = (p: number, e: Ms) => countdown(s.clock.remaining(p, e));
  for (const e of events) {
    const k = e.k;
    let title = '', detail = '', c = countdown(e.remaining), period = e.period, isOp = false, edited = false;
    switch (k.t) {
      case 'layout': continue;
      case 'periodStarted': title = e.period === 1 ? 'Início do jogo' : 'Início da ' + periodName(e.period, reg); break;
      case 'periodEnded': title = 'Final da ' + periodName(e.period, reg); break;
      case 'periodAdded': title = 'Prolongamento'; detail = 'Parte adicional de ' + clock(k.length); break;
      case 'matchEnded': title = 'Fim do jogo'; break;
      case 'start': title = 'Relógio a contar'; break;
      case 'pause': title = 'Relógio parado'; break;
      case 'correct':
        title = k.mode === 'counted' ? 'Correção do relógio e dos tempos' : 'Correção só do relógio';
        detail = `${countdown(k.before)} para ${countdown(k.after)}${k.moved.length ? ` (${k.moved.length} operação(ões) reposicionada(s))` : ''}`; break;
      case 'recover': title = 'Jogo recuperado'; detail = `Relógio acertado de ${at(e.period, k.confirmed)} para ${at(e.period, k.chosen)} após interrupção de ${Math.floor(k.gap)} s`; break;
      case 'lineup': {
        const o = ops.get(e.id), ch = o?.change ?? k.change;
        isOp = true; period = k.period; c = at(k.period, o?.at ?? k.at); edited = o?.edited ?? false;
        title = k.preMatch ? 'Ajuste do cinco inicial' : changeTitle(ch);
        detail = describe(ch, m) + (k.inserted ? ' (inserida depois)' : ''); break;
      }
      case 'edit': title = 'Correção de substituição'; detail = `Passa a: ${at(byID.get(k.target)?.period ?? e.period, k.at)} - ${describe(k.change, m)}`; break;
      case 'void': title = 'Anulação'; detail = byID.has(k.target) ? `Anula o registo n.º ${byID.get(k.target)!.seq}` : ''; break;
    }
    out.push({ id: e.id, seq: e.seq, period, clock: c, wall: e.wall, title, detail, isOp, voided: s.voided.has(e.id), edited });
  }
  return out;
}
