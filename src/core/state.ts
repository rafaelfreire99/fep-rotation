import { Category, Change, FORMATIONS, Id, LineupStint, Match, MatchError, MatchEvent, Ms, Player, Point, Stint, displayName, dur, sum } from './types';

/** Converte entre tempo efetivo contado e relógio oficial, com as correções visuais. */
export class ClockMap {
  shifts: { period: number; at: Ms; delta: Ms }[] = [];
  constructor(public lengths: Ms[]) {}
  length(p: number): Ms { return this.lengths[p - 1] ?? 0; }
  offset(p: number, at: Ms): Ms { return sum(this.shifts.filter((s) => s.period === p && s.at <= at), (s) => s.delta); }
  remaining(p: number, e: Ms): Ms { return Math.max(0, this.length(p) - e + this.offset(p, e)); }
  /** Instante efetivo de um valor do relógio; nos saltos, o mais próximo. */
  elapsed(p: number, remaining: Ms, played: Ms): Ms {
    const own = this.shifts.filter((s) => s.period === p).sort((a, b) => a.at - b.at);
    const bounds: [Ms, Ms, Ms][] = [];
    let from = 0, offset = 0;
    for (const s of own) { bounds.push([from, s.at, offset]); from = s.at; offset += s.delta; }
    bounds.push([from, Math.max(from, played), offset]);
    let best = 0, distance = Infinity;
    for (const [a, b, o] of bounds) {
      const raw = this.length(p) + o - remaining, c = Math.min(Math.max(raw, a), b);
      if (Math.abs(raw - c) < distance) { distance = Math.abs(raw - c); best = c; }
    }
    return best;
  }
}

export type Phase = 'ready' | 'inPeriod' | 'interval' | 'regulationEnded' | 'finished';
export interface Operation { id: Id; seq: number; period: number; at: Ms; change: Change; inserted: boolean; preMatch: boolean; edited: boolean }

/** Estado do jogo, derivado por completo da ficha e dos eventos. */
export class MatchState {
  phase: Phase = 'ready';
  /** Parte atual ou, no intervalo, a seguinte. */
  period = 1;
  running = false;
  base: Ms = 0;
  runningSince?: number;
  clock: ClockMap;
  ended = new Map<number, Ms>();
  lastSeq = 0;
  slots: (Id | null)[];
  points: Point[];
  bench: Id[];
  expelled = new Set<Id>();
  forcedFlying = false;
  flying?: Id;
  stintsClosed: Stint[] = [];
  open = new Map<Id, { start: Ms; order: number; entry?: Id }>();
  lineupsClosed: LineupStint[] = [];
  openLineup?: LineupStint;
  lastExit = new Map<Id, Ms>();
  totals = new Map<Id, Ms>();
  operations: Operation[] = [];
  voided = new Set<Id>();
  private players: Map<Id, Player>;

  constructor(public match: Match) {
    this.clock = new ClockMap([...match.periodLengths]);
    this.players = new Map(match.players.map((p) => [p.id, p]));
    this.slots = [...match.starters];
    this.points = FORMATIONS[match.formation].points.map((p) => ({ ...p }));
    this.bench = match.players.map((p) => p.id).filter((i) => !match.starters.includes(i));
    this.flying = match.starters[0];
    this.refreshFlying();
  }

  player(id: Id | null | undefined): Player | undefined { return id ? this.players.get(id) : undefined; }
  name(id: Id): string { const p = this.players.get(id); return p ? displayName(p) : '?'; }
  isGk(id: Id): boolean { return this.players.get(id)?.isGoalkeeper === true; }
  get onCourt(): Id[] { return this.slots.filter((s): s is Id => s !== null); }
  isOnCourt(id: Id): boolean { return this.slots.includes(id); }
  get hasGoalkeeper(): boolean { return this.onCourt.some((i) => this.isGk(i)); }
  get periodCount(): number { return this.clock.lengths.length; }
  get periodLength(): Ms { return this.clock.length(this.period); }
  get clockOffset(): Ms { return this.clock.offset(this.period, Infinity); }
  /** Tempo efetivo a partir do qual o relógio mostra 00:00. */
  get maxElapsed(): Ms { return Math.max(0, this.periodLength + this.clockOffset); }

