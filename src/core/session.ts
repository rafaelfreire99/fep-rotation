import { Change, Checkpoint, FORMATIONS, FormationKey, Id, Kind, MarkData, Match, MatchError, MatchEvent, Mode, Ms, Point, Position, Quartet, Swap, change, displayName, uid } from './types';
import { MatchState, Operation, replay } from './state';

export interface TimeSource { now(): Ms }

/**
 * Relógio monotónico. `performance.now()` pára enquanto o iPad dorme; nesse caso, ao voltar ao
 * primeiro plano, soma-se o tempo que passou no relógio do sistema.
 */
export class DeviceClock implements TimeSource {
  private extra = 0;
  private hidden?: { perf: number; wall: number };
  now(): Ms { return Math.floor(performance.now() + this.extra); }
  onHide(): void { this.hidden = { perf: performance.now(), wall: Date.now() }; }
  onShow(): void {
    const h = this.hidden;
    this.hidden = undefined;
    if (h) this.extra += Math.max(0, Date.now() - h.wall - (performance.now() - h.perf));
  }
}

export interface MatchStore { append(events: MatchEvent[], matchID: Id): Promise<void>; checkpoint(c: Checkpoint, matchID: Id): void }
export interface Recovery { confirmed: Ms; estimated: Ms; gap: number }

/** Única via para alterar o jogo. Cada operação é validada por reconstrução completa antes de ser aceite. */
export class MatchSession {
  state: MatchState;
  recovery?: Recovery;
  warning?: string;
  private anchor: Ms;
  private unsaved: MatchEvent[] = [];
  private saving = false;
  private listeners = new Set<() => void>();

  constructor(public match: Match, public events: MatchEvent[], checkpoint: Checkpoint | undefined, private store: MatchStore | undefined,
    private time: TimeSource, private wall: () => number = Date.now) {
    this.state = replay(match, events);
    this.anchor = time.now();
    const s = this.state;
    if (s.running) {
      let confirmed = s.base, seen = s.runningSince ?? wall();
      if (checkpoint && checkpoint.seq === s.lastSeq && checkpoint.period === s.period && checkpoint.elapsed >= confirmed) { confirmed = checkpoint.elapsed; seen = checkpoint.wall; }
      confirmed = Math.min(confirmed, s.maxElapsed);
      const gap = Math.max(0, wall() - seen);
      this.recovery = { confirmed, estimated: Math.min(s.maxElapsed, confirmed + Math.floor(Math.min(gap, 86_400_000))), gap: gap / 1000 };
    }
  }

  subscribe(f: () => void): () => void { this.listeners.add(f); return () => this.listeners.delete(f); }
  private notify() { this.listeners.forEach((f) => f()); }

  get elapsed(): Ms { return this.elapsedAt(this.time.now()); }
  private elapsedAt(now: Ms): Ms {
    if (this.recovery) return this.recovery.confirmed;
    const s = this.state;
    return s.running ? Math.max(s.base, Math.min(s.maxElapsed, s.base + Math.max(0, now - this.anchor))) : s.base;
  }
  get remaining(): Ms { return this.state.clock.remaining(this.state.period, this.elapsed); }
  get isRunning(): boolean { return this.state.running && !this.recovery; }

  private commit(kinds: Kind[], forced?: Ms): void {
    if (this.recovery && kinds[0]?.t !== 'recover') throw new MatchError('Acerta primeiro o relógio com o marcador oficial.');
    const now = this.time.now(), e = forced ?? this.elapsedAt(now), s = this.state;
    const added = kinds.map((k, i): MatchEvent => ({ id: uid(), seq: s.lastSeq + 1 + i, wall: this.wall(), period: s.period, elapsed: e, remaining: s.clock.remaining(s.period, e), k }));
    const next = replay(this.match, [...this.events, ...added]);
    this.events = [...this.events, ...added];
    this.state = next;
    this.anchor = now;
    this.unsaved.push(...added);
    void this.flush();
    if (kinds[0].t !== 'recover') this.saveCheckpoint();
    this.notify();
  }

  private async flush(): Promise<void> {
    if (!this.store) { this.unsaved = []; return; }
    if (this.saving || !this.unsaved.length) return;
    this.saving = true;
    const batch = [...this.unsaved];
    try {
      await this.store.append(batch, this.match.id);
      this.unsaved = this.unsaved.slice(batch.length);
      if (this.warning) { this.warning = undefined; this.notify(); }
      this.saving = false;
      if (this.unsaved.length) await this.flush();
    } catch {
      this.saving = false;
      if (!this.warning) { this.warning = 'Não foi possível gravar. O jogo continua em memória: liberta espaço e não feches a app.'; this.notify(); }
    }
  }

