import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { Quartet, dur, uid, Id, MarkData, PLAYERS_MIN, MatchError, Ms, Player, Change, change, clock, countdown, displayName } from '../core/types';
import { MatchSession } from '../core/session';
import { FOUL_LIMIT } from '../core/state';
import { GameLayout, SYSTEM, fromScreen, gameLayout, toScreen } from '../core/layout';
import { Action, Boxes, Selection, Target, dragAction, dropTarget, emptySelection, vacancies, keepValid, tapPlayer } from '../core/interact';
import { describe, history, periodName } from '../core/stats';
import * as db from '../db';
import { A, ask, attempt, closeMatch, deviceClock, settings, tone, useSession } from './app';
import { Board, Card, Cards, left, timeoutLeft } from './board';
import { AlertSettings, Help, Icon, Live, Photo, Portrait, Seg, Sheet, TimePick } from './parts';
import { HistorySheet } from './history';
import { Report } from './report';

export function CourtSVG({ vertical = false }: { vertical?: boolean }) {
  const half = <g><path class="area" d="M0 2.5A6 6 0 0 1 6 8.5V11.5A6 6 0 0 1 0 17.5" /><circle cx="6" cy="10" r=".12" class="dot" /><circle cx="10" cy="10" r=".12" class="dot" /><path d="M0 8.5V11.5" stroke-width=".4" /><path d="M15 19.6V20M10 19.6V20" /></g>;
  return <svg class="court" viewBox={vertical ? '0 0 20 40' : '0 0 40 20'} preserveAspectRatio="none" aria-hidden="true"><g transform={vertical ? 'matrix(0 -1 1 0 0 40)' : undefined}>
    <rect width="40" height="20" class="floor" /><g class="lines">{half}<g transform="matrix(-1 0 0 1 40 0)">{half}</g><path d="M20 0V20" /><circle cx="20" cy="10" r="3" /><rect x=".05" y=".05" width="39.9" height="19.9" /></g></g></svg>;
}

interface Drag { id: Id; target: Target; action: Action }
type Panel = 'help' | 'clock' | 'history' | 'report' | 'more' | 'end' | 'exit';