  playedBefore(p: number): Ms { return sum([...this.ended].filter(([k]) => k < p), ([, v]) => v); }
  played(p: number, live: Ms): Ms { return this.ended.get(p) ?? (p === this.period && this.phase === 'inPeriod' ? live : 0); }
  totalPlayed(live: Ms): Ms { return sum(this.ended.values(), (v) => v) + (this.phase === 'inPeriod' ? live : 0); }
  periods(live: Ms) { return this.clock.lengths.map((length, i) => ({ number: i + 1, length, played: this.played(i + 1, live), ended: this.ended.has(i + 1) })); }

  stints(live: Ms): Stint[] {
    if (this.phase !== 'inPeriod') return this.stintsClosed;
    return [...this.stintsClosed, ...[...this.open].map(([playerID, o]) => ({ playerID, period: this.period, start: o.start, end: Math.max(o.start, live), order: o.order, entry: o.entry, open: true }))];
  }
  lineups(live: Ms): LineupStint[] {
    if (this.phase !== 'inPeriod' || !this.openLineup) return this.lineupsClosed;
    return [...this.lineupsClosed, { ...this.openLineup, end: Math.max(this.openLineup.start, live) }];
  }
  /** Tempo acumulado em campo. */
  total(id: Id, live: Ms): Ms { return (this.totals.get(id) ?? 0) + (this.currentRotation(id, live) ?? 0); }
  /** Permanência consecutiva atual; undefined no banco. */
  currentRotation(id: Id, live: Ms): Ms | undefined {
    const o = this.open.get(id);
    return o && (this.phase === 'inPeriod' ? Math.max(0, live - o.start) : 0);
  }
  sinceExit(id: Id, live: Ms): Ms | undefined {
    const e = this.lastExit.get(id);
    return this.isOnCourt(id) || e === undefined ? undefined : Math.max(0, this.totalPlayed(live) - e);
  }
  currentLineupTime(live: Ms): Ms { return this.phase === 'inPeriod' && this.openLineup ? Math.max(0, live - this.openLineup.start) : 0; }
  /** Entradas: o início do jogo conta; continuar após o intervalo não. */
  entries(id: Id, live: Ms): number {
    const mine = this.stints(live).filter((s) => s.playerID === id).sort((a, b) => a.period - b.period || a.start - b.start);
    let n = 0, prev: Stint | undefined;
    for (const s of mine) {
      if (!(prev && prev.period === s.period - 1 && prev.end === this.ended.get(prev.period) && s.start === 0)) n++;
      prev = s;
    }
    return n;
  }
  get substitutions(): Operation[] { return this.operations.filter((o) => !o.preMatch && o.change.swaps.length > 0); }

  get category(): Category {
    const court = this.onCourt;
    if (court.length < 5) return 'inferiority';
    const g = court.filter((i) => this.isGk(i)).length;
    if (g === 0 || (g === 1 && this.forcedFlying)) return 'flyingGoalkeeper';
    return g === 1 ? 'standard' : 'other';
  }
  refreshFlying(): void {
    const g = this.onCourt.filter((i) => this.isGk(i));
    if (g.length) this.flying = this.forcedFlying && g.length === 1 ? g[0] : undefined;
    else if (this.flying && !this.isOnCourt(this.flying)) this.flying = undefined;
  }

  /** Valida por completo antes de alterar: ou tudo ou nada. */
  validate(c: Change): void {
    if (!c.swaps.length && !c.removed.length && !c.added.length && c.flyingGoalkeeper === undefined) throw new MatchError('Não há nenhuma alteração para aplicar.');
    const outs = [...c.swaps.map((s) => s.out), ...c.removed], ins = [...c.swaps.map((s) => s.in), ...c.added];
    if (new Set([...outs, ...ins]).size !== outs.length + ins.length) throw new MatchError('O mesmo jogador aparece mais do que uma vez.');
    for (const i of outs) if (!this.isOnCourt(i)) throw new MatchError(`${this.name(i)} não está em campo nesse instante.`);
    for (const i of ins) {
      if (!this.players.has(i)) throw new MatchError('O jogador não está convocado.');
      if (this.isOnCourt(i)) throw new MatchError(`${this.name(i)} já está em campo nesse instante.`);
      if (this.expelled.has(i)) throw new MatchError(`${this.name(i)} foi expulso e não pode voltar a entrar.`);
    }
    if (this.onCourt.length - outs.length + ins.length > 5) throw new MatchError('Não podem estar mais de cinco jogadores em campo.');
  }