  saveCheckpoint(): void {
    if (this.recovery) return;
    this.store?.checkpoint({ seq: this.state.lastSeq, period: this.state.period, elapsed: this.elapsed, wall: this.wall() }, this.match.id);
  }
  /** Pára o relógio em 00:00 e repete gravações falhadas. */
  tick(): void {
    if (this.isRunning && this.elapsed >= this.state.maxElapsed) this.commit([{ t: 'pause' }], this.state.maxElapsed);
    if (this.warning) void this.flush();
  }

  // Cronómetro
  start(): void {
    const s = this.state;
    if (s.running) return;
    if (s.phase === 'ready' || s.phase === 'interval') return this.commit([{ t: 'periodStarted' }, { t: 'start' }], 0);
    if (s.phase !== 'inPeriod') throw new MatchError('O tempo de jogo terminou.');
    if (this.elapsed >= s.maxElapsed) throw new MatchError('O relógio está em 00:00. Termina a parte ou corrige o tempo.');
    this.commit([{ t: 'start' }]);
  }
  pause(): void { if (this.state.running) this.commit([{ t: 'pause' }]); }
  toggle(): void { this.state.running ? this.pause() : this.start(); }
  endPeriod(): void {
    if (this.state.phase !== 'inPeriod') throw new MatchError('Não há nenhuma parte a decorrer.');
    this.commit(this.state.running ? [{ t: 'pause' }, { t: 'periodEnded' }] : [{ t: 'periodEnded' }]);
  }
  addExtraPeriod(length: Ms): void {
    if (this.state.phase !== 'regulationEnded' || length <= 0) throw new MatchError('Só é possível acrescentar uma parte depois da última.');
    this.commit([{ t: 'periodAdded', length }]);
  }
  endMatch(): void {
    const s = this.state;
    if (s.phase === 'finished') return;
    if (s.phase === 'ready') throw new MatchError('O jogo ainda não começou.');
    if (s.phase === 'inPeriod') this.commit([...(s.running ? [{ t: 'pause' } as Kind] : []), { t: 'periodEnded' }, { t: 'matchEnded' }]);
    else this.commit([{ t: 'matchEnded' }]);
  }

  /** Corrige o relógio. Lança erro com `affected` se recuar para antes de operações registadas. */
  correct(mode: Mode, delta: Ms, moveOperations = false): void {
    const s = this.state;
    if (s.phase !== 'inPeriod') throw new MatchError('O relógio só pode ser corrigido durante uma parte.');
    const e = this.elapsed, before = s.clock.remaining(s.period, e);
    let applied = Math.min(Math.max(0, before + delta), s.periodLength) - before;
    if (mode === 'counted') applied = Math.min(applied, e);
    if (applied === 0) return;
    let moved: { id: Id; from: Ms; to: Ms }[] = [];
    if (mode === 'counted') {
      const affected = s.timeline.filter((o) => o.period === s.period && o.at > e - applied);
      if (affected.length && !moveOperations) throw new MatchError('A correção recua para antes de operações já registadas.', affected.map((o) => o.id));
      moved = affected.map((o) => ({ id: o.id, from: o.at, to: e - applied }));
    }
    this.commit([{ t: 'correct', mode, delta: applied, before, after: before + applied, moved }], e);
  }
  setClock(mode: Mode, remaining: Ms, moveOperations = false): void { this.correct(mode, remaining - this.remaining, moveOperations); }

  resolveRecovery(remaining: Ms, resume: boolean): void {
    const r = this.recovery, s = this.state;
    if (!r) return;
    const last = Math.max(0, ...s.timeline.filter((o) => o.period === s.period).map((o) => o.at));
    const chosen = Math.min(s.maxElapsed, Math.max(0, s.periodLength + s.clockOffset - remaining));
    if (chosen < last) throw new MatchError('O tempo indicado é anterior ao último registo do jogo.');
    this.commit([{ t: 'recover', confirmed: r.confirmed, estimated: r.estimated, chosen, gap: r.gap, resumed: resume && chosen < s.maxElapsed }], r.confirmed);
    this.recovery = undefined;
    this.saveCheckpoint();
    this.notify();
  }

