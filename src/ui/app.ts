import { useEffect, useReducer } from 'preact/hooks';
import type { Id, Match, Team } from '../core/types';
import type { MatchState, Phase } from '../core/state';
import { replay } from '../core/state';
import { DeviceClock, MatchSession } from '../core/session';
import { demoMatch, demoPlay, demoTeam } from '../core/demo';
import * as db from '../db';

export interface Summary { match: Match; phase: Phase; started: boolean; damaged: boolean }
export type Route = { v: 'home' | 'teams' | 'matches' | 'settings' } | { v: 'team'; id: Id } | { v: 'setup' } | { v: 'game' | 'report'; id: Id };
export interface Dialog { title: string; text?: string; ok: string; danger?: boolean; input?: string; run: (value: string) => void }

export const deviceClock = new DeviceClock();
export const A = {
  route: { v: 'home' } as Route, teams: [] as Team[], matches: [] as Summary[], session: undefined as MatchSession | undefined,
  dialog: undefined as Dialog | undefined, notice: undefined as string | undefined, update: undefined as (() => void) | undefined, ready: false, persisted: false
};
const subs = new Set<() => void>();
export const refresh = () => subs.forEach((f) => f());
export function useApp() { const [, f] = useReducer((n: number) => n + 1, 0); useEffect(() => { const g = () => f(0); subs.add(g); return () => { subs.delete(g); }; }, []); return A; }
export function useSession(s: MatchSession) { const [, f] = useReducer((n: number) => n + 1, 0); useEffect(() => s.subscribe(() => f(0)), [s]); return s.state; }

export const ask = (d: Dialog) => { A.dialog = d; refresh(); };
export const notify = (t: string) => { A.notice = t; refresh(); };
export const go = (r: Route) => { A.route = r; refresh(); scrollTo(0, 0); };
export async function attempt(f: () => unknown | Promise<unknown>): Promise<boolean> {
  try { await f(); return true; } catch (e) { notify((e as Error)?.message || 'Não foi possível concluir. Verifica o espaço livre.'); return false; }
}
export async function reload(): Promise<void> {
  A.teams = (await db.loadTeams()).sort((a, b) => a.name.localeCompare(b.name));
  A.matches = await Promise.all((await db.loadMatches()).map(async (match): Promise<Summary> => {
    try { const e = await db.loadEvents(match.id); return { match, phase: replay(match, e).phase, started: e.length > 0, damaged: false }; }
    catch { return { match, phase: 'ready', started: false, damaged: true }; }
  }));
  refresh();
}
export async function openMatch(id: Id, v: 'game' | 'report'): Promise<void> {
  await attempt(async () => {
    const m = (await db.loadMatches()).find((x) => x.id === id);
    if (!m) throw new Error('Jogo não encontrado.');
    A.session = new MatchSession(m, await db.loadEvents(id), db.loadCheckpoint(id), db.store, deviceClock);
    try { v === 'game' ? localStorage.setItem('fep:open', id) : localStorage.removeItem('fep:open'); } catch { /* opcional */ }
    go({ v, id });
  });
}
export async function closeMatch(): Promise<void> { A.session?.saveCheckpoint(); try { localStorage.removeItem('fep:open'); } catch { /* opcional */ } A.session = undefined; go({ v: 'home' }); await reload(); }
export async function installDemo(): Promise<void> {
  const t = demoTeam(), a = demoMatch(t, Date.now(), 'Adversário Fictício'), b = demoMatch(t, Date.now() - 86_400_000, 'Adversário Simulado');
  await db.saveTeam(t); await db.saveMatch(a); await db.saveMatch(b);
  await db.store.append(demoPlay(b).events, b.id);
  await reload();
}

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
export const settings = {
  get theme(): string { return get('fep:theme') ?? 'dark'; },
  set theme(v: string) { set('fep:theme', v); applyTheme(); refresh(); },
  /** Jogos terminados já incluídos numa cópia de segurança. */
  get saved(): string[] { try { return JSON.parse(get('fep:saved') ?? '[]'); } catch { return []; } },
  set saved(v: string[]) { set('fep:saved', JSON.stringify(v)); refresh(); },
  /** Segundos em campo sem sair a partir dos quais o cartão fica amarelo ou vermelho; 0 desliga. */
  get yellow(): number { return Number(get('fep:yellow') ?? 120); },
  set yellow(v: number) { set('fep:yellow', String(v)); refresh(); },
  get red(): number { return Number(get('fep:red') ?? 180); },
  set red(v: number) { set('fep:red', String(v)); refresh(); },
  /** Os guarda-redes de raiz só mudam de cor se isto estiver ligado. */
  get alertGk(): boolean { return get('fep:alertgk') === '1'; },
  set alertGk(v: boolean) { set('fep:alertgk', v ? '1' : '0'); refresh(); }
};
/** Cor do cartão para uma rotação, em milissegundos. */
export function tone(rotation: number, yellow = settings.yellow, red = settings.red): '' | 'warn' | 'late' {
  if (red && rotation >= red * 1000) return 'late';
  return yellow && rotation >= yellow * 1000 ? 'warn' : '';
}
export function applyTheme() {
  const light = settings.theme === 'light' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#EDF0F3' : '#0E141B');
}
export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const isApple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const live = (s: MatchState, e: number) => (s.phase === 'inPeriod' ? e : 0);
