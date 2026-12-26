import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Player, Quartet, displayName, initials } from '../core/types';
import { photo } from '../db';
import { A, Dialog, refresh, settings, useApp } from './app';

/** Textos de tempo: escritos diretamente no ecrã, dez vezes por segundo, sem redesenhar a página. */
const lives = new Set<() => void>();
setInterval(() => { if (!document.hidden) lives.forEach((f) => f()); }, 100);
export function Live({ f, cls, on }: { f: () => string; cls?: (() => string) | string; on?: (e: HTMLElement) => void }) {
  const r = useRef<HTMLSpanElement>(null), fn = useRef(f), cn = useRef(cls), act = useRef(on);
  fn.current = f; cn.current = cls; act.current = on;
  const name = () => (typeof cn.current === 'function' ? cn.current() : cn.current ?? '');
  useEffect(() => {
    const u = () => { const e = r.current; if (!e) return; const t = fn.current(), c = name(); if (e.textContent !== t) e.textContent = t; if (e.className !== c) e.className = c; act.current?.(e); };
    u(); lives.add(u); return () => { lives.delete(u); };
  });
  return <span ref={r} class={name()} />;
}

export function Photo({ p, size, badge = true, role, src: given }: { p: Player; size: number; badge?: boolean; role?: string; src?: string }) {
  const src = given ?? photo(p.photoID), b = Math.max(16, Math.min(34, size * 0.27));
  return <div class="photo" style={{ width: size, height: size, borderRadius: Math.min(12, size * 0.16), background: p.isGoalkeeper ? '#9e611a' : `hsl(${180 + ((p.number * 37) % 30) * 3.6} 38% 38%)` }}>
    {src ? <img src={src} alt="" draggable={false} /> : <b style={{ fontSize: size * 0.36 }}>{initials(p)}</b>}
    {badge && <span class="num" style={{ minWidth: b, height: b, fontSize: b * 0.64, borderRadius: b * 0.26 }}>{p.number}</span>}
    {role && <span class="role" style={{ fontSize: Math.max(10, size * 0.14) }}>{role}</span>}
  </div>;
}
/** Fotografia a preencher o cartão, sem moldura. */
export function Portrait({ p, w, h }: { p: Player; w: number; h: number }) {
  const src = photo(p.photoID), hue = p.isGoalkeeper ? 34 : 180 + ((p.number * 37) % 30) * 3.6, sat = p.isGoalkeeper ? 62 : 34;
  return <div class="portrait" style={{ background: `linear-gradient(165deg, hsl(${hue} ${sat}% 46%), hsl(${hue} ${sat + 6}% 24%))` }}>{src ? <img src={src} alt="" draggable={false} /> : <b style={{ fontSize: Math.min(w * 0.42, h * 0.4) }}>{initials(p)}</b>}</div>;
}
export function Tile({ p, on, onClick, role }: { p: Player; on?: boolean; onClick: () => void; role?: string }) {
  return <button class={`tile ${on === undefined ? '' : on ? 'on' : 'off'}`} onClick={onClick} aria-pressed={on} data-number={p.number}><Photo p={p} size={92} role={role} /><b>{displayName(p)}</b></button>;
}
export function QuartetFaces({ q, players, size = 40 }: { q: Quartet; players: Player[]; size?: number }) {
  return <span class="faces">{q.playerIDs.map((id) => { const p = players.find((x) => x.id === id); return p && <Photo key={id} p={p} size={size} />; })}</span>;
}

const PATHS: Record<string, string> = {
  gear: 'M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1', swap: 'M7 4L3 8l4 4M3 8h13M17 12l4 4-4 4M21 16H8', exit: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  back: 'M15 5l-7 7 7 7', undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12', list: 'M4 6h16M4 12h16M4 18h16', flag: 'M6 22V3h12l-3 5 3 5H6', chart: 'M5 20V10M12 20V4M19 20v-7', play: 'M7 4l13 8-13 8z', pause: 'M8 5v14M16 5v14', plus: 'M12 5v14M5 12h14',
  share: 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8', more: 'M5 12h.01M12 12h.01M19 12h.01', close: 'M6 6l12 12M18 6L6 18', edit: 'M4 20h4L20 8l-4-4L4 16z', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'
};
export const Icon = ({ n, s = 24 }: { n: string; s?: number }) => <svg width={s} height={s} viewBox={n === 'undo' ? '0 2 24 24' : '0 0 24 24'} fill={n === 'play' ? 'currentColor' : 'none'} stroke="currentColor" stroke-width={n === 'pause' || n === 'more' ? 4 : 2.4} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>;