export function Game({ s }: { s: MatchSession }) {
  const st = useSession(s), box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 }), [sel, setSel] = useState<Selection>(emptySelection()), [drag, setDrag] = useState<Drag>(), [panel, setPanel] = useState<Panel>(), [msg, setMsg] = useState<{ text: string; bad: boolean; n: number }>(), [away, setAway] = useState<string>(), [, force] = useReducer((n: number) => n + 1, 0);
  const flipKey = `fep:flip:${s.match.id}`, [turned, setTurned] = useState(() => { try { return localStorage.getItem(flipKey) === '1'; } catch { return false; } }), [cardOpen, setCard] = useState<Card>(), [flash, setFlash] = useState<Id[]>([]), [locks, setLocks] = useState(false);
  // Nas partes pares a equipa troca de campo, por isso o desenho vira sozinho.
  const g: GameLayout = { ...gameLayout(size.w, size.h, st.bench.length), flip: turned !== (st.period % 2 === 0) }, pl = (id: Id) => st.player(id)!;

  useLayoutEffect(() => {
    const e = box.current!, o = new ResizeObserver(() => { const c = getComputedStyle(e); setSize({ w: e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), h: e.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom) }); });
    o.observe(e);
    return () => o.disconnect();
  }, []);
  // Pára em 00:00, grava a leitura do relógio a cada segundo e mantém o ecrã ligado.
  useEffect(() => {
    let n = 0, lock: any, hidden: Ms | undefined, stop = false;
    const wake = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); setLocks(!lock); if (stop) lock?.release(); } catch { setLocks(true); } };
    const timer = setInterval(() => { s.tick(); watch.current(); if (++n % 10 === 0 && s.isRunning) s.saveCheckpoint(); }, 100);
    const vis = () => {
      if (document.hidden) { s.saveCheckpoint(); hidden = s.isRunning ? s.elapsed : undefined; }
      else { void wake(); if (hidden !== undefined && s.elapsed - hidden > 3000) setAway(`A app esteve em segundo plano. O relógio avançou ${clock(s.elapsed - hidden)}: confirma com o marcador.`); hidden = undefined; force(0); }
    };
    void wake(); document.addEventListener('visibilitychange', vis);
    const leave = () => s.saveCheckpoint(); addEventListener('pagehide', leave);
    return () => { stop = true; clearInterval(timer); document.removeEventListener('visibilitychange', vis); removeEventListener('pagehide', leave); lock?.release?.(); };
  }, [s]);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(undefined), msg.bad ? 4000 : 2600); return () => clearTimeout(t); }, [msg]);

  // Avisa quando uma equipa volta a poder ter mais um jogador, por tempo ou por golo sofrido.
  const watch = useRef<() => void>(() => {}), known = useRef<{ ready: number; them: number }>(undefined);
  watch.current = () => {
    const e = s.elapsed, now = { ready: s.state.ready(e), them: s.state.serving('them', e).length }, was = known.current, t = s.state.totalPlayed(e);
    known.current = now;
    if (!was || (was.ready === now.ready && was.them === now.them)) return;
    const goal = (team: 'us' | 'them') => s.state.penalties.some((p) => p.team === team && p.release?.by === 'goal' && p.release.at === t);
    if (now.ready > was.ready && s.state.penalties.some((p) => p.team === 'us') && s.state.phase !== 'finished') {
      say(goal('us') ? 'Golo sofrido: pode entrar um jogador' : 'Expulsão cumprida: pode entrar um jogador');
      if (goal('us')) setCard({ t: 'enter' });
    } else if (now.them < was.them && s.state.marks.some((m) => m.mark === 'expulsion')) say(`Adversário volta a ter ${5 - now.them}`);
    force(0);
  };
  const say = (text: string, bad = false) => setMsg({ text, bad, n: Date.now() });
  const run = (f: () => void, ok?: string) => { try { f(); if (ok) say(ok); return true; } catch (e) { say((e as Error).message, true); return false; } };
  useEffect(() => { if (!flash.length) return; const t = setTimeout(() => setFlash([]), 1300); return () => clearTimeout(t); }, [flash]);
  /** `keep`: mantém a troca múltipla que estiver em preparação. */
  const expel = (id: Id, goal?: { in: Id; out: Id } | { keeper: Id }) => {
    setSel(emptySelection());
    // Se for quem está na baliza, pergunta primeiro quem a ocupa.
    if (!goal && st.isOnCourt(id) && (st.flying === id || (st.isGk(id) && st.onCourt.filter((i) => st.isGk(i)).length === 1))) return setCard({ t: 'gk', id });
    if (run(() => s.expel(id, goal), `${st.name(id)} expulso`) && s.state.onCourt.length < PLAYERS_MIN) say(`Com menos de ${PLAYERS_MIN} jogadores, o jogo não pode continuar.`, true);
  };
  const record = (d: MarkData) => {
    let id = '';
    if (!run(() => { id = s.mark(d).id; })) return;
    const us = d.team === 'us', n = s.state.fouls(d.team), who = us ? 'nossa' : 'do adversário';
    if (d.mark === 'goal') { say(`Golo ${us ? 'nosso' : 'do adversário'}, ${s.state.score('us')}-${s.state.score('them')}`); if (us) setCard({ t: 'goal', id }); }
    else if (d.mark === 'foul') say(n < FOUL_LIMIT ? `${n}.ª falta ${who}` : n === FOUL_LIMIT ? `5.ª falta ${who}: a próxima dá livre sem barreira` : `${n}.ª falta ${who}: livre sem barreira`, n >= FOUL_LIMIT);
    else if (d.mark === 'timeout') say(`Desconto de tempo ${us ? 'nosso' : 'do adversário'}: 1 minuto`);
  };
  const apply = (c: Change, keep = false) => {
    if (c.added.length > s.state.ready(s.elapsed) && s.state.serving('us', s.elapsed).length) { setSel(emptySelection()); return setCard({ t: 'early', c }); } const ok = run(() => s.play(c), describe(c, s.match)); setSel(keep ? keepValid(sel, s.state) : emptySelection()); if (ok) setFlash([...c.swaps.map((x) => x.in), ...c.added]); };
  const tap = (id: Id) => { const r = tapPlayer(sel, id, st); r.run ? apply(r.run) : setSel(r.sel); };
  const undo = () => { const t = s.undoTarget, line = t && history(st, s.events).find((l) => l.id === t.id); run(() => s.undo(), `Anulado: ${line?.title ?? 'última operação'}`); setSel(keepValid(sel, s.state)); setCard(undefined); known.current = undefined; };
  const toggle = () => run(() => s.toggle()), canToggle = st.phase === 'ready' || st.phase === 'inPeriod' || st.phase === 'interval';
  const turn = () => { setTurned(!turned); try { localStorage.setItem(flipKey, turned ? '0' : '1'); } catch { /* sem armazenamento */ } };
  // Teclado: espaço inicia e pára o relógio, Z anula.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (panel || cardOpen || s.recovery || e.repeat || (e.target as Element).closest?.('input, select, [role=button], button')) return;
    if (e.key === ' ' && canToggle) { e.preventDefault(); toggle(); } else if (e.key.toLowerCase() === 'z' && s.undoTarget) { e.preventDefault(); undo(); }
  };
  useEffect(() => { const k = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);

  // ----- Arrastar: começa logo, sem manter premido -----
  const ptr = useRef<undefined | { id: number; player: Id; x: number; y: number; on: boolean } & Boxes>(undefined), ghost = useRef<HTMLDivElement>(null), current = useRef<Drag | undefined>(undefined);
  const showDrag = (d?: Drag) => { current.current = d; setDrag(d); };
  const face = g.vertical || g.mode === 'short' ? 72 : 100, lift = face / 2 + 14;
  const locate = (x: number, y: number): Target => { const p = ptr.current!; return dropTarget(x, y, lift, s.state.isOnCourt(p.player), p, (a, b) => fromScreen(a, b, g)); };
  const same = (a?: Drag, b?: Drag) => a?.id === b?.id && a?.target.t === b?.target.t && (a?.target as any)?.i === (b?.target as any)?.i && (a?.target as any)?.id === (b?.target as any)?.id;
  const card = (id: Id) => ({
    role: 'button' as const, tabIndex: 0,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(id); } },
    onPointerDown: (e: PointerEvent) => {
      if (ptr.current || e.button > 0) return;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      ptr.current = { id: e.pointerId, player: id, x: e.clientX, y: e.clientY, on: false, slots: [], bench: [], field: new DOMRect() };
    },
    onPointerMove: (e: PointerEvent) => {
      const p = ptr.current;
      if (!p || p.id !== e.pointerId) return;
      if (!p.on) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 7) return;
        p.on = true;
        box.current!.querySelectorAll<HTMLElement>('[data-slot]').forEach((x) => p.slots.push([Number(x.dataset.slot), x.getBoundingClientRect()]));
        box.current!.querySelectorAll<HTMLElement>('[data-bench]').forEach((x) => p.bench.push([x.dataset.bench!, x.getBoundingClientRect()]));
        p.field = box.current!.querySelector('.field-area')!.getBoundingClientRect();
      }
      const target = locate(e.clientX, e.clientY), d: Drag = { id: p.player, target, action: dragAction(p.player, target, s.state) };
      if (!same(current.current, d)) showDrag(d); else current.current = d;
      const h = ghost.current;
      if (h) h.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
    },
    onPointerUp: (e: PointerEvent) => {
      const p = ptr.current;
      if (!p || p.id !== e.pointerId) return;
      ptr.current = undefined;
      if (!p.on) return tap(id);
      const t = current.current?.target ?? { t: 'none' as const };
      showDrag(undefined);
      const a = dragAction(p.player, t, s.state);
      if (a.t === 'change') apply(a.c, true); else if (a.t === 'swap') run(() => s.swapPositions(a.a, a.b));
    },
    onPointerCancel: (e: PointerEvent) => { if (ptr.current?.id === e.pointerId) { ptr.current = undefined; showDrag(undefined); } }
  });

  const mark = (id: Id, slot?: number): string => {
    if (flash.includes(id) && !drag) return 'flash';
    const court = slot !== undefined;
    if (drag) {
      if (drag.id === id) return 'lifted' + (drag.target.t === 'bench' && drag.action.t === 'change' ? ' leaving' : '');
      if (court && drag.target.t === 'slot' && drag.target.i === slot) return st.isOnCourt(drag.id) ? 'swap' : 'leaving';
      if (!court && drag.target.t === 'bench' && drag.target.id === id && drag.action.t === 'change') return 'entering';
      return st.isOnCourt(drag.id) === court ? '' : 'valid';
    }
    if (sel.outs.includes(id)) return 'leaving';
    if (sel.ins.includes(id)) return 'entering';
    return !sel.multiple && (court ? sel.ins : sel.outs).length ? 'valid' : '';
  };
  const order = (id: Id) => { const i = Math.max(sel.outs.indexOf(id), sel.ins.indexOf(id)); return sel.multiple && i >= 0 ? <i class="ord">{i + 1}</i> : null; };
  const small = g.vertical || g.mode === 'short';

  const courtCard = (i: number) => {
    const id = st.slots[i], q = toScreen(SYSTEM[i], g), k = g.card, pos = { left: q.x - k.w / 2, top: q.y - k.h / 2, width: k.w, height: k.h };
    const wait = () => vacancies(s.state, s.elapsed)[s.state.slots.slice(0, i).filter((x) => x === null).length] as number | undefined, down = () => s.state.penalties.some((p) => p.team === 'us');
    if (!id) return <button key={`v${i}`} data-slot={i} class={`vacant ${drag?.target.t === 'slot' && drag.target.i === i ? 'entering' : ''}`} style={pos} onClick={() => { if (sel.multiple) return; if (sel.ins[0]) apply(change({ added: [sel.ins[0]] })); else setCard(st.ready(s.elapsed) || !st.serving('us', s.elapsed).length ? { t: 'enter' } : { t: 'red', team: 'us' }); }}><Live cls={() => (wait() === 0 && down() ? 'lb ready' : 'lb')} f={() => (wait() === undefined || !down() ? 'Vazio' : wait()! > 0 ? 'Expulso' : 'Pode entrar')} /><b><Live f={() => (down() && wait() ? left(wait()!) : '')} /></b></button>;
    const p = pl(id), attrs = { 'data-slot': i, 'data-court': p.number, class: `card ${small ? '' : 'full'} ${mark(id, i)}`, style: pos, ...card(id), 'aria-label': `${displayName(p)}, número ${p.number}, em campo${st.flying === id ? ', guarda-redes avançado' : ''}` };
    const rotation = () => s.state.currentRotation(id, s.elapsed) ?? 0, total = <Live f={() => clock(s.state.total(id, s.elapsed))} />;
    const rot = <Live f={() => clock(rotation())} on={(e) => { const c = e.closest<HTMLElement>('.card'), off = st.isGk(id) && !settings.alertGk, v = off ? '' : tone(rotation()); if (!c) return; if ((c.dataset.tone ?? '') !== v) c.dataset.tone = v; const m = c.querySelector<HTMLElement>('.meter i'); if (m) m.style.transform = `scaleX(${off || !settings.red ? 0 : Math.min(1, rotation() / (settings.red * 1000)).toFixed(3)})`; }} />;
    if (small) return <div key={id} {...attrs}><Photo p={p} size={Math.max(24, Math.min(k.w - 6, k.h - 40))} role={st.flying === id ? 'GR' : undefined} />{order(id)}<b class="nm">{displayName(p)}</b><div class="two"><span>{total}</span><span class="rot">{rot}</span></div></div>;
    return <div key={id} {...attrs}><Portrait p={p} w={k.w} h={k.h} /><span class="no">{p.number}</span>{st.flying === id && <span class="gr">GR av.</span>}{order(id)}
      <div class="plate"><b class="nm">{displayName(p)}</b><span class="rot">{rot}</span><small>Total {total}</small><span class="meter"><i /></span></div></div>;
  };
  const benchCard = (id: Id) => {
    const p = pl(id), k = g.bench.card, attrs = { 'data-bench': id, 'data-number': p.number, class: `card ${small ? '' : 'full'} ${mark(id)}`, style: { width: k.w, height: k.h }, ...card(id), 'aria-label': `${displayName(p)}, número ${p.number}, no banco` };
    const total = <Live f={() => clock(s.state.total(id, s.elapsed))} />, ago = <Live f={() => { const x = s.state.sinceExit(id, s.elapsed); return x === undefined ? 'Não jogou' : small ? `${clock(x)} fora` : `Fora ${clock(x)}`; }} />;
    if (small) return <div key={id} {...attrs}><Photo p={p} size={Math.max(24, Math.min(k.w - 6, k.h - 46))} />{order(id)}<b class="nm">{displayName(p)}</b><div class="bt">{total}</div><small class="ago">{ago}</small></div>;
    return <div key={id} {...attrs}><Portrait p={p} w={k.w} h={k.h} /><span class="no">{p.number}</span>{order(id)}<div class="plate"><b class="nm">{displayName(p)}</b><span class="tt">{total}</span><small class="ago">{ago}</small></div></div>;
  };

  const reg = s.match.periodLengths.length, chosen = !sel.multiple && sel.outs[0] ? pl(sel.outs[0]) : undefined, pending = sel.multiple && sel.outs.length > 0 && sel.outs.length === sel.ins.length;
  const phase = { ready: 'Antes do início', inPeriod: periodName(st.period, reg), interval: 'Intervalo', regulationEnded: 'Tempo esgotado', finished: 'Jogo terminado' }[st.phase];
  const main = st.phase === 'regulationEnded' ? <div class="ends"><button class="btn main" onClick={() => run(() => s.endMatch(), 'Jogo terminado')}>Terminar jogo</button><button class="btn" onClick={() => run(() => s.addExtraPeriod(300_000))}>Prolongamento, 5 min</button></div>
    : st.phase === 'finished' ? <button class="btn main go" onClick={() => setPanel('report')}>Ver relatório</button>
      : <button class={`btn go ${s.isRunning ? 'pause' : 'start'}`} data-id="toggle" onClick={toggle}><Icon n={s.isRunning ? 'pause' : 'play'} />{s.isRunning ? 'Pausa' : st.phase === 'interval' ? `${st.period}.ª parte` : s.elapsed ? 'Retomar' : 'Iniciar'}</button>;
  const ic = (n: string, t: string, f: () => void, off = false) => <button class="btn ic" disabled={off} onClick={f} aria-label={t}><Icon n={n} s={small ? 20 : 24} /><span>{t}</span></button>;
  // Por baixo da pausa: um só botão para terminar a parte ou o jogo; fora do tempo de jogo dá o relatório.
  const finish = () => (s.remaining > 0 || st.period >= reg ? setPanel('end') : run(() => s.endPeriod(), 'Parte terminada'));
  const second = st.phase === 'inPeriod' ? <button class="btn end" data-id="end" onClick={finish}>Fim parte / jogo</button> : st.phase === 'interval' || st.phase === 'ready' ? <button class="btn end" onClick={() => setPanel('report')}>Relatório</button> : null;
  const mainCol = <div class="mainbtn">{main}{g.mode !== 'short' && second}</div>;
  // Há quanto tempo o jogo está parado (tempo real), para não esquecer de retomar.
  const pausedAt = st.phase === 'inPeriod' && !s.isRunning ? [...s.events].reverse().find((e) => e.k.t === 'pause' && e.period === st.period && !st.voided.has(e.id))?.wall : undefined;
  const stopped = pausedAt === undefined ? null : <Live f={() => { const d = Date.now() - pausedAt; const o = timeoutLeft(s); return o > 0 ? `Desconto ${clock(o)}` : d > 0 && d < 3_600_000 ? `Parado há ${clock(d)}` : 'Relógio parado'; }} />;
  const [own, opp] = st.strength(s.elapsed), uneven = own < 5 || opp < 5;
  const facts = <div class="facts"><div><b class="run"><Live f={() => clock(s.state.currentLineupTime(s.elapsed))} /></b><small>Este cinco</small></div><div><b data-id="count">{st.substitutions.length}</b><small>Trocas</small></div>
    <div><b data-id="strength" class={own < opp ? 'bad' : own > opp ? 'good' : ''}>{own}x{opp}</b><small>{!uneven && st.flying ? 'GR avançado' : own < opp ? 'Inferior.' : own > opp ? 'Superior.' : 'Em campo'}</small></div></div>;

  // Quartetos: os da equipa, mesmo que criados depois do jogo, e os guardados durante o jogo.
  const team = A.teams.find((t) => t.id === s.match.teamID), here = (q: Quartet) => q.playerIDs.length === 4 && q.playerIDs.every((i) => st.player(i));
  const quartetList = [...(team?.quartets ?? []), ...s.match.quartets.filter((q) => !team?.quartets.some((x) => x.id === q.id))].filter(here);
  const key = (ids: Id[]) => [...ids].sort().join(), field = st.onCourt.filter((i) => i !== st.slots[0]), playing = st.slots[0] && field.length === 4 ? key(field) : '';
  const known4 = quartetList.some((q) => key(q.playerIDs) === playing);
  const saveQuartet = () => ask({ title: 'Guardar este quarteto', text: field.map((i) => st.name(i)).join(', '), ok: 'Guardar', input: `Quarteto ${quartetList.length + 1}`, run: (name) => attempt(async () => {
    const q: Quartet = { id: uid(), name, playerIDs: field };
    s.match.quartets = [...s.match.quartets, q]; await db.saveMatch(s.match);
    if (team) { team.quartets = [...team.quartets, q]; await db.saveTeam(team); }
    force(0); say(`${name} guardado`);
  }) });
  const quartetCard = (q: Quartet, h: number, w: number) => {
    const k = key(q.playerIDs), on = k === playing, gone = q.playerIDs.some((i) => st.expelled.has(i)), closed = st.lineupsClosed.reduce((t, l) => (q.playerIDs.every((i) => l.ids.includes(i)) ? t + dur(l) : t), 0), together = q.playerIDs.every((i) => st.isOnCourt(i)), half = w < 180, flat = !half && h < 68, f = half ? Math.min(h - 30, (w - 24) / 4) : flat ? Math.min(44, h - 14, (w - 118) / 4) : Math.min(62, h - 38, (w - 42) / 4);
    return <button key={q.id} class={`quart ${half ? 'half' : flat ? 'flat' : ''} ${on ? 'on' : ''}`} style={{ height: h }} data-quartet={q.name} disabled={gone} aria-label={`${q.name}${on ? ', em campo' : ''}`} onClick={() => { setSel(emptySelection()); setPanel(undefined); if (on) return say(`${q.name} já está em campo`); run(() => s.applyQuartet(q), `${q.name} em campo`) && setFlash(q.playerIDs); }}>
      <span class="qh"><b>{q.name}</b><small>{gone ? 'Expulso' : <>{on && 'Em campo '}<Live f={() => clock(closed + (together ? s.state.currentLineupTime(s.elapsed) : 0))} /></>}</small></span><span class="faces">{q.playerIDs.map((i) => <Photo key={i} p={pl(i)} size={f} />)}</span></button>;
  };
  const RAIL = 60 + 54 + 24, room = g.courtArea.h - RAIL, rows = (n: number) => (room - 8 * (n - 1)) / Math.max(1, n), twin = rows(quartetList.length) < 52, qh = twin ? Math.max(56, Math.min(84, rows(Math.ceil(quartetList.length / 2)))) : Math.min(112, rows(quartetList.length)); // com muitos quartetos, duas colunas
  const empty = <div class="noquart"><b>Ainda sem quartetos</b><small>Põe quatro jogadores em campo e toca em Guardar quarteto.</small></div>;
  const special = chosen && <><button class="btn" onClick={() => apply(change({ removed: [chosen.id] }))}>Sai sem substituto</button><button class="btn danger" onClick={() => expel(chosen.id)}>Expulso</button><button class="btn" onClick={() => setSel(emptySelection())}>Cancelar</button></>;
  // Troca múltipla: retângulo no canto inferior direito do campo, livre de jogadores nas duas partes. Abre a troca e confirma-a.
  const cell = { right: small ? 5 : 12, bottom: small ? 5 : 12, width: g.court.w * (g.vertical ? 0.34 : 0.35), height: small ? 44 : Math.max(50, Math.min(76, g.court.h * 0.17)) };
  const multiTile = sel.multiple ? <div class="multi on" style={cell}><button class="btn start" data-id="confirm" disabled={!pending} onClick={() => pending && apply(change({ swaps: sel.outs.map((o, i) => ({ out: o, in: sel.ins[i] })) }))}><b>Trocar</b><span>{sel.outs.length} por {sel.ins.length}</span></button><button class="btn" data-id="cancel-multi" aria-label="Cancelar" onClick={() => setSel(emptySelection())}>{small ? '×' : 'Cancelar'}</button></div>
    : <button class="multi btn" style={cell} data-id="multi" aria-label="Troca múltipla" onClick={() => setSel(emptySelection(true))}><Icon n="swap" s={small ? 20 : 30} /><b>Múltipla</b></button>;
  const leave = () => (s.isRunning ? setPanel('exit') : void closeMatch());
  const status = msg && !msg.bad ? <b key={msg.n} class="said">{msg.text}</b> : <><b data-id="phase">{phase}</b><span>{stopped ?? (s.isRunning ? 'A contar' : 'Relógio parado')}</span></>;
  const clockBtn = <button class={`clock ${s.isRunning ? 'run' : ''}`} disabled={!canToggle} aria-label={s.isRunning ? 'Relógio, tocar para parar' : 'Relógio, tocar para iniciar'} onClick={toggle}><Live f={() => countdown(s.remaining)} /></button>;
  const adjust = <button class="btn adjust" data-id="adjust" disabled={st.phase !== 'inPeriod'} aria-label="Acertar o relógio" onClick={() => setPanel('clock')}><b>±</b>{!small && <span>Acertar</span>}</button>;

  return <div class={`game ${g.mode} ${small ? 'small' : ''}`} ref={box}>
    {size.w > 0 && <>{g.mode === 'wide' ? <div class={`head-tv ${g.top < 100 ? 'low' : ''}`} style={{ height: g.top }}><Board s={s} small={false} mark={record} open={setCard} only="us" />
      <div class="center"><div class="lead"><div class="time">{adjust}{clockBtn}</div><div class="status" aria-live="polite">{status}</div></div>{mainCol}</div>
      <Board s={s} small={false} mark={record} open={setCard} only="them" /></div>
    : <><div class="bar" style={{ height: g.top }}>
      <button class="btn ic exit" aria-label="Sair do jogo" onClick={leave}><Icon n="back" /></button>
      <div class="names" aria-live="polite">{msg && !msg.bad && !small ? <b key={msg.n} class="said">{msg.text}</b> : <><b data-id="phase">{phase}</b><small>{stopped ?? (s.isRunning ? 'A contar' : 'Relógio parado')}</small></>}</div>
      {clockBtn}{adjust}
      {mainCol}
      <div class="icons">{ic('undo', 'Anular', undo, !s.undoTarget)}{g.mode === 'short' && st.phase === 'inPeriod' && ic('flag', 'Fim', finish)}{ic('gear', 'Opções', () => setPanel('more'))}</div>
    </div>
    <div class="strip" style={{ height: g.strip }}><Board s={s} small={small && g.vertical} mark={record} open={setCard} /></div></>}
    {g.mode === 'tall' && <div class="tools">{sel.multiple ? <span class="mini">Toca em quem sai e em quem entra, e confirma no campo, em baixo.</span> : special ?? <>{small ? <><span class="mini"><b class="run"><Live f={() => clock(s.state.currentLineupTime(s.elapsed))} /></b> este cinco</span><span class="mini"><b data-id="count">{st.substitutions.length}</b> subst.</span></> : <div class="qrow">{quartetList.length ? quartetList.map((q) => quartetCard(q, 66, 300)) : empty}</div>}</>}</div>}
    <div class="mid"><div class="area-wrap" style={{ width: g.courtArea.w, height: g.courtArea.h }}><div class="field-area" style={{ width: g.court.w, height: g.court.h }}><CourtSVG vertical={g.vertical} />{st.slots.map((_, i) => courtCard(i))}{multiTile}</div></div>
      {g.mode === 'wide' && <aside style={{ width: g.side, height: g.courtArea.h }}>{facts}
        <div class={`quarts ${twin && !sel.multiple && !chosen ? 'twin' : ''}`}>{sel.multiple ? <div class="task"><b>Troca múltipla</b><small>Toca em quem sai e em quem entra. Os números indicam os pares. Confirma no campo, em baixo, quando a troca acontecer.</small></div> : chosen ? <div class="task"><b class="outname">Sai {displayName(chosen)}</b><small>Toca em quem entra, ou:</small>{special}</div>
          : st.phase === 'ready' && !quartetList.length ? <>{empty}<div class="tip"><small>Arrasta um suplente para cima de quem sai. Toca no relógio para começar.</small></div></> : quartetList.length ? quartetList.map((q) => quartetCard(q, qh, twin ? (g.side - 8) / 2 : g.side)) : empty}</div>
        <div class="acts4">{ic('undo', 'Anular', undo, !s.undoTarget)}<button class="btn ic" aria-label="Sair do jogo" onClick={leave}><Icon n="exit" /><span>Sair</span></button><button class="btn ic" data-id="save-quartet" disabled={!playing || known4} aria-label="Guardar quarteto" onClick={saveQuartet}><Icon n="plus" /><span>Quarteto</span></button>{ic('gear', 'Opções', () => setPanel('more'))}</div></aside>}
      {g.mode === 'short' && <Bench g={g} ids={st.bench} f={benchCard} />}</div>
    {g.mode !== 'short' && <Bench g={g} ids={st.bench} f={benchCard} />}</>}

    {drag && <div class="dragghost" ref={ghost} style={{ transform: 'translate(-999px,0)' }}><div style={{ top: -lift - face / 2, left: -face / 2 }}><Photo p={pl(drag.id)} size={face} />{drag.action.t === 'change' && <span>{drag.action.c.swaps[0] ? `Sai ${st.name(drag.action.c.swaps[0].out)}` : 'Entra'}</span>}</div></div>}
    <div class="toasts" aria-live="polite">{s.warning && <p class="toast bad">{s.warning}</p>}{away && <button class="toast warnc" onClick={() => setAway(undefined)}>{away}</button>}{msg && (msg.bad || small) && <p key={msg.n} class={`toast ${msg.bad ? 'bad' : ''}`}>{msg.text}</p>}
      {g.mode === 'short' && chosen && <div class="toast floating">{special}</div>}</div>

    {cardOpen && !s.recovery && <Cards s={s} card={cardOpen} set={setCard} run={run} expel={expel} apply={apply} />}
    {s.recovery && <RecoverySheet s={s} />}
    {panel === 'help' && <Sheet title="Como se usa" onClose={() => setPanel(undefined)}><Help /></Sheet>}
    {panel === 'clock' && <ClockSheet s={s} close={() => setPanel(undefined)} />}
    {panel === 'history' && <HistorySheet s={s} close={() => setPanel(undefined)} />}
    {panel === 'report' && <Sheet title="Relatório" wide onClose={() => setPanel(undefined)}><Report s={s} /></Sheet>}
    {panel === 'more' && <Sheet title="Opções" onClose={() => { setPanel(undefined); force(0); }}>{g.mode !== 'wide' && facts}<div class="stack">{small && g.vertical && <div class="pair">{(['us', 'them'] as const).map((t) => <button key={t} class="btn" data-id={`more-timeout-${t}`} disabled={st.phase !== 'inPeriod' || st.period > reg || st.timeoutUsed(t)} onClick={() => { setPanel(undefined); record({ mark: 'timeout', team: t }); }}>{t === 'us' ? 'Desconto nosso' : 'Desconto adv.'}</button>)}</div>}
      {small && quartetList.map((q) => quartetCard(q, 64, Math.min(size.w - 40, 480)))}{g.mode !== 'wide' && <button class="btn" disabled={!playing || known4} onClick={() => { setPanel(undefined); saveQuartet(); }}>Guardar quarteto em campo</button>}
      <button class="btn" onClick={turn}>Virar o campo</button><button class="btn" onClick={() => setPanel('report')}>Relatório</button><button class="btn" onClick={() => setPanel('history')}>Corrigir registos</button><button class="btn" onClick={() => setPanel('help')}>Como se usa</button></div><section><h3>Cores por tempo em campo</h3><AlertSettings /></section>{locks && <p class="warn">Este dispositivo pode bloquear sozinho durante o jogo. Nas definições dele, põe o bloqueio automático em Nunca.</p>}</Sheet>}
    {panel === 'end' && <Sheet title={s.remaining > 0 ? `Ainda faltam ${countdown(s.remaining)}` : 'Tempo esgotado'} onClose={() => setPanel(undefined)}><div class="stack">
      <button class={`btn ${st.period < reg ? 'main' : ''}`} onClick={() => { setPanel(undefined); run(() => s.endPeriod(), 'Parte terminada'); }}>Terminar a parte</button><button class="btn danger" onClick={() => { setPanel(undefined); run(() => s.endMatch(), 'Jogo terminado'); }}>Terminar o jogo</button></div></Sheet>}
    {panel === 'exit' && <Sheet title="O relógio está a contar" onClose={() => setPanel(undefined)}><div class="stack"><button class="btn main" onClick={() => { if (run(() => s.pause())) void closeMatch(); }}>Parar o relógio e sair</button></div></Sheet>}
  </div>;
}
const Bench = ({ g, ids, f }: { g: GameLayout; ids: Id[]; f: (id: Id) => any }) => <div class="bench" style={{ width: g.bench.area.w, height: g.bench.area.h, gridTemplateColumns: `repeat(${g.bench.cols}, ${g.bench.card.w}px)`, gridAutoRows: `${g.bench.card.h}px`, gap: g.mode === 'wide' || !g.vertical && g.mode === 'tall' ? 8 : 5 }}>{ids.map(f)}</div>;

