import { useState } from 'preact/hooks';
import { Change, Id, MarkData, PLAYERS_MIN, Player, Side, byNumber, change, clock, countdown, displayName } from '../core/types';
import { FOUL_LIMIT, MatchState } from '../core/state';
import { MatchSession } from '../core/session';
import { useSession } from './app';
import { Live, Photo, Sheet } from './parts';

export type Card = { t: 'goal'; id: Id } | { t: 'red'; team: Side } | { t: 'gk'; id: Id } | { t: 'enter' } | { t: 'early'; c: Change };
export type Run = (f: () => void, ok?: string) => boolean;

/** Milissegundos que faltam de um desconto de tempo a decorrer; só enquanto o relógio está parado. */
export function timeoutLeft(s: MatchSession, team?: Side): number {
  if (s.isRunning || s.state.phase !== 'inPeriod') return 0;
  const m = [...s.state.marks].reverse().find((x) => x.mark === 'timeout' && !x.inserted && x.period === s.state.period && (!team || x.team === team)), e = m && s.events.find((x) => x.id === m.id);
  // Um arranque do relógio depois do desconto termina-o.
  return e && !s.events.some((x) => x.seq > e.seq && x.k.t === 'start') ? Math.max(0, Math.min(60_000, 60_000 - (Date.now() - e.wall))) : 0;
}
/** Contagem de uma expulsão, como 1:57. */
export const left = (ms: number) => countdown(ms).replace(/^0/, '');
const waits = (s: MatchSession, team: Side) => s.state.serving(team, s.elapsed).map((p) => left(s.state.waiting(p, s.elapsed)));

/** Marcador: um toque regista. Golos, descontos e expulsões param o relógio. */
export function Board({ s, small, mark, open, only }: { s: MatchSession; small: boolean; mark: (d: MarkData) => void; open: (c: Card) => void; only?: Side }) {
  const st = useSession(s), on = st.phase === 'inPeriod';
  const side = (team: Side) => {
    const f = st.fouls(team), us = team === 'us', name = us ? s.match.teamName : s.match.opponent, extra = st.period > st.regular;
    const status = () => (us && st.phase !== 'finished' && s.state.ready(s.elapsed) > 0 && s.state.penalties.some((p) => p.team === 'us') ? 'ready' : s.state.serving(team, s.elapsed).length ? 'active' : '');
    return <div class={`side ${team}`} data-side={team}>
      <button class="sb goal" data-id={`goal-${team}`} disabled={!on} aria-label={`Golo ${us ? 'nosso' : 'do adversário'}, ${st.score(team)}`} onClick={() => mark({ mark: 'goal', team })}><span class="tn">{small ? (us ? 'Nós' : 'Adv.') : name}</span><b>{st.score(team)}</b><small>{only ? '+1' : '+ golo'}</small></button>
      <button class={`sb foul ${f >= FOUL_LIMIT ? 'limit' : ''}`} data-id={`foul-${team}`} disabled={!on} aria-label={`Falta ${us ? 'nossa' : 'do adversário'}, ${f}`} onClick={() => mark({ mark: 'foul', team })}><small>Faltas</small><b>{f}</b><i class="dots" aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <i key={n} class={n <= f ? 'on' : ''} />)}</i></button>
      <button class={`sb to ${st.timeoutUsed(team) ? 'used' : ''}`} data-id={`timeout-${team}`} disabled={!on || extra || st.timeoutUsed(team)} aria-label={`Desconto de tempo ${us ? 'nosso' : 'do adversário'}`} onClick={() => mark({ mark: 'timeout', team })}><small>Desconto</small><b><Live f={() => { const t = timeoutLeft(s, team); return t > 0 ? clock(t).slice(1) : st.timeoutUsed(team) ? '0' : extra ? '-' : '1'; }} /></b></button>
      <button class="sb red" data-id={`red-${team}`} disabled={st.phase === 'finished' || st.phase === 'regulationEnded'} aria-label={`Expulsão ${us ? 'nossa' : 'do adversário'}`} onClick={() => (status() === 'ready' ? open({ t: 'enter' }) : open({ t: 'red', team }))}><small>Expulsão</small>
        <b><Live f={() => (status() === 'ready' ? 'Repor' : waits(s, team).join(' '))} on={(e) => { const b = e.closest<HTMLElement>('button')!, v = status(), n = String(waits(s, team).length); if (b.dataset.state !== v) b.dataset.state = v; if (b.dataset.n !== n) b.dataset.n = n; }} /></b></button>
    </div>;
  };
  if (only) return side(only);
  return <div class="board">{side('us')}{side('them')}</div>;
}

const Pick = ({ list, onPick, note }: { list: Player[]; onPick: (p: Player) => void; note?: (p: Player) => string }) => <div class="faces-grid">{list.map((p) => <button key={p.id} class="face" data-pick={p.number} onClick={() => onPick(p)}><Photo p={p} size={84} /><b>{displayName(p)}</b>{note && <small>{note(p)}</small>}</button>)}</div>;
const people = (st: MatchState, ids: Id[]) => ids.map((i) => st.player(i)!).sort(byNumber);

