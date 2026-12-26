/** Tempo em milissegundos inteiros: as somas são exatas. */
export type Ms = number;
export type Id = string;

export type Position = 'goalkeeper' | 'fixo' | 'ala' | 'pivo' | 'universal';
export const POSITIONS: Record<Position, string> = { goalkeeper: 'Guarda-redes', fixo: 'Fixo', ala: 'Ala', pivo: 'Pivô', universal: 'Universal' };

export interface Player { id: Id; fullName: string; shortName: string; number: number; photoID?: Id; position: Position; isGoalkeeper: boolean }
export interface Quartet { id: Id; name: string; playerIDs: Id[] }
export interface Team { id: Id; name: string; players: Player[]; quartets: Quartet[] }
export interface Point { x: number; y: number }

export type FormationKey = 'diamond' | 'threeOne' | 'square' | 'line' | 'flying';
const P = (...v: number[][]): Point[] => v.map(([x, y]) => ({ x, y }));
/** Coordenadas 0...1 com a baliza própria à esquerda. */
export const FORMATIONS: Record<FormationKey, { label: string; points: Point[] }> = {
  diamond: { label: '1-2-1', points: P([0.1, 0.5], [0.34, 0.5], [0.6, 0.2], [0.6, 0.8], [0.87, 0.5]) },
  threeOne: { label: '3-1', points: P([0.1, 0.5], [0.32, 0.5], [0.48, 0.2], [0.48, 0.8], [0.82, 0.5]) },
  square: { label: '2-2', points: P([0.1, 0.5], [0.38, 0.23], [0.38, 0.77], [0.76, 0.23], [0.76, 0.77]) },
  line: { label: '4-0', points: P([0.1, 0.5], [0.36, 0.2], [0.36, 0.8], [0.62, 0.2], [0.62, 0.8]) },
  flying: { label: 'GR avançado', points: P([0.36, 0.5], [0.56, 0.18], [0.56, 0.82], [0.86, 0.2], [0.86, 0.8]) }
};

export interface Match {
  id: Id; teamID: Id; teamName: string; opponent: string; competition: string; label: string; date: number;
  /** Convocatória: cópia dos jogadores no momento do jogo. */
  players: Player[]; starters: Id[]; periodLengths: Ms[]; formation: FormationKey; quartets: Quartet[];
}

export interface Swap { out: Id; in: Id }
/** Alteração atómica do cinco em campo. */
export interface Change {
  swaps: Swap[]; removed: Id[]; added: Id[]; expelled: boolean; flyingGoalkeeper?: boolean;
  /** Suplentes expulsos: não voltam a entrar, mas a equipa não fica reduzida. */
  banned?: Id[];
  /** Jogador de campo que passa a ocupar a baliza depois de o guarda-redes ser expulso. */
  keeper?: Id;
}
export const change = (c: Partial<Change>): Change => ({ swaps: [], removed: [], added: [], expelled: false, ...c });

export type Side = 'us' | 'them';
/** `expulsion` só existe para o adversário; as nossas são alterações do cinco, com `expelled`. */
export type MarkKind = 'goal' | 'foul' | 'timeout' | 'expulsion';
export interface MarkData { mark: MarkKind; team: Side; playerID?: Id; ownGoal?: boolean }

/** Com menos jogadores, o jogo não pode continuar (Lei 3). */
export const PLAYERS_MIN = 3;

export type Mode = 'counted' | 'visual';
export type Kind =
  | { t: 'periodStarted' } | { t: 'start' } | { t: 'pause' }
  | { t: 'correct'; mode: Mode; delta: Ms; before: Ms; after: Ms; moved: { id: Id; from: Ms; to: Ms }[] }
  | { t: 'recover'; confirmed: Ms; estimated: Ms; chosen: Ms; gap: number; resumed: boolean }
  | { t: 'lineup'; period: number; at: Ms; change: Change; inserted: boolean; preMatch: boolean }
  | { t: 'edit'; target: Id; change: Change; at: Ms }
  | { t: 'mark'; period: number; at: Ms; data: MarkData; inserted: boolean; paused: boolean }
  | { t: 'markEdit'; target: Id; at: Ms; data: MarkData }
  | { t: 'void'; target: Id }
  | { t: 'layout'; order: (Id | null)[]; points: Point[] }
  | { t: 'periodEnded' } | { t: 'periodAdded'; length: Ms } | { t: 'matchEnded' };

/** Registo imutável: corrigir ou anular acrescenta eventos, nunca apaga. */
export interface MatchEvent { id: Id; seq: number; wall: number; period: number; elapsed: Ms; remaining: Ms; k: Kind }

export type Category = 'standard' | 'flyingGoalkeeper' | 'inferiority' | 'other';
export const CATEGORIES: Record<Category, string> = {
  standard: '5x5 com guarda-redes', flyingGoalkeeper: 'Guarda-redes avançado', inferiority: 'Inferioridade numérica', other: 'Outra situação'
};

export interface Stint { playerID: Id; period: number; start: Ms; end: Ms; order: number; entry?: Id; exit?: Id; open: boolean }
export interface LineupStint { period: number; start: Ms; end: Ms; ids: Id[]; goalkeeper?: Id; flying?: Id; category: Category; open: boolean }
export interface Checkpoint { seq: number; period: number; elapsed: Ms; wall: number }

export class MatchError extends Error { constructor(message: string, public affected?: Id[]) { super(message); } }

export const uid = (): Id => crypto.randomUUID().toUpperCase();
export const displayName = (p: Player): string => p.shortName.trim() || p.fullName.trim() || `N.º ${p.number}`;
export const initials = (p: Player): string => displayName(p).split(/\s+/).slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase();
export const byNumber = (a: Player, b: Player) => a.number - b.number || displayName(a).localeCompare(displayName(b));
export const dur = (s: { start: Ms; end: Ms }): Ms => s.end - s.start;
export const sum = <T,>(a: Iterable<T>, f: (x: T) => number): number => { let t = 0; for (const x of a) t += f(x); return t; };

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
/** Relógio decrescente: arredonda para cima. */
export const countdown = (r: Ms): string => mmss(Math.ceil(Math.max(0, r) / 1000));
/** Tempo acumulado: arredonda para baixo. */
export const clock = (e: Ms): string => mmss(Math.floor(Math.max(0, e) / 1000));