  apply(op: Operation): void {
    this.validate(op.change);
    const c = op.change, abs = this.playedBefore(op.period) + op.at;
    for (const s of c.swaps) {
      const i = this.slots.indexOf(s.out);
      this.slots[i] = s.in;
      if (this.isGk(s.out) || this.flying === s.out) this.flying = s.in; // quem rende o guarda-redes assume a função
      this.bench[this.bench.indexOf(s.in)] = s.out;                      // os outros cartões do banco não se mexem
      this.close(s.out, op.at, op.period, op.id, abs);
      this.start(s.in, op.at, op.period, op.id);
    }
    for (const id of c.removed) {
      this.slots[this.slots.indexOf(id)] = null;
      if (c.expelled) this.expelled.add(id); else this.bench.push(id);
      this.close(id, op.at, op.period, op.id, abs);
    }
    for (const id of c.added) {
      this.slots[this.slots.indexOf(null)] = id;
      this.flying ??= id;
      this.bench.splice(this.bench.indexOf(id), 1);
      this.start(id, op.at, op.period, op.id);
    }
    if (c.flyingGoalkeeper !== undefined) this.forcedFlying = c.flyingGoalkeeper;
    else if ([...c.swaps.map((s) => s.in), ...c.added].some((i) => this.isGk(i))) this.forcedFlying = false;
    this.refreshFlying();
    this.switchLineup(op.at, op.period);
    this.operations.push(op);
  }

  /** Fecha o stint. Permanências sem o relógio andar não geram rotação. */
  close(id: Id, at: Ms, period: number, event: Id | undefined, abs: Ms): void {
    const o = this.open.get(id);
    if (!o) return;
    this.open.delete(id);
    if (at <= o.start) {
      const last = this.stintsClosed.filter((s) => s.playerID === id).pop();
      if (event && at === 0 && last && last.period === period - 1 && last.end === this.ended.get(last.period)) this.lastExit.set(id, abs);
      return;
    }
    this.stintsClosed.push({ playerID: id, period, start: o.start, end: at, order: o.order, entry: o.entry, exit: event, open: false });
    this.totals.set(id, (this.totals.get(id) ?? 0) + at - o.start);
    if (event) this.lastExit.set(id, abs);
  }
  /** Abre um stint; se saiu neste mesmo instante, retoma o anterior. */
  start(id: Id, at: Ms, period: number, event?: Id): void {
    const own = this.stintsClosed.filter((s) => s.playerID === id), last = own[own.length - 1];
    if (last && last.period === period && last.end === at) {
      this.stintsClosed.splice(this.stintsClosed.indexOf(last), 1);
      this.totals.set(id, this.totals.get(id)! - dur(last));
      this.open.set(id, { start: last.start, order: last.order, entry: last.entry });
    } else this.open.set(id, { start: at, order: own.length + 1, entry: event });
  }
  switchLineup(at: Ms, period: number): void {
    this.closeLineup(at);
    const ids = this.onCourt.sort(), g = ids.filter((i) => this.isGk(i));
    const next: LineupStint = { period, start: at, end: at, ids, goalkeeper: g.length === 1 ? g[0] : undefined, flying: this.flying, category: this.category, open: true };
    const last = this.lineupsClosed[this.lineupsClosed.length - 1];
    if (last && last.period === period && last.end === at && last.category === next.category && last.flying === next.flying && last.ids.join() === ids.join()) {
      this.lineupsClosed.pop();
      this.openLineup = { ...last, open: true };
    } else this.openLineup = next;
  }
  closeLineup(at: Ms): void {
    const l = this.openLineup;
    this.openLineup = undefined;
    if (l && at > l.start) this.lineupsClosed.push({ ...l, end: at, open: false });
  }
}

/** Quarteto de jogadores de campo; só em 5x5 com guarda-redes. */
export const quartetOf = (l: LineupStint): Id[] | undefined => (l.category === 'standard' && l.goalkeeper ? l.ids.filter((i) => i !== l.goalkeeper) : undefined);

