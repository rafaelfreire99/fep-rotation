import { Id, Match, MatchEvent, Ms, POSITIONS, Player, clock, countdown, displayName, dur, sum } from './types';
import { MatchState, PENALTY, quartetOf } from './state';
import { changeTitle, goals, history, markTitle, integrity, periodName, playerStats, quartetStats, quintetStats } from './stats';
import { CATEGORIES } from './types';

export type Table = 'players' | 'substitutions' | 'stints' | 'quartets' | 'quintets' | 'marks' | 'history';
export const TABLES: Record<Table, [string, string]> = {
  players: ['Estatísticas individuais', 'individuais'], substitutions: ['Substituições', 'substituicoes'], stints: ['Rotações (stints)', 'stints'],
  quartets: ['Quartetos', 'quartetos'], quintets: ['Quintetos', 'quintetos'], marks: ['Golos, faltas e expulsões', 'golos e faltas'], history: ['Histórico do jogo', 'historico']
};
const dec = (v: number, d: number) => v.toFixed(d).replace('.', ','), secs = (v: Ms) => dec(v / 1000, 3), yes = (b: boolean) => (b ? 'Sim' : 'Não');

export function table(t: Table, s: MatchState, events: MatchEvent[], live: Ms): string[][] {
  const num = (id: Id) => String(s.player(id)?.number ?? ''), at = (p: number, e: Ms) => countdown(s.clock.remaining(p, e));
  switch (t) {
    case 'players': return [['Número', 'Jogador', 'Tempo total', 'Tempo total (s)', ...s.clock.lengths.map((_, i) => `Parte ${i + 1}`), 'Utilização (%)', 'Entradas', 'Rotações', 'Duração média', 'Rotação máxima', 'Rotação mínima', 'Tempo fora de campo', 'Tempo como GR avançado', 'Golos', 'Marcados em campo', 'Sofridos em campo', 'Saldo em campo'],
      ...playerStats(s, live).map((p) => [String(p.number), p.name, clock(p.total), secs(p.total), ...p.byPeriod.map(clock), dec(p.usage, 1), String(p.entries), String(p.rotations), clock(p.average), clock(p.longest), clock(p.shortest), clock(p.offCourt), clock(p.flying), String(p.goals), String(p.scored), String(p.conceded), String(p.scored - p.conceded)])];
    case 'substitutions': return [['Ordem', 'Parte', 'Relógio', 'Tipo', 'N.º sai', 'Sai', 'N.º entra', 'Entra', 'Inserida depois', 'Corrigida'],
      ...s.substitutions.flatMap((o, i) => o.change.swaps.map((w) => [String(i + 1), String(o.period), at(o.period, o.at), changeTitle(o.change), num(w.out), s.name(w.out), num(w.in), s.name(w.in), yes(o.inserted), yes(o.edited)]))];
    case 'stints': return [['Número', 'Jogador', 'Parte', 'Rotação', 'Entrada', 'Saída', 'Duração', 'Duração (s)'],
      ...s.stints(live).filter((x) => dur(x) > 0).sort((a, b) => Number(num(a.playerID)) - Number(num(b.playerID)) || a.period - b.period || a.start - b.start)
        .map((x) => [num(x.playerID), s.name(x.playerID), String(x.period), String(x.order), at(x.period, x.start), at(x.period, x.end), clock(dur(x)), secs(dur(x))])];
    case 'quartets': case 'quintets': return [['Jogadores', 'Números', 'Situação', 'Tempo', 'Tempo (s)', '% do jogo', 'Utilizações', 'Duração média', 'Golos marcados', 'Golos sofridos'],
      ...(t === 'quartets' ? quartetStats : quintetStats)(s, live).map((r) => [r.names.join(' / '), r.ids.map(num).join(' / '), r.situation, clock(r.total), secs(r.total), dec(r.share, 1), String(r.uses), clock(r.average), String(r.scored), String(r.conceded)])];
    case 'marks': {
      const g = new Map(goals(s).map((x) => [x.m.id, x]));
      return [['Parte', 'Relógio', 'Registo', 'Equipa', 'Jogador', 'Resultado', 'Situação numérica', 'Cinco em campo', 'Inserido depois', 'Corrigido'],
        ...s.timeline.flatMap((x): string[][] => {
          const base = [String(x.period), at(x.period, x.at)], tail = [yes(x.inserted), yes(x.edited)];
          if ('change' in x) return x.change.expelled ? [...x.change.removed, ...(x.change.banned ?? [])].map((i) => [...base, 'Expulsão', s.match.teamName, s.name(i), '', '', '', ...tail]) : [];
          const y = g.get(x.id);
          return [[...base, markTitle({ mark: x.mark, team: 'us' }), x.team === 'us' ? s.match.teamName : s.match.opponent, y && x.team === 'us' ? y.who : '', y ? `${y.us} a ${y.them}` : '', y?.situation ?? '', y ? (x.lineup?.ids ?? []).map((i) => Number(num(i))).sort((a, b) => a - b).join(' / ') : '', ...tail]];
        })];
    }
    case 'history': return [['Registo', 'Parte', 'Relógio', 'Operação', 'Detalhe', 'Anulado', 'Corrigido', 'Hora do registo'],
      ...history(s, events).map((l) => [String(l.seq), String(l.period), l.clock, l.title, l.detail, yes(l.voided), yes(l.edited), new Date(l.wall).toISOString()])];
  }
}
export function csvCell(raw: string): string {
  const v = /^[=+\-@]/.test(raw) ? "'" + raw : raw; // um nome começado por = seria lido como fórmula
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}
/** CSV para o Excel em português: BOM, ";" e vírgula decimal. */
export const csv = (t: Table, s: MatchState, e: MatchEvent[], live: Ms) => '\uFEFF' + table(t, s, e, live).map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';