export function Cards({ s, card, set, run, expel, apply }: { s: MatchSession; card: Card; set: (c?: Card) => void; run: Run; expel: (id: Id, goal?: { in: Id; out: Id } | { keeper: Id }) => void; apply: (c: Change) => void }) {
  const st = useSession(s), close = () => set(undefined), out = (p: Player) => { const x = st.sinceExit(p.id, s.elapsed); return x === undefined ? 'Não jogou' : `Fora há ${clock(x)}`; };
  if (card.t === 'goal') {
    const m = st.marks.find((x) => x.id === card.id);
    if (!m) return null;
    const save = (d: Partial<MarkData>) => { close(); run(() => s.editMark(m.id, { mark: 'goal', team: 'us', ...d }, m.at), d.playerID ? `Golo de ${st.name(d.playerID)}, ${st.score('us')}-${st.score('them')}` : undefined); };
    return <Sheet title={`Golo! ${st.score('us')}-${st.score('them')}`} onClose={close}><h3>Quem marcou?</h3><Pick list={people(st, m.lineup?.ids ?? st.onCourt)} onPick={(p) => save({ playerID: p.id })} />
      <div class="stack"><button class="btn" onClick={() => save({ ownGoal: true })}>Autogolo do adversário</button><button class="btn" onClick={close}>Indicar depois</button><button class="btn danger" onClick={() => { close(); run(() => s.void(m.id), 'Golo anulado'); }}>Anular golo</button></div></Sheet>;
  }
  if (card.t === 'enter') return <Sheet title="Quem entra?" onClose={close}>{st.ready(s.elapsed) > 1 && <p class="soft">Podem entrar {st.ready(s.elapsed)} jogadores.</p>}<Pick list={people(st, st.bench)} note={out} onPick={(p) => { close(); apply(change({ added: [p.id] })); }} /></Sheet>;
  if (card.t === 'early') {
    const next = st.serving('us', s.elapsed)[0];
    return <Sheet title="Ainda em inferioridade" onClose={close}><p>{next ? <>Faltam <b><Live f={() => left(s.state.waiting(next, s.elapsed))} /></b> para poder entrar {st.name(card.c.added[0])}.</> : 'Já pode entrar.'}</p>
      <div class="stack"><button class="btn main" onClick={() => { close(); if (run(() => s.mark({ mark: 'goal', team: 'them' }))) apply(card.c); }}>Sofremos golo: marcar e entrar</button><button class="btn" onClick={() => { close(); run(() => s.apply(card.c)); }}>Entrar já, sem golo</button></div></Sheet>;
  }
  if (card.t === 'gk') {
    const keepers = people(st, st.bench).filter((p) => p.isGoalkeeper), field = people(st, st.onCourt.filter((i) => i !== card.id));
    return <GkSheet name={st.name(card.id)} keepers={keepers} field={field} close={close} done={(g) => { close(); expel(card.id, g); }} />;
  }
  const us = card.team === 'us', list = st.serving(card.team, s.elapsed), n = 5 - list.length;
  return <Sheet title={us ? 'Expulsão nossa' : 'Expulsão do adversário'} wide={us} onClose={close}>
    {list.length > 0 && <div class="waits">{list.map((p) => <p key={p.id}><b><Live f={() => left(s.state.waiting(p, s.elapsed))} /></b> {p.playerID ? st.name(p.playerID) : 'Jogador do adversário'}</p>)}</div>}
    {us ? <><h3>Quem foi expulso?</h3><Pick list={people(st, st.onCourt)} onPick={(p) => { close(); expel(p.id); }} /><h3>No banco</h3><p class="soft">Um suplente expulso já não joga, mas a equipa não fica reduzida.</p><Pick list={people(st, st.bench)} onPick={(p) => { close(); expel(p.id); }} /></>
      : <><p>O adversário fica com {n - 1} durante 2 minutos de jogo. Volta a ter mais um se sofrer um golo em inferioridade.</p>{n - 1 < PLAYERS_MIN && <p class="warn">Com menos de {PLAYERS_MIN} jogadores, o jogo não pode continuar.</p>}<button class="btn danger huge" data-id="confirm-red" onClick={() => { close(); run(() => s.mark({ mark: 'expulsion', team: 'them' }), `Adversário com ${n - 1}`); }}>{list.length ? 'Mais um expulso' : 'Registar expulsão'}</button></>}
  </Sheet>;
}

function GkSheet({ name, keepers, field, close, done }: { name: string; keepers: Player[]; field: Player[]; close: () => void; done: (g: { in: Id; out: Id } | { keeper: Id }) => void }) {
  const k = keepers[0], [who, setWho] = useState<Id | undefined>(k?.id);
  return <Sheet title={`${name} expulso`} onClose={close}>{keepers.length > 0 && <><h3>{keepers.length > 1 ? 'Guarda-redes que entra' : `Entra ${displayName(k)} para a baliza. Quem sai?`}</h3>
    {keepers.length > 1 && <><div class="row">{keepers.map((p) => <button key={p.id} class={`btn ${who === p.id ? 'main' : ''}`} onClick={() => setWho(p.id)}>{displayName(p)}</button>)}</div><h3>Quem sai?</h3></>}
    <Pick list={field} onPick={(p) => done({ in: who!, out: p.id })} /></>}
    <h3>{keepers.length ? 'Ou fica na baliza um jogador de campo' : 'Quem vai para a baliza?'}</h3><div class="row">{field.map((p) => <button key={p.id} class="btn" data-keeper={p.number} onClick={() => done({ keeper: p.id })}>{displayName(p)}</button>)}</div></Sheet>;
}
