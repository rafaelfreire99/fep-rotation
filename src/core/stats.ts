import { CATEGORIES, Category, Change, Id, LineupStint, MarkData, Match, MatchEvent, Ms, clock, countdown, displayName, dur, sum } from './types';
import { Mark, MatchState, PENALTY, quartetOf } from './state';

export interface PlayerStats {
  id: Id; number: number; name: string; total: Ms; byPeriod: Ms[]; entries: number; rotations: number;
  average: Ms; longest: Ms; shortest: Ms; usage: number; offCourt: Ms; flying: Ms;
  /** Golos do jogador; golos da equipa e do adversário com ele em campo. */
  goals: number; scored: number; conceded: number;
}
export interface LineupStats { key: string; kind: 'quartet' | 'quintet' | 'special'; category: Category; ids: Id[]; names: string[]; flying?: Id; situation: string; total: Ms; uses: number; average: Ms; share: number; scored: number; conceded: number }

export function playerStats(s: MatchState, live: Ms): PlayerStats[] {
  const goals = s.marks.filter((m) => m.mark === 'goal'), played = s.totalPlayed(live), stints = s.stints(live), lineups = s.lineups(live);
  return s.match.players.map((p) => {
    const d = stints.filter((x) => x.playerID === p.id && dur(x) > 0), all = d.map(dur), total = sum(all, (x) => x);
    return {
      id: p.id, number: p.number, name: displayName(p), total,
      byPeriod: s.clock.lengths.map((_, i) => sum(d.filter((x) => x.period === i + 1), dur)),
      entries: s.entries(p.id, live), rotations: d.length, average: d.length ? Math.floor(total / d.length) : 0,
      longest: Math.max(0, ...all), shortest: all.length ? Math.min(...all) : 0,
      usage: played ? (total / played) * 100 : 0, offCourt: played - total,
      flying: sum(lineups.filter((l) => l.flying === p.id), dur),
      goals: goals.filter((g) => g.team === 'us' && g.playerID === p.id).length,
      scored: goals.filter((g) => g.team === 'us' && g.lineup?.ids.includes(p.id)).length, conceded: goals.filter((g) => g.team === 'them' && g.lineup?.ids.includes(p.id)).length
    };
  });
}