function ClockSheet({ s, close }: { s: MatchSession; close: () => void }) {
  useSession(s);
  const [mode, setMode] = useState<'counted' | 'visual'>('counted'), [pick, setPick] = useState(s.remaining), [review, setReview] = useState<{ target: Ms; ids: Id[] }>(), [err, setErr] = useState('');
  const go = (m: 'counted' | 'visual', target: Ms, move = false) => {
    try { s.setClock(m, target, move); setErr(''); return true; }
    catch (e) { const a = (e as MatchError).affected; if (a) setReview({ target, ids: a }); else setErr((e as Error).message); return false; }
  };
  if (review) return <Sheet title="Rever substituições" onClose={close}><p>Há operações registadas depois de {countdown(review.target)}:</p>
    <ul class="list">{history(s.state, s.events).filter((l) => review.ids.includes(l.id)).map((l) => <li key={l.id}><b>{l.clock}</b> {l.title}{l.detail && `: ${l.detail}`}</li>)}</ul>
    <div class="stack"><button class="btn main" onClick={() => go('counted', review.target, true) && close()}>Passar para {countdown(review.target)} e corrigir os tempos</button><button class="btn" onClick={() => go('visual', review.target) && close()}>Corrigir só o relógio</button></div></Sheet>;
  return <Sheet title="Acertar o relógio" onClose={close}><div class="bigclock"><Live f={() => countdown(s.remaining)} /></div>
    <Seg label="O que corrigir" value={mode} onChange={setMode} options={[['counted', 'Relógio e tempos'], ['visual', 'Só o relógio']]} />
    <p class="soft">{mode === 'counted' ? 'A diferença é somada ou retirada aos jogadores em campo e ao tempo deste cinco.' : 'Só muda o valor do relógio. Os tempos dos jogadores ficam como estão.'}</p>
    <div class="row four">{[-5, -1, 1, 5].map((d) => <button key={d} class="btn" onClick={() => go(mode, s.remaining + d * 1000)}>{d > 0 ? '+' : '-'}{Math.abs(d)} s</button>)}</div>
    <div class="row"><TimePick value={pick} max={s.state.periodLength} onChange={setPick} /><button class="btn main" onClick={() => go(mode, pick)}>Acertar</button></div>{err && <p class="warn">{err}</p>}</Sheet>;
}

