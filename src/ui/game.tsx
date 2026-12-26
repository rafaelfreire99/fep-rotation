import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { CATEGORIES, FORMATIONS, FormationKey, Id, MatchError, Ms, Player, Change, change, clock, countdown, displayName } from '../core/types';
import { MatchSession } from '../core/session';
import { GameLayout, fromScreen, gameLayout, toScreen } from '../core/layout';
import { Action, Boxes, Selection, Target, dragAction, dropTarget, emptySelection, expulsionWaits, keepValid, tapPlayer } from '../core/interact';
import { describe, history, periodName } from '../core/stats';
import { closeMatch, deviceClock, settings, tone, useSession } from './app';
import { AlertSettings, Help, Icon, Live, Photo, QuartetFaces, Seg, Sheet, TimePick } from './parts';
import { HistorySheet } from './history';
import { Report } from './report';

export function CourtSVG({ vertical = false }: { vertical?: boolean }) {
  const half = <g><path class="area" d="M0 2.5A6 6 0 0 1 6 8.5V11.5A6 6 0 0 1 0 17.5" /><circle cx="6" cy="10" r=".12" class="dot" /><circle cx="10" cy="10" r=".12" class="dot" /><path d="M0 8.5V11.5" stroke-width=".4" /><path d="M15 19.6V20M10 19.6V20" /></g>;
  return <svg class="court" viewBox={vertical ? '0 0 20 40' : '0 0 40 20'} preserveAspectRatio="none" aria-hidden="true"><g transform={vertical ? 'matrix(0 -1 1 0 0 40)' : undefined}>
    <rect width="40" height="20" class="floor" /><g class="lines">{half}<g transform="matrix(-1 0 0 1 40 0)">{half}</g><path d="M20 0V20" /><circle cx="20" cy="10" r="3" /><rect x=".05" y=".05" width="39.9" height="19.9" /></g></g></svg>;
}

interface Drag { id: Id; target: Target; action: Action }
type Panel = 'help' | 'alerts' | 'clock' | 'history' | 'report' | 'more' | 'end' | 'exit';