/** Reconstrói o estado a partir dos eventos. Função pura. */
export function replay(match: Match, input: MatchEvent[]): MatchState {
  const s = new MatchState(match), events = [...input].sort((a, b) => a.seq - b.seq), byID = new Map(events.map((e) => [e.id, e]));
  for (const e of events) if (e.k.t === 'void') s.voided.add(e.k.target);
  const changes = new Map<Id, Change>(), times = new Map<Id, Ms>(), edited = new Set<Id>();
  type Step = { at: Ms; seq: number; op?: Operation; layout?: { order: (Id | null)[]; points: Point[] } };
  const raw: { seq: number; id: Id; k: Extract<MatchEvent['k'], { t: 'lineup' }> }[] = [], steps = new Map<number, Step[]>();
  const layouts: { p: number; step: Step }[] = [];

  // 1. Relógio e fases, por ordem de registo.
  for (const e of events) {
    s.lastSeq = Math.max(s.lastSeq, e.seq);
    if (s.voided.has(e.id)) continue;
    if (s.phase === 'inPeriod' && e.period === s.period) s.base = e.elapsed;
    if (s.running) s.runningSince = e.wall;
    const k = e.k, stop = () => { s.running = false; s.runningSince = undefined; };
    switch (k.t) {
      case 'periodStarted': s.phase = 'inPeriod'; s.base = 0; s.running = false; break;
      case 'start': s.running = true; s.runningSince = e.wall; break;
      case 'pause': stop(); break;
      case 'correct':
        for (const m of k.moved) times.set(m.id, m.to);
        if (k.mode === 'visual') s.clock.shifts.push({ period: e.period, at: e.elapsed, delta: k.delta });
        else {
          s.base = Math.max(0, e.elapsed - k.delta);
          for (const h of s.clock.shifts) if (h.period === e.period) h.at = Math.min(h.at, s.base);
        }
        break;
      case 'recover': s.base = k.chosen; s.running = k.resumed; s.runningSince = k.resumed ? e.wall : undefined; break;
      case 'lineup': raw.push({ seq: e.seq, id: e.id, k }); changes.set(e.id, k.change); times.set(e.id, k.at); break;
      case 'edit': changes.set(k.target, k.change); times.set(k.target, k.at); edited.add(k.target); break;
      case 'void': {
        const t = byID.get(k.target);
        // Anular uma correção contada devolve ao relógio o tempo corrigido.
        if (t?.k.t === 'correct' && t.k.mode === 'counted' && t.period === s.period) s.base = Math.min(s.maxElapsed, Math.max(0, s.base + t.k.delta));
        break;
      }
      case 'layout': layouts.push({ p: e.period, step: { at: e.elapsed, seq: e.seq, layout: k } }); break;
      case 'periodEnded':
        s.ended.set(s.period, s.base); stop();
        if (s.period < s.periodCount) { s.period++; s.base = 0; s.phase = 'interval'; } else s.phase = 'regulationEnded';
        break;
      case 'periodAdded': s.clock.lengths.push(k.length); s.period++; s.base = 0; s.phase = 'interval'; break;
      case 'matchEnded': s.phase = 'finished'; stop(); break;
    }
  }

  // 2. Equipa em campo, por ordem temporal.
  const range = 'O instante está fora do tempo jogado nessa parte.';
  const push = (p: number, step: Step) => steps.set(p, [...(steps.get(p) ?? []), step]);
  for (const r of raw) {
    const at = times.get(r.id)!;
    if (r.k.period < 1 || r.k.period > s.period) throw new MatchError(range);
    push(r.k.period, { at, seq: r.seq, op: { id: r.id, seq: r.seq, period: r.k.period, at, change: changes.get(r.id)!, inserted: r.k.inserted, preMatch: r.k.preMatch, edited: edited.has(r.id) } });
  }
  for (const l of layouts) if (l.p <= s.period) push(l.p, l.step);
  for (let p = 1; p <= s.period; p++) {
    const end = s.ended.get(p) ?? s.base;
    if (p > 1) { s.forcedFlying = false; s.refreshFlying(); }
    for (const id of s.onCourt) s.start(id, 0, p);
    s.switchLineup(0, p);
    for (const step of (steps.get(p) ?? []).sort((a, b) => a.at - b.at || a.seq - b.seq)) {
      if (step.op) {
        if (step.at < 0 || step.at > end) throw new MatchError(range);
        s.apply(step.op);
      } else if (step.layout) {
        const o = step.layout.order.filter((x) => x !== null);
        if (o.length === s.onCourt.length && o.every((x) => s.isOnCourt(x!))) s.slots = [...step.layout.order];
        s.points = step.layout.points;
      }
    }
    if (s.ended.has(p)) { for (const id of s.onCourt) s.close(id, end, p, undefined, 0); s.closeLineup(end); }
  }
  return s;
}
