import { useState } from 'preact/hooks';
import { Id, MarkData, Player, change, countdown, displayName } from '../core/types';
import type { Mark, Operation } from '../core/state';
import { MatchSession } from '../core/session';
import { describe, history, markTitle } from '../core/stats';
import { useSession } from './app';
import { Photo, Seg, Sheet, TimePick } from './parts';

export function HistorySheet({ s, close }: { s: MatchSession; close: () => void }) {
  const st = useSession(s), [only, setOnly] = useState<'ops' | 'all'>('ops'), [edit, setEdit] = useState<Operation | Mark | 'new'>();
  const lines = history(st, s.events).filter((l) => only === 'all' || l.isOp).reverse();
  if (edit && edit !== 'new' && 'mark' in edit) return <MarkEditor s={s} m={edit} back={() => setEdit(undefined)} />;
  if (edit) return <Editor s={s} op={edit === 'new' ? undefined : (edit as Operation)} back={() => setEdit(undefined)} />;
  return <Sheet title="Registos do jogo" wide onClose={close} action={<button class="btn" disabled={st.totalPlayed(s.elapsed) === 0} onClick={() => setEdit('new')}>Inserir esquecida</button>}>
    <Seg label="Mostrar" value={only} onChange={setOnly} options={[['ops', 'Jogo'], ['all', 'Tudo']]} />
    {!lines.length && <p class="soft">Substituições, golos, faltas, descontos e expulsões aparecem aqui.</p>}
    <div class="hist">{lines.map((l) => <button key={l.id} class={l.voided ? 'void' : ''} disabled={!l.isOp || l.voided} onClick={() => setEdit(st.timeline.find((o) => o.id === l.id))}><span>{l.period}.ª</span><b>{l.clock}</b><span><strong>{l.title}{l.voided || l.edited ? ` (${l.voided ? 'anulad' : 'corrigid'}${/^(Golo|Desconto)/.test(l.title) ? 'o' : 'a'})` : ''}</strong>{l.detail && <small>{l.detail}</small>}</span></button>)}</div></Sheet>;
}

const NEW = { sub: 'Substituição', 'goal-us': 'Golo nosso', 'goal-them': 'Golo do adversário', 'foul-us': 'Falta nossa', 'foul-them': 'Falta do adversário', 'timeout-us': 'Desconto nosso', 'timeout-them': 'Desconto do adversário', red: 'Expulsão nossa', 'expulsion-them': 'Expulsão do adversário' };
type New = keyof typeof NEW;

/** Corrige a equipa, o marcador ou o instante de um golo, falta, desconto ou expulsão do adversário. */
function MarkEditor({ s, m, back }: { s: MatchSession; m: Mark; back: () => void }) {
  const st = s.state, first = st.clock.remaining(m.period, m.at), [t, setT] = useState(first), [d, setD] = useState<MarkData>({ mark: m.mark, team: m.team, playerID: m.playerID, ownGoal: m.ownGoal }), [err, setErr] = useState('');
  const attempt = (f: () => void) => { try { f(); back(); } catch (e) { setErr(`Esta alteração não é possível: ${(e as Error).message}`); } };
  const at = countdown(t) === countdown(first) ? m.at : st.clock.elapsed(m.period, t, st.played(m.period, s.elapsed)), court = m.lineup?.ids ?? [], list = s.match.players.filter((p) => court.includes(p.id) || p.id === d.playerID);
  return <Sheet title={markTitle(m)} wide onClose={back} action={<button class="btn main" onClick={() => attempt(() => s.editMark(m.id, d, at))}>Guardar</button>}>
    <div class="row"><span>Tempo no relógio</span><TimePick value={t} max={st.clock.length(m.period)} onChange={setT} /></div>
    {m.mark !== 'expulsion' && <Seg label="Equipa" value={d.team} onChange={(team) => setD({ mark: d.mark, team })} options={[['us', s.match.teamName], ['them', s.match.opponent]]} />}
    {d.mark === 'goal' && d.team === 'us' && <><h3>Quem marcou</h3><div class="pickrow">{list.map((p) => <button key={p.id} class={d.playerID === p.id ? 'on' : ''} aria-pressed={d.playerID === p.id} onClick={() => setD({ mark: 'goal', team: 'us', playerID: d.playerID === p.id ? undefined : p.id })}><Photo p={p} size={72} /><small>{displayName(p)}</small></button>)}</div><button class={`btn ${d.ownGoal ? 'main' : ''}`} onClick={() => setD({ mark: 'goal', team: 'us', ownGoal: !d.ownGoal })}>Autogolo do adversário</button></>}
    {err && <p class="warn">{err}</p>}<button class="btn danger" onClick={() => attempt(() => s.void(m.id))}>Anular este registo</button></Sheet>;
}