function group(s: MatchState, live: Ms, f: (l: LineupStint) => [LineupStats['kind'], Id[]]): LineupStats[] {
  const played = s.totalPlayed(live), map = new Map<string, LineupStats>();
  let prev: { key: string; l: LineupStint } | undefined;
  const keyOf = (l: LineupStint) => { const [kind, raw] = f(l); return [kind, l.category, l.flying ?? '', ...raw].join('|'); };
  for (const l of s.lineups(live)) {
    if (dur(l) <= 0) continue;
    const [kind, raw] = f(l), key = keyOf(l);
    let g = map.get(key);
    if (!g) {
      const ids = [...raw].sort((a, b) => (s.player(a)?.number ?? 0) - (s.player(b)?.number ?? 0));
      g = { key, kind, category: l.category, ids, names: ids.map((i) => s.name(i)), flying: l.flying, situation: CATEGORIES[l.category] + (l.flying ? `: ${s.name(l.flying)}` : ''), total: 0, uses: 0, average: 0, share: 0, scored: 0, conceded: 0 };
      map.set(key, g);
    }
    g.total += dur(l);
    // Trocar só o guarda-redes não cria uma nova utilização do quarteto.
    if (!(prev && prev.key === key && prev.l.period === l.period && prev.l.end === l.start)) g.uses++;
    prev = { key, l };
  }
  for (const m of s.marks) { const g = m.mark === 'goal' && m.lineup && map.get(keyOf(m.lineup)); if (g) m.team === 'us' ? g.scored++ : g.conceded++; }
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
    ...(c.banned ?? []).map((i) => 'Expulso no banco ' + tag(i)), ...(c.keeper ? [tag(c.keeper) + ' vai para a baliza'] : []), ...c.added.map((i) => 'Entra ' + tag(i)), ...(c.flyingGoalkeeper === undefined ? [] : [c.flyingGoalkeeper ? 'Guarda-redes joga avançado' : 'Guarda-redes recua'])
  ].join('; ');
}
export const MARKS = { goal: ['Golo', 'Golo do adversário'], foul: ['Falta', 'Falta do adversário'], timeout: ['Desconto de tempo', 'Desconto de tempo do adversário'], expulsion: ['Expulsão', 'Expulsão do adversário'] } as const;
export const markTitle = (m: MarkData) => MARKS[m.mark][m.team === 'us' ? 0 : 1];
/** Resultado e situação numérica (nós x adversário) no momento de cada golo. */
export function goals(s: MatchState): { m: Mark; us: number; them: number; situation: string; who: string }[] {
  let us = 0, them = 0;
  return s.marks.filter((m) => m.mark === 'goal').map((m) => {
    m.team === 'us' ? us++ : them++;
    const t = s.playedBefore(m.period) + m.at, i = s.timeline.indexOf(m);
    // Conta as reduções em vigor imediatamente antes do golo.
    const down = s.penalties.filter((p) => p.team === 'them' && s.timeline.findIndex((x) => x.id === p.id) < i && p.start + PENALTY > t && !(p.release && (p.release.at < t || (p.release.at === t && releasedBefore(s, p.release.at, i, m))))).length;
    return { m, us, them, situation: `${m.lineup?.ids.length ?? 5}x${5 - down}${m.lineup?.flying ? ' GR av.' : ''}`, who: m.team === 'them' ? 'Adversário' : m.ownGoal ? 'Autogolo do adversário' : m.playerID ? s.name(m.playerID) : 'Sem marcador' };
  });
}
/** Dois golos no mesmo instante: o primeiro já pode ter terminado a redução. */
const releasedBefore = (s: MatchState, at: Ms, i: number, m: Mark) => s.timeline.slice(0, i).some((x) => 'mark' in x && x.mark === 'goal' && x.team === m.team && s.playedBefore(x.period) + x.at === at);
export function changeTitle(c: Change): string {
  if (c.expelled) return c.banned?.length ? 'Expulsão de um suplente' : 'Expulsão';
  if (c.swaps.length) return ['Substituição', 'Substituição dupla', 'Substituição tripla', 'Troca de quarteto', 'Troca do cinco completo'][Math.min(c.swaps.length, 5) - 1];
  if (c.removed.length) return 'Inferioridade numérica';
  return c.added.length ? 'Reposição de jogador' : 'Guarda-redes avançado';
}
export interface HistoryLine { id: Id; seq: number; period: number; clock: string; wall: number; title: string; detail: string; isOp: boolean; voided: boolean; edited: boolean }
export function history(s: MatchState, events: MatchEvent[]): HistoryLine[] {
  const mk = new Map(s.marks.map((x) => [x.id, x])), sc = new Map(goals(s).map((g) => [g.m.id, g])), who = (d: MarkData) => (d.ownGoal ? 'Autogolo do adversário' : d.playerID ? s.name(d.playerID) : '');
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
      case 'mark': {
        const x = mk.get(e.id), d = x ?? k.data, g = sc.get(e.id);
        isOp = true; period = k.period; c = at(k.period, x?.at ?? k.at); edited = x?.edited ?? false; title = markTitle(d);
        detail = [g ? `${g.us}-${g.them}` : '', who(d), g ? g.situation : '', k.inserted ? '(inserido depois)' : ''].filter(Boolean).join(', '); break;
      }
      case 'markEdit': title = 'Correção de registo'; detail = `Passa a: ${at(byID.get(k.target)?.period ?? e.period, k.at)} - ${markTitle(k.data)}${who(k.data) ? `, ${who(k.data)}` : ''}`; break;
      case 'edit': title = 'Correção de substituição'; detail = `Passa a: ${at(byID.get(k.target)?.period ?? e.period, k.at)} - ${describe(k.change, m)}`; break;
      case 'void': title = 'Anulação'; detail = byID.has(k.target) ? `Anula o registo n.º ${byID.get(k.target)!.seq}` : ''; break;
    }
    out.push({ id: e.id, seq: e.seq, period, clock: c, wall: e.wall, title, detail, isOp, voided: s.voided.has(e.id), edited });
  }
  return out;
}