export function Game({ s }: { s: MatchSession }) {
  const st = useSession(s), box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 }), [sel, setSel] = useState<Selection>(emptySelection()), [drag, setDrag] = useState<Drag>(), [panel, setPanel] = useState<Panel>(), [msg, setMsg] = useState<{ text: string; bad: boolean; n: number }>(), [away, setAway] = useState<string>(), [, force] = useReducer((n: number) => n + 1, 0);
  const flipKey = `fep:flip:${s.match.id}`, [turned, setTurned] = useState(() => { try { return localStorage.getItem(flipKey) === '1'; } catch { return false; } }), [flash, setFlash] = useState<Id[]>([]), [locks, setLocks] = useState(false);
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
    const timer = setInterval(() => { s.tick(); if (++n % 10 === 0 && s.isRunning) s.saveCheckpoint(); }, 100);
    const vis = () => {
      if (document.hidden) { s.saveCheckpoint(); hidden = s.isRunning ? s.elapsed : undefined; }
      else { void wake(); if (hidden !== undefined && s.elapsed - hidden > 3000) setAway(`A app esteve em segundo plano. O relógio avançou ${clock(s.elapsed - hidden)}: confirma com o marcador.`); hidden = undefined; force(0); }
    };
    void wake(); document.addEventListener('visibilitychange', vis);
    const leave = () => s.saveCheckpoint(); addEventListener('pagehide', leave);
    return () => { stop = true; clearInterval(timer); document.removeEventListener('visibilitychange', vis); removeEventListener('pagehide', leave); lock?.release?.(); };
  }, [s]);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(undefined), msg.bad ? 4000 : 2600); return () => clearTimeout(t); }, [msg]);

  const say = (text: string, bad = false) => setMsg({ text, bad, n: Date.now() });
  const run = (f: () => void, ok?: string) => { try { f(); if (ok) say(ok); return true; } catch (e) { say((e as Error).message, true); return false; } };
  useEffect(() => { if (!flash.length) return; const t = setTimeout(() => setFlash([]), 1300); return () => clearTimeout(t); }, [flash]);
  /** `keep`: mantém a troca múltipla que estiver em preparação. */
  const apply = (c: Change, keep = false) => { const ok = run(() => s.apply(c), describe(c, s.match)); setSel(keep ? keepValid(sel, s.state) : emptySelection()); if (ok) setFlash([...c.swaps.map((x) => x.in), ...c.added]); };
  const tap = (id: Id) => { const r = tapPlayer(sel, id, st); r.run ? apply(r.run) : setSel(r.sel); };
  const undo = () => { const t = s.undoTarget, line = t && history(st, s.events).find((l) => l.id === t.id); run(() => s.undo(), `Anulado: ${line?.title ?? 'última operação'}`); setSel(keepValid(sel, s.state)); };
  const toggle = () => run(() => s.toggle()), canToggle = st.phase === 'ready' || st.phase === 'inPeriod' || st.phase === 'interval';
  const turn = () => { setTurned(!turned); try { localStorage.setItem(flipKey, turned ? '0' : '1'); } catch { /* sem armazenamento */ } };
  // Teclado: espaço inicia e pára o relógio, Z anula.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (panel || s.recovery || e.repeat || (e.target as Element).closest?.('input, select, [role=button], button')) return;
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
      if (a.t === 'change') apply(a.c, true); else if (a.t === 'swap') run(() => s.swapPositions(a.a, a.b)); else if (a.t === 'move') run(() => s.move(a.id, a.p));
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
    const id = st.slots[i], q = toScreen(st.points[i], g), k = g.card, pos = { left: q.x - k.w / 2, top: q.y - k.h / 2, width: k.w, height: k.h };
    if (!id) return <button key={`v${i}`} data-slot={i} class={`vacant ${drag?.target.t === 'slot' && drag.target.i === i ? 'entering' : ''}`} style={pos} onClick={() => sel.ins[0] && !sel.multiple && apply(change({ added: [sel.ins[0]] }))}><Live f={() => { const n = s.state.slots.slice(0, i).filter((x) => x === null).length, w = expulsionWaits(s.state, s.elapsed)[n]; return w === undefined ? 'Vazio' : w > 0 ? `Repor em ${countdown(w)}` : 'Podes repor'; }} cls={() => (expulsionWaits(s.state, s.elapsed)[s.state.slots.slice(0, i).filter((x) => x === null).length] === 0 ? 'ready' : '')} /></button>;
    const p = pl(id), text = small ? 40 : 60;
    return <div key={id} data-slot={i} data-court={p.number} class={`card ${mark(id, i)}`} style={pos} {...card(id)} aria-label={`${displayName(p)}, número ${p.number}, em campo`}>
      <Photo p={p} size={Math.max(24, Math.min(k.w - 6, k.h - text))} role={st.flying === id ? 'GR' : undefined} />{order(id)}
      <b class="nm">{displayName(p)}</b><div class="two"><span><Live f={() => clock(s.state.total(id, s.elapsed))} />{!small && <small>Total</small>}</span><span class="rot"><Live f={() => clock(s.state.currentRotation(id, s.elapsed) ?? 0)} on={(e) => { const c = e.closest<HTMLElement>('.card'), v = st.isGk(id) && !settings.alertGk ? '' : tone(s.state.currentRotation(id, s.elapsed) ?? 0); if (c && (c.dataset.tone ?? '') !== v) c.dataset.tone = v; }} />{!small && <small>Rotação</small>}</span></div></div>;
  };
  const benchCard = (id: Id) => {
    const p = pl(id), k = g.bench.card, text = small ? 40 : 64;
    return <div key={id} data-bench={id} data-number={p.number} class={`card ${mark(id)}`} style={{ width: k.w, height: k.h }} {...card(id)} aria-label={`${displayName(p)}, número ${p.number}, no banco`}>
      <Photo p={p} size={Math.max(24, Math.min(k.w - 6, k.h - text))} />{order(id)}<b class="nm">{displayName(p)}</b>
      <div class="bt"><Live f={() => clock(s.state.total(id, s.elapsed))} />{!small && <small> <Live f={() => `${s.state.entries(id, s.elapsed)} ent.`} /></small>}</div>
      <small class="ago"><Live f={() => { const x = s.state.sinceExit(id, s.elapsed); return x === undefined ? 'Não jogou' : (small ? '' : 'Fora há ') + clock(x) + (small ? ' fora' : ''); }} /></small></div>;
  };

  const reg = s.match.periodLengths.length, chosen = !sel.multiple && sel.outs[0] ? pl(sel.outs[0]) : undefined, pending = sel.multiple && sel.outs.length > 0 && sel.outs.length === sel.ins.length;
  const phase = { ready: 'Antes do início', inPeriod: periodName(st.period, reg), interval: 'Intervalo', regulationEnded: 'Tempo esgotado', finished: 'Jogo terminado' }[st.phase];
  const main = st.phase === 'regulationEnded' ? <div class="ends"><button class="btn main" onClick={() => run(() => s.endMatch(), 'Jogo terminado')}>Terminar jogo</button><button class="btn" onClick={() => run(() => s.addExtraPeriod(300_000))}>Prolongamento, 5 min</button></div>
    : st.phase === 'finished' ? <button class="btn main go" onClick={() => setPanel('report')}>Ver relatório</button>
      : <button class={`btn go ${s.isRunning ? 'pause' : 'start'}`} data-id="toggle" onClick={toggle}><Icon n={s.isRunning ? 'pause' : 'play'} />{s.isRunning ? 'Pausa' : st.phase === 'interval' ? `${st.period}.ª parte` : s.elapsed ? 'Retomar' : 'Iniciar'}</button>;
  const ic = (n: string, t: string, f: () => void, off = false) => <button class="btn ic" disabled={off} onClick={f} aria-label={t}><Icon n={n} s={small ? 20 : 24} /><span>{t}</span></button>;
  const endOrReport = st.phase === 'inPeriod' ? ic('flag', 'Fim parte', () => (s.remaining > 0 ? setPanel('end') : run(() => s.endPeriod(), 'Parte terminada'))) : ic('chart', 'Relatório', () => setPanel('report'));
  // Há quanto tempo o jogo está parado (tempo real), para não esquecer de retomar.
  const pausedAt = st.phase === 'inPeriod' && !s.isRunning ? [...s.events].reverse().find((e) => e.k.t === 'pause' && e.period === st.period && !st.voided.has(e.id))?.wall : undefined;
  const stopped = pausedAt === undefined ? null : <Live f={() => { const d = Date.now() - pausedAt; return d > 0 && d < 3_600_000 ? `Parado há ${clock(d)}` : 'Relógio parado'; }} />;
  const last = st.substitutions[st.substitutions.length - 1];
  const info = <div class="info"><div><span class="big run"><Live f={() => clock(s.state.currentLineupTime(s.elapsed))} /></span><small>Este cinco</small></div><div class="r"><span class="big" data-id="count">{st.substitutions.length}</span><small>Substituições</small></div>
    <p class={s.isRunning ? 'run' : ''}>{s.isRunning ? 'Relógio a contar' : stopped ?? 'Relógio parado'}</p>
    {st.phase === 'ready' && <div class="tip"><small>Arrasta um suplente para cima de quem sai. Toca no relógio para começar.</small>{locks && <small class="bad">Este dispositivo pode bloquear sozinho durante o jogo. Nas Definições, põe o bloqueio automático em Nunca.</small>}<button class="btn" onClick={() => setPanel('help')}>Como se usa</button></div>}
    {st.flying && <p class="fly">GR avançado: {st.name(st.flying)}</p>}{(st.category === 'inferiority' || st.category === 'other') && <p class="bad">{CATEGORIES[st.category]}</p>}
    {last && <small>{countdown(st.clock.remaining(last.period, last.at))} {describe(last.change, s.match)}</small>}</div>;
  const flyBtn = <button class={`btn ${st.forcedFlying ? 'pause' : ''}`} disabled={!st.hasGoalkeeper} onClick={() => apply(change({ flyingGoalkeeper: !st.forcedFlying }))}>{st.forcedFlying ? 'GR recua' : 'GR avança'}</button>;
  const formSel = <label class="btn formation">Estrutura<select aria-label="Estrutura" value="" onChange={(e) => { const v = e.currentTarget.value as FormationKey; e.currentTarget.value = ''; if ((v as string) === 'flip') turn(); else if (v) run(() => s.setFormation(v)); }}><option value="" disabled>Estrutura</option>{Object.entries(FORMATIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}<option value="flip">Virar o campo</option></select></label>;
  const lim = (v: number) => (v ? `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}` : 'nunca'), alertBtn = <button class="btn limits" aria-label="Cores por tempo em campo" onClick={() => setPanel('alerts')}><i class="warn" />{lim(settings.yellow)}<i class="late" />{lim(settings.red)}</button>;
  const quartets = s.match.quartets.map((q) => <button key={q.id} class="btn quart" onClick={() => { setSel(emptySelection()); setPanel(undefined); run(() => s.applyQuartet(q), `${q.name} em campo`); }}><span>{q.name}</span><QuartetFaces q={q} players={s.match.players} size={g.side && g.side < 200 ? 34 : 40} /></button>);
  const special = chosen && <><button class="btn" onClick={() => apply(change({ removed: [chosen.id] }))}>Sai sem substituto</button><button class="btn danger" onClick={() => apply(change({ removed: [chosen.id], expelled: true }))}>Expulso</button><button class="btn" onClick={() => setSel(emptySelection())}>Cancelar</button></>;
  const multi = <><button class="btn start" data-id="confirm" disabled={!pending} onClick={() => pending && apply(change({ swaps: sel.outs.map((o, i) => ({ out: o, in: sel.ins[i] })) }))}>Trocar {sel.outs.length} por {sel.ins.length}</button><button class="btn" onClick={() => setSel(emptySelection())}>Cancelar</button></>;
  const multiBtn = <button class="btn" data-id="multi" onClick={() => setSel(emptySelection(true))}>Múltipla</button>;

  return <div class={`game ${g.mode} ${small ? 'small' : ''}`} ref={box}>
    {size.w > 0 && <><div class="bar" style={{ height: g.top }}>
      <button class="btn ic exit" aria-label="Sair do jogo" onClick={() => (s.isRunning ? setPanel('exit') : void closeMatch())}><Icon n="back" /></button>
      <div class="names" aria-live="polite">{msg && !msg.bad && !small ? <b key={msg.n} class="said">{msg.text}</b> : <><b>{small ? s.match.opponent : `${s.match.teamName} - ${s.match.opponent}`}</b><small data-id="phase">{(small && stopped) || phase}</small></>}</div>
      <button class={`clock ${s.isRunning ? 'run' : ''}`} disabled={!canToggle} aria-label={s.isRunning ? 'Relógio, tocar para parar' : 'Relógio, tocar para iniciar'} onClick={toggle}><Live f={() => countdown(s.remaining)} /></button>
      <button class="btn adjust" data-id="adjust" disabled={st.phase !== 'inPeriod'} aria-label="Acertar o relógio" onClick={() => setPanel('clock')}><b>±</b>{!small && <span>Acertar</span>}</button>
      <div class="mainbtn">{main}</div>
      <div class="icons">{ic('undo', 'Anular', undo, !s.undoTarget)}{ic('list', 'Histórico', () => setPanel('history'))}{endOrReport}{g.mode !== 'wide' && ic('more', 'Mais', () => setPanel('more'))}</div>
    </div>
    {g.mode === 'tall' && <div class="tools">{sel.multiple ? multi : special ?? <>{multiBtn}<span class="mini"><b class="run"><Live f={() => clock(s.state.currentLineupTime(s.elapsed))} /></b> este cinco</span><span class="mini"><b data-id="count">{st.substitutions.length}</b> subst.</span></>}</div>}
    <div class="mid"><div class="area-wrap" style={{ width: g.courtArea.w, height: g.courtArea.h }}><div class="field-area" style={{ width: g.court.w, height: g.court.h }}><CourtSVG vertical={g.vertical} />{st.slots.map((_, i) => courtCard(i))}</div></div>
      {g.mode === 'wide' && <aside style={{ width: g.side, height: g.courtArea.h }}>{info}{sel.multiple ? <>{multi}<small class="soft">Toca em quem sai e em quem entra. Os números indicam os pares. Podes preparar já a próxima troca e confirmar quando acontecer.</small></> : chosen ? <><b class="outname">Sai {displayName(chosen)}</b><small class="soft">Toca em quem entra, ou:</small>{special}</> : <>{multiBtn}<div class="pair">{formSel}{flyBtn}</div>{alertBtn}<div class="quarts">{quartets}</div></>}</aside>}
      {g.mode === 'short' && <Bench g={g} ids={st.bench} f={benchCard} />}</div>
    {g.mode !== 'short' && <Bench g={g} ids={st.bench} f={benchCard} />}</>}

    {drag && <div class="dragghost" ref={ghost} style={{ transform: 'translate(-999px,0)' }}><div style={{ top: -lift - face / 2, left: -face / 2 }}><Photo p={pl(drag.id)} size={face} />{drag.action.t === 'change' && <span>{drag.action.c.swaps[0] ? `Sai ${st.name(drag.action.c.swaps[0].out)}` : 'Entra'}</span>}</div></div>}
    <div class="toasts" aria-live="polite">{s.warning && <p class="toast bad">{s.warning}</p>}{away && <button class="toast warnc" onClick={() => setAway(undefined)}>{away}</button>}{msg && (msg.bad || small) && <p key={msg.n} class={`toast ${msg.bad ? 'bad' : ''}`}>{msg.text}</p>}
      {g.mode === 'short' && (sel.multiple || chosen) && <div class="toast floating">{sel.multiple ? multi : special}</div>}</div>

    {s.recovery && <RecoverySheet s={s} />}
    {panel === 'help' && <Sheet title="Como se usa" onClose={() => setPanel(undefined)}><Help /></Sheet>}
    {panel === 'alerts' && <Sheet title="Cores por tempo em campo" onClose={() => { setPanel(undefined); force(0); }}><AlertSettings /></Sheet>}
    {panel === 'clock' && <ClockSheet s={s} close={() => setPanel(undefined)} />}
    {panel === 'history' && <HistorySheet s={s} close={() => setPanel(undefined)} />}
    {panel === 'report' && <Sheet title="Relatório" wide onClose={() => setPanel(undefined)}><Report s={s} /></Sheet>}
    {panel === 'more' && <Sheet title="Mais" onClose={() => setPanel(undefined)}>{info}<div class="stack">{g.mode === 'short' && <button class="btn" onClick={() => { setPanel(undefined); setSel(emptySelection(true)); }}>Múltipla</button>}{formSel}{flyBtn}{alertBtn}{quartets}<button class="btn" onClick={() => setPanel('help')}>Como se usa</button></div></Sheet>}
    {panel === 'end' && <Sheet title={`Ainda faltam ${countdown(s.remaining)}`} onClose={() => setPanel(undefined)}><div class="stack"><button class="btn main" onClick={() => { setPanel(undefined); run(() => s.endPeriod(), 'Parte terminada'); }}>Terminar a parte</button><button class="btn danger" onClick={() => { setPanel(undefined); run(() => s.endMatch(), 'Jogo terminado'); }}>Terminar o jogo</button></div></Sheet>}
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
    <ul class="list">{s.state.operations.filter((o) => review.ids.includes(o.id)).map((o) => <li key={o.id}><b>{countdown(s.state.clock.remaining(o.period, o.at))}</b> {describe(o.change, s.match)}</li>)}</ul>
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