function Editor({ s, op, back }: { s: MatchSession; op?: Operation; back: () => void }) {
  const st = s.state, first = op ? st.clock.remaining(op.period, op.at) : st.phase === 'inPeriod' ? s.remaining : 0, played = st.periods(s.elapsed).filter((p) => p.played > 0);
  const [period, setPeriod] = useState(op?.period ?? played[played.length - 1]?.number ?? 1), [t, setT] = useState(first), [outs, setOuts] = useState<Id[]>(op?.change.swaps.map((x) => x.out) ?? []), [ins, setIns] = useState<Id[]>(op?.change.swaps.map((x) => x.in) ?? []), [err, setErr] = useState(''), [kind, setKind] = useState<New>('sub');
  // Se o relógio não mudou, conserva os milissegundos originais.
  const at = op && countdown(t) === countdown(first) ? op.at : st.clock.elapsed(period, t, st.played(period, s.elapsed));
  const court = s.courtAt(period, at, op?.id), swap = op ? op.change.swaps.length > 0 && !op.change.expelled : kind === 'sub', red = !op && kind === 'red', ok = red ? outs.length === 1 : !swap || (outs.length > 0 && outs.length === ins.length);
  const attempt = (f: () => void) => { try { f(); back(); } catch (e) { setErr(`Esta alteração não é possível: ${(e as Error).message} Corrige primeiro a operação seguinte ou escolhe outro instante.`); } };
  const save = () => attempt(() => {
    if (red) return s.insert(change({ removed: outs, expelled: true }), period, at);
    if (!op && kind !== 'sub') { const [mark, team] = kind.split('-') as [MarkData['mark'], MarkData['team']]; return s.insertMark({ mark, team }, period, at); }
    const c = swap ? { ...(op?.change ?? change({})), swaps: outs.map((o, i) => ({ out: o, in: ins[i] })) } : op!.change; op ? s.edit(op.id, c, at) : s.insert(c, period, at); });
  const row = (list: Player[], sel: Id[], set: (v: Id[]) => void) => <div class="pickrow">{list.map((p) => { const i = sel.indexOf(p.id); return <button key={p.id} class={i >= 0 ? 'on' : ''} aria-pressed={i >= 0} onClick={() => set(i >= 0 ? sel.filter((x) => x !== p.id) : [...sel, p.id])}><Photo p={p} size={72} />{i >= 0 && <i class="ord">{i + 1}</i>}<small>{displayName(p)}</small></button>; })}</div>;
  return <Sheet title={op ? 'Corrigir operação' : 'Inserir esquecida'} wide onClose={back} action={<button class="btn main" disabled={!ok} onClick={save}>Guardar</button>}>
    {!op && <label class="f">O que faltou registar<select class="field" value={kind} onChange={(e) => { setKind(e.currentTarget.value as New); setOuts([]); setIns([]); setErr(''); }}>{Object.entries(NEW).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
    <div class="row">{!op && <select class="field" aria-label="Parte" value={period} onChange={(e) => setPeriod(Number(e.currentTarget.value))}>{played.map((p) => <option key={p.number} value={p.number}>{p.number}.ª parte</option>)}</select>}<span>Tempo no relógio</span><TimePick value={t} max={st.clock.length(period)} onChange={setT} /></div>
    {swap ? <><h3>Quem sai</h3>{row(s.match.players.filter((p) => court.includes(p.id)), outs, setOuts)}<h3>Quem entra</h3>{row(s.match.players.filter((p) => !court.includes(p.id)), ins, setIns)}</> : red ? <><h3>Quem foi expulso</h3>{row(s.match.players.filter((p) => court.includes(p.id)), outs, (v) => setOuts(v.slice(-1)))}</> : op && <p>{describe(op.change, s.match)}</p>}
    {kind === 'goal-us' && !op && <p class="soft">Depois de guardar, toca no golo para indicar quem marcou.</p>}
    {err && <p class="warn">{err}</p>}{op && <button class="btn danger" onClick={() => attempt(() => s.void(op.id))}>Anular esta operação</button>}</Sheet>;
}