export function Sheet({ title, onClose, children, action, wide }: { title: string; onClose: () => void; children: ComponentChildren; action?: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); ref.current?.focus(); return () => removeEventListener('keydown', k); }, []);
  return <div class="shade" onClick={(e) => e.target === e.currentTarget && onClose()}>
    <div class={`sheet ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
      <header><button class="btn ghost" onClick={onClose}>Fechar</button><h2>{title}</h2><span class="act">{action}</span></header>
      <div class="body">{children}</div>
    </div>
  </div>;
}
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div class="seg" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} class={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div>;
}
/** Minutos e segundos em listas (roda nativa no iPad). */
export function TimePick({ value, max, onChange }: { value: number; max: number; onChange: (ms: number) => void }) {
  const s = Math.min(Math.ceil(value / 1000), Math.ceil(max / 1000)), m = Math.floor(s / 60), r = s % 60, set = (a: number, b: number) => onChange(Math.min(max, (a * 60 + b) * 1000));
  return <span class="timepick"><select aria-label="Minutos" value={m} onChange={(e) => set(Number(e.currentTarget.value), r)}>{[...Array(Math.floor(max / 60000) + 1).keys()].map((i) => <option key={i} value={i}>{i}</option>)}</select><b>:</b>
    <select aria-label="Segundos" value={r} onChange={(e) => set(m, Number(e.currentTarget.value))}>{[...Array(60).keys()].map((i) => <option key={i} value={i}>{String(i).padStart(2, '0')}</option>)}</select></span>;
}
export function Dialogs() {
  const a = useApp(), d = a.dialog;
  if (a.notice) return <div class="shade top"><div class="alert" role="alertdialog" aria-label="Aviso"><p>{a.notice}</p><button class="btn main" onClick={() => { A.notice = undefined; refresh(); }}>OK</button></div></div>;
  return d ? <Prompt key={d.title} d={d} /> : null;
}
function Prompt({ d }: { d: Dialog }) {
  const [v, setV] = useState(d.input ?? ''), shut = () => { A.dialog = undefined; refresh(); };
  return <div class="shade top"><div class="alert" role="alertdialog" aria-label={d.title}><h2>{d.title}</h2>{d.text && <p>{d.text}</p>}
    {d.input !== undefined && <input class="field" value={v} onInput={(e) => setV(e.currentTarget.value)} autofocus aria-label={d.title} />}
    <div class="row"><button class="btn" onClick={shut}>Cancelar</button><button class={`btn ${d.danger ? 'danger' : 'main'}`} disabled={d.input !== undefined && !v.trim()} onClick={() => { shut(); d.run(v.trim()); }}>{d.ok}</button></div></div></div>;
}

/** Limites de tempo seguido em campo para as cores dos cartões. */
export function AlertSettings() {
  useApp();
  const steps = [...Array(40).keys()].map((i) => (i + 1) * 15), label = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, off = settings.red > 0 && settings.yellow >= settings.red;
  const pick = (t: string, k: 'yellow' | 'red') => <label class="f"><span class="keyed"><i class={k === 'yellow' ? 'warn' : 'late'} />{t}</span><select class="field" value={settings[k]} onChange={(e) => (settings[k] = Number(e.currentTarget.value))}><option value={0}>Nunca</option>{steps.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></label>;
  return <div class="alerts"><div class="grid2">{pick('Amarelo a partir de', 'yellow')}{pick('Vermelho a partir de', 'red')}</div>
    {off && <p class="warn">O vermelho começa antes do amarelo, por isso o amarelo não vai aparecer.</p>}
    <button class="check" role="switch" aria-checked={settings.alertGk} onClick={() => (settings.alertGk = !settings.alertGk)}><i />Aplicar também aos guarda-redes</button>
    <p class="soft">Conta o tempo seguido em campo desde a última entrada, com o relógio a andar.</p></div>;
}

/** Resumo dos gestos do ecrã de jogo. */
export function Help() {
  const rows: [string, string][] = [['Iniciar e parar', 'Toca no relógio ou no botão grande. Com teclado, usa a barra de espaço.'], ['Terminar', 'Por baixo da pausa, Fim parte / jogo. Escolhes depois qual dos dois.'], ['Substituir', 'Arrasta quem entra para cima de quem sai. Também podes tocar num e depois no outro.'],
    ['Trocar vários', 'Toca em Múltipla, no canto inferior direito, escolhe quem sai e quem entra e confirma no mesmo sítio. Podes preparar a troca antes de acontecer.'], ['Guarda-redes avançado', 'Arrasta um jogador para o lugar da baliza: passa logo a guarda-redes avançado. Quando o guarda-redes volta, ocupa sozinho a baliza.'],
    ['Enganei-me', 'Toca em Anular. Para trocas mais antigas, abre Opções > Corrigir registos e toca na linha.'], ['Acertar o tempo', 'Toca em ±, ao lado do relógio.'], ['Golos, faltas e descontos', 'Um toque na faixa por baixo do relógio. Nos golos nossos, escolhe depois quem marcou. Golos e descontos param o relógio.'], ['Expulsão', 'Toca em Expulsão, na equipa certa, ou no jogador em campo. Os 2 minutos contam só com o relógio a andar. Se quem tem mais jogadores marcar, a app avisa que já pode entrar um.'],
    ['Quartetos', 'Toca num quarteto para o pôr em campo de uma vez. Guardar quarteto cria um quarteto com quem está a jogar.'], ['Lado do campo', 'Vira sozinho na 2.ª parte. Para mudar à mão, Opções > Virar o campo.'], ['Antes do jogo', 'Nas definições do dispositivo, põe o bloqueio automático em Nunca e ativa um modo de concentração.']];
  return <dl class="help">{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>;
}