function RecoverySheet({ s }: { s: MatchSession }) {
  const r = s.recovery!, st = s.state, c = (e: Ms) => st.clock.remaining(st.period, e), [pick, setPick] = useState(c(r.confirmed)), [err, setErr] = useState('');
  const go = (resume: boolean) => { try { s.resolveRecovery(pick, resume); } catch (e) { setErr((e as Error).message); } };
  return <div class="shade top"><div class="alert recov" role="alertdialog" aria-label="Recuperar jogo"><h2>Que tempo mostra o marcador oficial?</h2>
    <p>O jogo foi interrompido durante {Math.round(r.gap)} s com o relógio a contar. O último tempo gravado é {countdown(c(r.confirmed))}. Se o relógio não parou, estará em {countdown(c(r.estimated))}.</p>
    <div class="row"><button class="btn" onClick={() => setPick(c(r.confirmed))}>Usar {countdown(c(r.confirmed))}</button><button class="btn" onClick={() => setPick(c(r.estimated))}>Usar {countdown(c(r.estimated))}</button><TimePick value={pick} max={st.periodLength} onChange={setPick} /></div>
    <p class="soft">O tempo em falta conta para quem está em campo. Se houve substituições, insere-as depois no histórico.</p>{err && <p class="warn">{err}</p>}
    <div class="row"><button class="btn" onClick={() => go(false)}>Continuar parado</button><button class="btn start" onClick={() => go(true)}>Continuar a contar</button></div></div></div>;
}
export { deviceClock };
export type { Player };