  // Substituições
  apply(c: Change): void {
    const s = this.state;
    if (s.phase === 'finished' || s.phase === 'regulationEnded') throw new MatchError('O jogo terminou. Usa o histórico para corrigir substituições.');
    const at = s.phase === 'inPeriod' ? this.elapsed : 0;
    this.commit([{ t: 'lineup', period: s.period, at, change: c, inserted: false, preMatch: s.phase === 'ready' }], at);
  }
  /** Com o relógio a contar, golos, descontos e expulsões também o param: a bola está fora de jogo. */
  private stopping(kinds: Kind[], at: Ms): void { this.commit(this.state.running ? [{ t: 'pause' }, ...kinds] : kinds, at); }
  /** Regista um golo, uma falta, um desconto de tempo ou uma expulsão do adversário. */
  mark(data: MarkData): MatchEvent {
    const s = this.state, between = data.mark === 'expulsion' && (s.phase === 'interval' || s.phase === 'ready');
    if (s.phase !== 'inPeriod' && !between) throw new MatchError(s.phase === 'ready' ? 'O jogo ainda não começou.' : 'A parte terminou. Usa o histórico para inserir o que faltou.');
    if (data.mark === 'timeout') this.allowTimeout(data, s.period);
    const at = s.phase === 'inPeriod' ? this.elapsed : 0, k: Kind = { t: 'mark', period: s.period, at, data, inserted: false, paused: !s.running };
    if (data.mark === 'foul') this.commit([k], at); else this.stopping([k], at);
    return this.events[this.events.length - 1];
  }
  private allowTimeout(d: MarkData, period: number, except?: Id): void {
    if (period > this.state.regular) throw new MatchError('No prolongamento não há descontos de tempo.');
    if (this.state.marks.some((m) => m.id !== except && m.mark === 'timeout' && m.team === d.team && m.period === period)) throw new MatchError(`${d.team === 'us' ? 'A equipa' : 'O adversário'} já usou o desconto desta parte.`);
  }
  insertMark(data: MarkData, period: number, at: Ms): void {
    this.within(period, at);
    if (data.mark === 'timeout') this.allowTimeout(data, period);
    this.commit([{ t: 'mark', period, at, data, inserted: true, paused: true }]);
  }
  editMark(id: Id, data: MarkData, at: Ms): void {
    const m = this.state.marks.find((x) => x.id === id);
    if (!m) throw new MatchError('Registo não encontrado.');
    if (m.at !== at) this.within(m.period, at);
    this.commit([{ t: 'markEdit', target: id, data, at }]);
  }
  /**
   * Expulsa um jogador, em campo ou no banco. Se for quem está na baliza, `goal` diz quem a ocupa: um guarda-redes
   * do banco (`in`, por troca com `out`) ou um jogador que já está em campo (`keeper`).
   */
  expel(id: Id, goal?: { in: Id; out: Id } | { keeper: Id }): void {
    const s = this.state;
    if (s.phase === 'finished' || s.phase === 'regulationEnded') throw new MatchError('O jogo terminou. Usa o histórico para inserir o que faltou.');
    const at = s.phase === 'inPeriod' ? this.elapsed : 0, k = s.slots.indexOf(id), kinds: Kind[] = [];
    const c = k < 0 ? change({ banned: [id], expelled: true }) : change({ removed: [id], expelled: true, swaps: goal && 'in' in goal ? [{ out: goal.out, in: goal.in }] : [], ...(goal && 'keeper' in goal ? { keeper: goal.keeper } : {}) });
    kinds.push({ t: 'lineup', period: s.period, at, change: c, inserted: false, preMatch: s.phase === 'ready' });
    if (k >= 0 && goal) {
      // Quem fica na baliza ocupa o lugar do expulso; o lugar vazio passa a ser o do jogador que saiu dali.
      const order = [...s.slots], j = order.indexOf('in' in goal ? goal.out : goal.keeper);
      order[k] = 'in' in goal ? goal.in : goal.keeper; order[j] = null;
      kinds.push({ t: 'layout', order, points: s.points });
    }
    this.stopping(kinds, at);
  }
  /** Aplica a alteração; um guarda-redes que entre ocupa logo a baliza, e quem lá estava passa para o lugar dele. */
  play(c: Change): void {
    this.apply(c);
    const s = this.state, gk = [...c.swaps.map((x) => x.in), ...c.added].find((i) => s.isGk(i)), k = s.slots[0];
    if (!gk || k === gk || (k && s.isGk(k))) return;
    const order = [...s.slots]; order[order.indexOf(gk)] = k; order[0] = gk;
    this.commit([{ t: 'layout', order, points: s.points }], s.phase === 'inPeriod' ? undefined : 0);
  }
  substitute(swaps: Swap[]): void { this.apply(change({ swaps })); }
  applyQuartet(q: Quartet): void { this.substitute(quartetSwaps(q, this.state)); }

  // Disposição no campo
  swapPositions(a: Id, b: Id): void {
    const o = [...this.state.slots], i = o.indexOf(a), j = o.indexOf(b);
    if (a === b || i < 0 || j < 0) return;
    [o[i], o[j]] = [o[j], o[i]];
    this.commit([{ t: 'layout', order: o, points: this.state.points }]);
  }
  move(id: Id, p: Point): void {
    const i = this.state.slots.indexOf(id);
    if (i >= 0) this.commit([{ t: 'layout', order: this.state.slots, points: this.state.points.map((q, j) => (j === i ? p : q)) }]);
  }
  setFormation(f: FormationKey): void { this.commit([{ t: 'layout', order: this.state.slots, points: FORMATIONS[f].points }]); }

