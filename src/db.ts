import { Checkpoint, Id, Match, MatchEvent, Player, Team, uid } from './core/types';
import type { MatchStore } from './core/session';

/**
 * Gravação local. Cada evento fica primeiro no localStorage (escrita imediata) e depois no IndexedDB;
 * se a app for fechada entre os dois, ao abrir o jogo os eventos em falta são recuperados.
 */
let db: Promise<IDBDatabase> | undefined;
const open = () => (db ??= new Promise((ok, no) => {
  const r = indexedDB.open('fep-rotation', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('teams', { keyPath: 'id' });
    r.result.createObjectStore('matches', { keyPath: 'id' });
    r.result.createObjectStore('photos', { keyPath: 'id' });
    r.result.createObjectStore('events', { keyPath: ['matchID', 'seq'] });
  };
  r.onsuccess = () => { r.result.onclose = () => { db = undefined; }; ok(r.result); };
  r.onerror = () => { db = undefined; no(r.error); };
}));

async function tx<T>(stores: string[], mode: IDBTransactionMode, f: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(stores, mode, { durability: 'strict' } as IDBTransactionOptions), r = f(t);
    t.oncomplete = () => ok(r ? r.result : (undefined as T));
    t.onerror = t.onabort = () => no(t.error);
  });
}
const all = <T,>(s: string) => tx<T[]>([s], 'readonly', (t) => t.objectStore(s).getAll());
const put = (s: string, v: unknown) => tx([s], 'readwrite', (t) => { t.objectStore(s).put(v); });
const range = (id: Id) => IDBKeyRange.bound([id, 0], [id, Infinity]);

const journalKey = (id: Id) => `fep:journal:${id}`, checkKey = (id: Id) => `fep:check:${id}`;
const read = <T,>(k: string): T | undefined => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : undefined; } catch { return undefined; } };
const write = (k: string, v: unknown): void => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* o IndexedDB continua a ser a gravação principal */ } };

const drop = (k: string): void => { try { localStorage.removeItem(k); } catch { /* sem armazenamento */ } };

export const store: MatchStore = {
  append(events, id) {
    write(journalKey(id), events);
    return tx(['events'], 'readwrite', (t) => { for (const e of events) t.objectStore('events').put({ ...e, matchID: id }); })
      .then(() => {
        const left = (read<MatchEvent[]>(journalKey(id)) ?? []).filter((e) => !events.some((x) => x.id === e.id));
        left.length ? write(journalKey(id), left) : drop(journalKey(id));
      });
  },
  checkpoint(c, id) { write(checkKey(id), c); }
};

export const loadTeams = () => all<Team>('teams');
export const saveTeam = (t: Team) => put('teams', t);
export const deleteTeam = (id: Id) => tx(['teams'], 'readwrite', (t) => { t.objectStore('teams').delete(id); });
export const loadMatches = async () => (await all<Match>('matches')).sort((a, b) => b.date - a.date);
export const saveMatch = (m: Match) => put('matches', m);
export async function loadEvents(id: Id): Promise<MatchEvent[]> {
  const saved = (await tx<any[]>(['events'], 'readonly', (t) => t.objectStore('events').getAll(range(id)))).map(({ matchID: _, ...e }) => e as MatchEvent);
  const pending = (read<MatchEvent[]>(journalKey(id)) ?? []).filter((e) => !saved.some((x) => x.id === e.id));
  if (pending.length) await store.append(pending, id);
  return [...saved, ...pending].sort((a, b) => a.seq - b.seq);
}
export const loadCheckpoint = (id: Id) => read<Checkpoint>(checkKey(id));
export async function deleteMatch(id: Id): Promise<void> {
  await tx(['matches', 'events'], 'readwrite', (t) => { t.objectStore('matches').delete(id); t.objectStore('events').delete(range(id)); });
  drop(journalKey(id)); drop(checkKey(id));
}

// Fotografias: guardadas como texto (data URL), que o Safari preserva sem problemas.
const photos = new Map<Id, string>();
export async function loadPhotos(): Promise<void> { for (const p of await all<{ id: Id; data: string }>('photos')) photos.set(p.id, p.data); }
export const photo = (id?: Id) => (id ? photos.get(id) : undefined);
export async function savePhoto(data: string): Promise<Id> { const id = uid(); await put('photos', { id, data }); photos.set(id, data); return id; }
export async function cleanPhotos(): Promise<void> {
  const people: Player[] = [...(await loadTeams()).flatMap((t) => t.players), ...(await loadMatches()).flatMap((m) => m.players)], used = new Set(people.map((p) => p.photoID));
  for (const id of [...photos.keys()]) if (!used.has(id)) { await tx(['photos'], 'readwrite', (t) => { t.objectStore('photos').delete(id); }); photos.delete(id); }
}

// Cópia de segurança
export async function backup(): Promise<string> {
  const matches = await loadMatches(), events: Record<Id, MatchEvent[]> = {};
  for (const m of matches) events[m.id] = await loadEvents(m.id);
  return JSON.stringify({ format: 'fep-rotation-backup', version: 1, date: new Date().toISOString(), teams: await loadTeams(), matches, events, photos: [...photos].map(([id, data]) => ({ id, data })) });
}
/** Junta a cópia aos dados existentes; itens com o mesmo identificador são substituídos pelos da cópia. */
export async function restore(text: string): Promise<{ teams: number; matches: number }> {
  let d: any;
  try { d = JSON.parse(text); } catch { throw new Error('O ficheiro não é uma cópia de segurança válida.'); }
  if (d?.format !== 'fep-rotation-backup' || !Array.isArray(d.teams) || !Array.isArray(d.matches) || !Array.isArray(d.photos)) throw new Error('O ficheiro não é uma cópia de segurança da FEP Rotation.');
  if (!d.photos.every((p: any) => typeof p.data === 'string' && p.data.startsWith('data:image/'))) throw new Error('A cópia tem fotografias inválidas.');
  await tx(['teams', 'matches', 'photos', 'events'], 'readwrite', (t) => {
    for (const x of d.teams) t.objectStore('teams').put(x);
    for (const x of d.photos) t.objectStore('photos').put(x);
    for (const m of d.matches) {
      t.objectStore('matches').put(m);
      t.objectStore('events').delete(range(m.id));
      for (const e of d.events?.[m.id] ?? []) t.objectStore('events').put({ ...e, matchID: m.id });
    }
  });
  for (const m of d.matches) { drop(journalKey(m.id)); drop(checkKey(m.id)); }
  for (const p of d.photos) photos.set(p.id, p.data);
  return { teams: d.teams.length, matches: d.matches.length };
}