export const json = (s: MatchState, events: MatchEvent[], live: Ms) => JSON.stringify({
  schema: 'fep.rotation.match', schemaVersion: '2.1', generatedAt: new Date().toISOString(), phase: s.phase, match: s.match, periods: s.periods(live), players: playerStats(s, live),
  substitutions: s.substitutions.map((o) => ({ id: o.id, period: o.period, elapsedMs: o.at, clockMs: s.clock.remaining(o.period, o.at), swaps: o.change.swaps, inserted: o.inserted, edited: o.edited })),
  score: { us: s.score('us'), them: s.score('them') }, marks: s.marks, penalties: s.penalties,
  stints: s.stints(live), lineupSequence: s.lineups(live), quartets: quartetStats(s, live), quintets: quintetStats(s, live), integrity: integrity(s, live), events
}, null, 2);

export function fileName(m: Match, suffix: string, ext: string): string {
  const d = new Date(m.date), iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${iso} ${m.teamName} - ${m.opponent} ${suffix}`.replace(/[^\p{L}\p{N} ._-]/gu, '-') + '.' + ext;
}

// ---------- XML do Sportscode ----------
export type Base = 'full' | 'effective';
type Pt = { e: Ms; r: number };

/** Passa de tempo efetivo a tempo de vídeo, pela hora a que cada evento foi registado. */
export class VideoTimeline {
  private points = new Map<number, Pt[]>();
  running = new Map<number, [number, number][]>();
  duration = new Map<number, number>();
  startWall = new Map<number, MatchEvent>();
  constructor(s: MatchState, events: MatchEvent[]) {
    const ev = [...events].sort((a, b) => a.seq - b.seq), undone: [number, number, Ms][] = [];
    for (const e of ev) if (e.k.t === 'void') {
      const target = e.k.target, c = ev.find((x) => x.id === target);
      if (c?.k.t === 'correct' && c.k.mode === 'counted') undone.push([c.seq, e.seq, c.k.delta]);
    }
    for (let p = 1; p <= s.period; p++) {
      const start = ev.find((e) => e.k.t === 'periodStarted' && e.period === p && !s.voided.has(e.id));
      if (!start) continue;
      const list: Pt[] = [{ e: 0, r: 0 }], spans: [number, number][] = [];
      let last = 0, since: number | undefined;
      const stop = () => { if (since !== undefined) spans.push([since, Math.max(since, last)]); since = undefined; };
      for (const e of ev) {
        if (e.period !== p || e.seq <= start.seq) continue;
        last = Math.max(last, (e.wall - start.wall) / 1000);
        list.push({ e: e.elapsed + sum(undone.filter(([a, b]) => a < e.seq && e.seq <= b), (u) => u[2]), r: last });
        if (s.voided.has(e.id)) continue;
        if (e.k.t === 'start') since = last;
        else if (e.k.t === 'pause' || e.k.t === 'periodEnded') stop();
        else if (e.k.t === 'correct' && e.k.mode === 'counted') list.push({ e: Math.max(0, e.elapsed - e.k.delta), r: last });
        else if (e.k.t === 'recover') { list.push({ e: e.k.chosen, r: last }); if (!e.k.resumed) stop(); }
      }
      stop();
      this.points.set(p, list); this.running.set(p, spans); this.duration.set(p, last); this.startWall.set(p, start);
    }
  }
  /** Com o relógio parado nesse instante, a entrada usa o recomeço e a saída usa a paragem. */
  real(p: number, t: Ms, entering: boolean): number {
    const l = this.points.get(p);
    if (!l || l.length < 2) return t / 1000;
    let hit = -1;
    for (let i = 0; i + 1 < l.length; i++) {
      if (entering ? l[i].e <= t && l[i + 1].e > t : l[i].e <= t && l[i + 1].e >= t) { hit = i; if (!entering) break; }
    }
    if (hit < 0) return ([...l].reverse().find((x) => x.e <= t) ?? l[l.length - 1]).r;
    return Math.min(l[hit + 1].r, l[hit].r + (t - l[hit].e) / 1000);
  }
}
export interface Instance { start: number; end: number; code: string; labels: [string, string][] }
const row = (p: Player) => `${String(p.number).padStart(2, '0')} ${displayName(p)}`;

/** Início de cada parte no vídeo, com as partes seguidas e sem intervalo. */
export function defaultStarts(s: MatchState, events: MatchEvent[], base: Base, live: Ms): Record<number, number> {
  const v = new VideoTimeline(s, events), out: Record<number, number> = {};
  let t = 0;
  for (const p of s.periods(live)) if (p.played > 0) { out[p.number] = t; t += base === 'full' ? v.duration.get(p.number) ?? 0 : p.played / 1000; }
  return out;
}
export function instances(s: MatchState, events: MatchEvent[], base: Base, starts: Record<number, number>, live: Ms, margin = 5): Instance[] {
  const v = new VideoTimeline(s, events), reg = s.match.periodLengths.length, out: Instance[] = [];
  const time = (p: number, e: Ms, entering: boolean) => (starts[p] ?? 0) + (base === 'full' ? v.real(p, e, entering) : e / 1000);
  const at = (p: number, e: Ms) => countdown(s.clock.remaining(p, e)), numbers = (ids: Id[]) => ids.map((i) => s.player(i)!.number).sort((a, b) => a - b).join('-');
  const add = (p: number, a: Ms, b: Ms, code: string, extra: [string, string][]) => {
    const start = time(p, a, true);
    out.push({ start, end: Math.max(start, time(p, b, false)), code, labels: [['Parte', periodName(p, reg)], ['Relogio entrada', at(p, a)], ['Relogio saida', at(p, b)], ['Duracao', clock(b - a)], ...extra] });
  };
  const lineups = s.lineups(live).filter((l) => dur(l) > 0);
  for (const p of [...s.match.players].sort((a, b) => a.number - b.number))
    for (const x of s.stints(live).filter((y) => y.playerID === p.id && dur(y) > 0).sort((a, b) => a.period - b.period || a.start - b.start))
      add(x.period, x.start, x.end, row(p), [['Rotacao', String(x.order)], ['Posicao', POSITIONS[p.position]]]);
  for (const l of lineups) {
    const players = l.ids.map((i) => s.player(i)!).sort((a, b) => a.number - b.number).map((p): [string, string] => ['Jogador', row(p)]);
    if (l.category !== 'inferiority') add(l.period, l.start, l.end, 'QUINTETO', [['Combinacao', numbers(l.ids)], ['Situacao', CATEGORIES[l.category]], ...players]);
    else add(l.period, l.start, l.end, 'INFERIORIDADE', [['Combinacao', numbers(l.ids)], ...players]);
    if (l.flying) add(l.period, l.start, l.end, 'GR AVANCADO', [['GR avancado', row(s.player(l.flying)!)], ['Combinacao', numbers(l.ids)]]);
  }
  let run: { p: number; a: Ms; b: Ms; ids: Id[] } | undefined;
  const flush = () => { if (run) add(run.p, run.a, run.b, 'QUARTETO', [['Combinacao', numbers(run.ids)]]); run = undefined; };
  for (const l of lineups) {
    const q = quartetOf(l);
    if (!q) { flush(); continue; }
    if (run && run.ids.join() === q.join() && run.p === l.period && run.b === l.start) run.b = l.end;
    else { flush(); run = { p: l.period, a: l.start, b: l.end, ids: q }; }
  }
  flush();
  for (const o of s.substitutions) {
    let t = time(o.period, o.at, false);
    const e = events.find((x) => x.id === o.id), first = v.startWall.get(o.period);
    // Feita em jogo e nunca corrigida: a hora do registo é o momento exato.
    if (base === 'full' && !o.inserted && !o.edited && e && first && e.seq > first.seq) t = (starts[o.period] ?? 0) + Math.max(0, (e.wall - first.wall) / 1000);
    out.push({ start: Math.max(0, t - margin), end: t + margin, code: 'SUBSTITUICOES', labels: [['Parte', periodName(o.period, reg)], ['Relogio', at(o.period, o.at)], ['Tipo', changeTitle(o.change)],
      ...o.change.swaps.flatMap((w): [string, string][] => [['Sai', row(s.player(w.out)!)], ['Entra', row(s.player(w.in)!)]])] });
  }
  // Momento de vídeo de um registo: a hora a que foi feito ou, se foi inserido ou corrigido, o do relógio.
  const moment = (x: { id: Id; period: number; at: Ms; inserted: boolean; edited: boolean }) => {
    const e = events.find((y) => y.id === x.id), first = v.startWall.get(x.period);
    return base === 'full' && !x.inserted && !x.edited && e && first && e.seq > first.seq ? (starts[x.period] ?? 0) + Math.max(0, (e.wall - first.wall) / 1000) : time(x.period, x.at, false);
  };
  const point = (x: Parameters<typeof moment>[0], code: string, before: number, after: number, labels: [string, string][]) => { const t = moment(x); out.push({ start: Math.max(0, t - before), end: t + after, code, labels: [['Parte', periodName(x.period, reg)], ['Relogio', at(x.period, x.at)], ...labels] }); };
  for (const g of goals(s)) {
    const five = (g.m.lineup?.ids ?? []).map((i): [string, string] => ['Jogador', row(s.player(i)!)]), who: [string, string][] = g.m.team === 'us' ? [['Marcador', g.m.playerID ? row(s.player(g.m.playerID)!) : g.who]] : [];
    point(g.m, g.m.team === 'us' ? 'GOLO MARCADO' : 'GOLO SOFRIDO', 15, 5, [['Resultado', `${g.us}-${g.them}`], ['Situacao numerica', g.situation], ...who, ...five]);
  }
  for (const m of s.marks) if (m.mark === 'foul' || m.mark === 'timeout') point(m, m.mark === 'foul' ? 'FALTAS' : 'DESCONTO DE TEMPO', 5, 5, [['Equipa', m.team === 'us' ? s.match.teamName : s.match.opponent]]);
  const seen = new Set<Id>();
  for (const x of s.timeline) if ('change' in x ? x.change.expelled : x.mark === 'expulsion') {
    if (seen.has(x.id)) continue; seen.add(x.id);
    point(x, 'EXPULSOES', 10, 5, 'change' in x ? [['Equipa', s.match.teamName], ...[...x.change.removed, ...(x.change.banned ?? [])].map((i): [string, string] => ['Jogador', row(s.player(i)!)])] : [['Equipa', s.match.opponent]]);
  }
  // Tempo em que o adversário jogou reduzido, parte a parte.
  for (const p of s.penalties) if (p.team === 'them') {
    const end = Math.min(p.start + PENALTY, p.release?.at ?? Infinity, s.totalPlayed(live));
    for (const q of s.periods(live)) { const o = s.playedBefore(q.number), a = Math.max(p.start, o), b = Math.min(end, o + q.played); if (q.number >= p.period && b > a) add(q.number, a - o, b - o, 'ADVERSARIO REDUZIDO', []); }
  }
  if (base === 'full') for (const [p, spans] of v.running) {
    const o = starts[p] ?? 0, labels: [string, string][] = [['Parte', periodName(p, reg)]];
    spans.forEach(([a, b], i) => {
      out.push({ start: o + a, end: o + b, code: 'TEMPO UTIL', labels });
      if (spans[i + 1] && spans[i + 1][0] > b) out.push({ start: o + b, end: o + spans[i + 1][0], code: 'TEMPO PARADO', labels });
    });
  }
  return out.filter((i) => i.end > i.start);
}
const COLORS: Record<string, number[]> = {
  'TEMPO UTIL': [15677, 55002, 35980], 'TEMPO PARADO': [38036, 38036, 38036], SUBSTITUICOES: [65535, 31354, 26214], 'GR AVANCADO': [65535, 51400, 17733],
  'GOLO MARCADO': [15677, 55002, 35980], 'GOLO SOFRIDO': [52428, 13107, 13107], FALTAS: [65535, 51400, 17733], EXPULSOES: [52428, 13107, 13107], 'ADVERSARIO REDUZIDO': [15677, 55002, 35980], 'DESCONTO DE TEMPO': [38036, 38036, 38036],
  INFERIORIDADE: [52428, 13107, 13107], QUINTETO: [23644, 50372, 59110], QUARTETO: [23644, 50372, 59110]
};
/** O manual do Sportscode pede para não usar entidades XML. */
const safe = (t: string) => t.replace(/[\u0000-\u001f]/g, '').replace(/&/g, 'e').replace(/</g, '(').replace(/>/g, ')');
export function sportscodeXML(s: MatchState, events: MatchEvent[], base: Base, starts: Record<number, number>, live: Ms): string {
  const list = instances(s, events, base, starts, live), rows = [...new Set(list.map((i) => i.code))];
  let x = '<?xml version="1.0" encoding="UTF-8"?>\n<file>\n<ALL_INSTANCES>\n';
  list.forEach((i, n) => {
    x += `<instance>\n<ID>${n + 1}</ID>\n<start>${i.start.toFixed(3)}</start>\n<end>${i.end.toFixed(3)}</end>\n<code>${safe(i.code)}</code>\n`;
    for (const [g, t] of i.labels) x += `<label>\n<group>${g}</group>\n<text>${safe(t)}</text>\n</label>\n`;
    x += '</instance>\n';
  });
  x += '</ALL_INSTANCES>\n<ROWS>\n';
  for (const r of rows) { const c = COLORS[r] ?? [14649, 34695, 58853]; x += `<row>\n<code>${safe(r)}</code>\n<R>${c[0]}</R>\n<G>${c[1]}</G>\n<B>${c[2]}</B>\n</row>\n`; }
  return x + '</ROWS>\n</file>\n';
}
export const videoTime = (v: number) => { const s = Math.round(v); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
/** Aceita "SS", "MM:SS" ou "H:MM:SS". */
export function parseVideoTime(t: string): number | undefined {
  const p = t.trim().split(':');
  if (p.length > 3 || !p.every((x) => /^\d+$/.test(x)) || p.slice(1).some((x) => Number(x) > 59)) return undefined;
  return p.reduce((a, x) => a * 60 + Number(x), 0);
}