  // Anulação e correção do histórico
  get undoTarget(): MatchEvent | undefined {
    let named: Id | undefined; // indicar o marcador faz parte do mesmo gesto: anular retira o golo
    for (const e of [...this.events].reverse()) {
      if (this.state.voided.has(e.id) || (e.k.t === 'markEdit' && this.state.voided.has(e.k.target))) continue;
      if (named) { if (e.id === named) return e; if (e.k.t === 'markEdit' && e.k.target === named || e.k.t === 'pause' || e.k.t === 'start' || e.k.t === 'layout') continue; break; }
      if (e.k.t === 'markEdit') { named = e.k.target; continue; }
      if (['lineup', 'edit', 'mark', 'markEdit', 'periodEnded', 'periodAdded', 'matchEnded', 'correct'].includes(e.k.t)) return e;
      if (e.k.t === 'recover' || (e.k.t === 'periodStarted' && e.period > 1)) return undefined;
    }
    return named ? [...this.events].reverse().find((e) => e.k.t === 'markEdit' && !this.state.voided.has(e.id)) : undefined;
  }
  undo(): MatchEvent {
    const t = this.undoTarget;
    if (!t) throw new MatchError('Não há operações para anular.');
    this.commit([{ t: 'void', target: t.id }]);
    return t;
  }
  private operation(id: Id): Operation {
    const o = this.state.operations.find((x) => x.id === id);
    if (!o) throw new MatchError('Operação não encontrada.');
    return o;
  }
  void(id: Id): void { if (!this.state.marks.some((m) => m.id === id)) this.operation(id); this.commit([{ t: 'void', target: id }]); }
  edit(id: Id, c: Change, at: Ms): void {
    const o = this.operation(id);
    if (o.at === at && JSON.stringify(o.change) === JSON.stringify(c)) return;
    this.within(o.period, at);
    this.commit([{ t: 'edit', target: id, change: c, at }]);
  }
  insert(c: Change, period: number, at: Ms): void {
    this.within(period, at);
    this.commit([{ t: 'lineup', period, at, change: c, inserted: true, preMatch: false }]);
  }
  private within(p: number, at: Ms): void {
    const s = this.state, limit = s.ended.get(p) ?? (p === s.period ? (s.phase === 'inPeriod' ? this.elapsed : 0) : -1);
    if (at < 0 || at > limit) throw new MatchError('O instante está fora do tempo jogado nessa parte.');
  }
  /** Quem estava em campo num instante, sem contar com a operação indicada. */
  courtAt(period: number, at: Ms, excluding?: Id): Id[] {
    const on = new Set(this.match.starters);
    for (const o of this.state.operations) {
      if (o.id === excluding || o.period > period || (o.period === period && o.at > at)) continue;
      for (const s of o.change.swaps) { on.delete(s.out); on.add(s.in); }
      o.change.removed.forEach((i) => on.delete(i));
      o.change.added.forEach((i) => on.add(i));
    }
    return this.match.players.map((p) => p.id).filter((i) => on.has(i));
  }
}

/** Trocas necessárias para pôr em campo um quarteto guardado; o GR avançado mantém-se. */
export function quartetSwaps(q: Quartet, s: MatchState): Swap[] {
  if (s.category !== 'standard' && s.category !== 'flyingGoalkeeper') throw new MatchError('Os quartetos só se aplicam com cinco jogadores em campo.');
  if (new Set(q.playerIDs).size !== 4) throw new MatchError('O quarteto tem de ter quatro jogadores.');
  for (const id of q.playerIDs) {
    const p = s.player(id);
    if (!p) throw new MatchError('O quarteto inclui um jogador não convocado.');
    if (p.isGoalkeeper) throw new MatchError(`${displayName(p)} é guarda-redes.`);
    if (id === s.flying) throw new MatchError(`${displayName(p)} está como guarda-redes avançado.`);
    if (s.expelled.has(id)) throw new MatchError(`${displayName(p)} foi expulso e não pode voltar a entrar.`);
  }
  const pos = (id: Id): Position => s.player(id)!.position;
  const outs = s.onCourt.filter((i) => !q.playerIDs.includes(i) && i !== s.slots[0]);
  let ins = q.playerIDs.filter((i) => !s.isOnCourt(i));
  if (!ins.length) throw new MatchError('O quarteto já está em campo.');
  const out: Swap[] = [];
  for (const i of ins) { const k = outs.findIndex((o) => pos(o) === pos(i)); if (k >= 0) out.push({ out: outs.splice(k, 1)[0], in: i }); }
  ins = ins.filter((i) => !out.some((x) => x.in === i));
  ins.forEach((i, n) => out.push({ out: outs[n], in: i }));
  return out;
}
