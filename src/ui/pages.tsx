import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { FORMATIONS, FormationKey, Id, Match, POSITIONS, Player, Position, Quartet, Team, byNumber, displayName, uid } from '../core/types';
import * as db from '../db';
import { share } from '../share';
import { Summary, ask, attempt, go, installDemo, installed, isApple, notify, openMatch, refresh, reload, settings, useApp } from './app';
import { AlertSettings, Help, Icon, Photo, QuartetFaces, Seg, Sheet, Tile } from './parts';
import { CourtSVG } from './game';
import { ImportButton } from './import';

const when = (d: number) => new Date(d).toLocaleString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function MatchRow({ s }: { s: Summary }) {
  const m = s.match, busy = s.started && s.phase !== 'finished', label = s.damaged ? 'Registo danificado' : s.phase === 'finished' ? 'Terminado' : s.started ? 'A decorrer' : 'Por iniciar';
  return <div class="rowcard"><button class="open" disabled={s.damaged} onClick={() => openMatch(m.id, s.phase === 'finished' ? 'report' : 'game')}>
    <span><b>{m.teamName} - {m.opponent}</b><small>{[m.competition, m.label, when(m.date)].filter(Boolean).join(', ')}</small></span><em class={busy ? 'live' : ''}>{label}</em></button>
    <button class="btn ghost" aria-label={`Apagar ${m.teamName} - ${m.opponent}`} onClick={() => ask({ title: 'Apagar este jogo?', text: 'O registo, os tempos e as substituições são eliminados deste dispositivo. Não é possível recuperar.', ok: 'Apagar', danger: true, run: () => attempt(async () => { await db.deleteMatch(m.id); await db.cleanPhotos(); await reload(); }) })}><Icon n="trash" s={20} /></button></div>;
}

export function InstallHint() {
  if (installed()) return null;
  if (/claude/.test(location.hostname)) return <div class="hint"><b>Versão de experiência</b><p>Serve só para veres e testares a app. Aqui não dá para exportar nem usar sem Internet, e não deves guardar equipas reais.</p></div>;
  return <div class="hint"><b>Instala a app antes de criares equipas</b>
    <p>{isApple ? <>No Safari, toca em <b>Partilhar</b> e depois em <b>Adicionar ao ecrã principal</b>. Abre-a pelo novo ícone: o que criares aqui no Safari não passa para a app instalada.</> : <>No menu do navegador, escolhe <b>Instalar app</b> ou <b>Adicionar ao ecrã principal</b>.</>}</p></div>;
}

export function Home() {
  const a = useApp(), now = a.matches.filter((m) => m.started && m.phase !== 'finished'), next = a.matches.filter((m) => !m.started && !m.damaged), done = a.matches.filter((m) => m.phase === 'finished').slice(0, 4);
  const unsaved = a.matches.filter((m) => m.phase === 'finished' && m.match.competition !== 'Jogo de demonstração' && !settings.saved.includes(m.match.id)).length;
  const group = (t: string, l: Summary[]) => l.length > 0 && <section><h2>{t}</h2>{l.map((s) => <MatchRow key={s.match.id} s={s} />)}</section>;
  return <main class="page"><h1>FEP Rotation</h1><InstallHint />
    {a.update && <div class="hint"><b>Há uma versão nova</b><p>Os teus dados mantêm-se.</p><button class="btn main" onClick={a.update}>Atualizar agora</button></div>}
    {unsaved > 0 && <div class="hint"><b>{unsaved === 1 ? 'Há 1 jogo sem cópia de segurança' : `Há ${unsaved} jogos sem cópia de segurança`}</b><p>Se a app for apagada, perdem-se.</p><button class="btn" onClick={() => go({ v: 'settings' })}>Guardar cópia</button></div>}
    {a.teams.length > 0 ? <button class="btn main huge" onClick={() => go({ v: 'setup' })}><Icon n="plus" /> Novo jogo</button>
      : <section class="empty"><p>Começa por criar uma equipa com os jogadores e as fotografias.</p><div class="row"><button class="btn main" onClick={() => go({ v: 'teams' })}>Criar equipa</button><button class="btn" onClick={() => attempt(installDemo)}>Experimentar com dados fictícios</button></div></section>}
    {group('A decorrer', now)}{group('Por iniciar', next)}{group('Últimos jogos', done)}</main>;
}
export function Matches() {
  const a = useApp();
  return <main class="page"><h1>Jogos</h1>{a.matches.length ? a.matches.map((s) => <MatchRow key={s.match.id} s={s} />) : <p class="soft">Os jogos criados aparecem aqui.</p>}</main>;
}

export function Teams() {
  const a = useApp();
  return <main class="page"><header class="head"><h1>Equipas</h1><ImportButton /><button class="btn main" onClick={() => ask({ title: 'Nova equipa', ok: 'Criar', input: '', run: (name) => attempt(async () => { const t: Team = { id: uid(), name, players: [], quartets: [] }; await db.saveTeam(t); await reload(); go({ v: 'team', id: t.id }); }) })}><Icon n="plus" s={20} /> Nova equipa</button></header>
    {a.teams.length ? a.teams.map((t) => <div class="rowcard" key={t.id}><button class="open" onClick={() => go({ v: 'team', id: t.id })}><span><b>{t.name}</b><small>{t.players.length} jogadores</small></span></button>
      <button class="btn ghost" aria-label={`Apagar ${t.name}`} onClick={() => ask({ title: `Apagar ${t.name}?`, text: 'Os jogos já registados mantêm os seus dados.', ok: 'Apagar', danger: true, run: () => attempt(async () => { await db.deleteTeam(t.id); await db.cleanPhotos(); await reload(); }) })}><Icon n="trash" s={20} /></button></div>)
      : <p class="soft">Cria, por exemplo, Portugal Sub-19 ou Portugal Sub-17.</p>}</main>;
}

export function TeamPage({ id }: { id: Id }) {
  const a = useApp(), t = a.teams.find((x) => x.id === id), [player, setPlayer] = useState<Player>(), [quartet, setQuartet] = useState<Quartet>();
  if (!t) return null;
  const save = (n: Team) => attempt(async () => { await db.saveTeam(n); await reload(); });
  const used = new Set(t.players.map((p) => p.number)), next = [...Array(99).keys()].map((i) => i + 1).find((n) => !used.has(n)) ?? 0, repeated = [...used].filter((n) => t.players.filter((p) => p.number === n).length > 1);
  return <main class="page"><header class="head"><button class="btn ghost" aria-label="Voltar" onClick={() => go({ v: 'teams' })}><Icon n="back" /></button><h1>{t.name}</h1><ImportButton into={t} /><button class="btn" onClick={() => ask({ title: 'Nome da equipa', ok: 'Guardar', input: t.name, run: (name) => save({ ...t, name }) })}>Mudar nome</button></header>
    {repeated.length > 0 && <p class="warn">Números repetidos: {repeated.join(', ')}</p>}
    <div class="tiles">{[...t.players].sort(byNumber).map((p) => <Tile key={p.id} p={p} onClick={() => setPlayer(p)} />)}
      <button class="tile add" aria-label="Novo jogador" onClick={() => setPlayer({ id: uid(), fullName: '', shortName: '', number: next, position: 'ala', isGoalkeeper: false })}><Icon n="plus" s={40} /><b>Novo</b></button></div>
    <header class="head"><h2>Quartetos guardados</h2><button class="btn" disabled={t.players.filter((p) => !p.isGoalkeeper).length < 4} onClick={() => setQuartet({ id: uid(), name: `Quarteto ${t.quartets.length + 1}`, playerIDs: [] })}><Icon n="plus" s={20} /> Novo quarteto</button></header>
    {t.quartets.map((q) => <button key={q.id} class="rowcard quartet" onClick={() => setQuartet(q)}><b>{q.name}</b><QuartetFaces q={q} players={t.players} size={48} /></button>)}
    {player && <PlayerEditor t={t} p={player} save={save} close={() => setPlayer(undefined)} />}
    {quartet && <QuartetEditor t={t} q={quartet} save={save} close={() => setQuartet(undefined)} />}</main>;
}

function QuartetEditor({ t, q, save, close }: { t: Team; q: Quartet; save: (t: Team) => Promise<boolean>; close: () => void }) {
  const [name, setName] = useState(q.name), [ids, setIds] = useState(q.playerIDs), old = t.quartets.some((x) => x.id === q.id);
  const done = async (list: Quartet[]) => { if (await save({ ...t, quartets: list })) close(); };
  return <Sheet title={`${ids.length} de 4 jogadores`} onClose={close} wide action={<button class="btn main" disabled={ids.length !== 4 || !name.trim()} onClick={() => { const n = { ...q, name: name.trim(), playerIDs: ids }; void done(old ? t.quartets.map((x) => (x.id === q.id ? n : x)) : [...t.quartets, n]); }}>Guardar</button>}>
    <label class="f">Nome<input class="field" value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>
    <div class="tiles">{t.players.filter((p) => !p.isGoalkeeper).sort(byNumber).map((p) => <Tile key={p.id} p={p} on={ids.includes(p.id)} onClick={() => setIds(ids.includes(p.id) ? ids.filter((i) => i !== p.id) : ids.length < 4 ? [...ids, p.id] : ids)} />)}</div>
    {old && <button class="btn danger" onClick={() => void done(t.quartets.filter((x) => x.id !== q.id))}>Apagar quarteto</button>}</Sheet>;
}

function PlayerEditor({ t, p: start, save, close }: { t: Team; p: Player; save: (t: Team) => Promise<boolean>; close: () => void }) {
  const [p, set] = useState(start), [num, setNum] = useState(String(start.number)), [crop, setCrop] = useState<string>(), old = t.players.some((x) => x.id === p.id), n = /^\d{1,2}$/.test(num.trim()) ? Number(num) : undefined;
  const clash = t.players.find((x) => x.id !== p.id && x.number === n), ok = n !== undefined && (p.fullName.trim() || p.shortName.trim());
  const pick = (e: Event) => {
    const i = e.currentTarget as HTMLInputElement, f = i.files?.[0];
    i.value = '';
    if (f) setCrop(URL.createObjectURL(f));
  };
  const store = async () => {
    const q = { ...p, number: n!, fullName: p.fullName.trim(), shortName: p.shortName.trim() || p.fullName.trim().split(/\s+/).pop()! };
    if (await save({ ...t, players: old ? t.players.map((x) => (x.id === q.id ? q : x)) : [...t.players, q] })) close();
  };
  return <Sheet title={old ? displayName(start) : 'Novo jogador'} onClose={close} action={<button class="btn main" disabled={!ok} onClick={store}>Guardar</button>}>
    <div class="photoedit"><Photo p={{ ...p, number: n ?? p.number, shortName: p.shortName || p.fullName }} size={140} /><div>
      <label class="btn main">{p.photoID ? 'Mudar fotografia' : 'Juntar fotografia'}<input type="file" accept="image/*" onChange={pick} /></label>
      {p.photoID && <button class="btn" onClick={() => set({ ...p, photoID: undefined })}>Retirar fotografia</button>}
      <small class="soft">Podes escolher da fototeca, tirar com a câmara ou usar um ficheiro.</small></div></div>
    <label class="f">Nome completo<input class="field" autocapitalize="words" value={p.fullName} onInput={(e) => set({ ...p, fullName: e.currentTarget.value })} /></label>
    <label class="f">Nome curto (aparece no cartão)<input class="field" value={p.shortName} onInput={(e) => set({ ...p, shortName: e.currentTarget.value })} /></label>
    <label class="f">Número<input class="field" inputMode="numeric" value={num} onInput={(e) => setNum(e.currentTarget.value)} /></label>
    {n === undefined && <p class="warn">Escreve um número de 0 a 99.</p>}{clash && <p class="warn">O n.º {clash.number} já é de {displayName(clash)}.</p>}
    <label class="f">Posição<select class="field" value={p.position} onChange={(e) => { const position = e.currentTarget.value as Position; set({ ...p, position, isGoalkeeper: position === 'goalkeeper' }); }}>{Object.entries(POSITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    {old && <button class="btn danger" onClick={() => ask({ title: `Apagar ${displayName(start)}?`, text: 'Os jogos já registados mantêm os seus dados.', ok: 'Apagar', danger: true, run: async () => { if (await save({ ...t, players: t.players.filter((x) => x.id !== p.id), quartets: t.quartets.filter((q) => !q.playerIDs.includes(p.id)) })) close(); } })}>Apagar jogador</button>}
    {crop && <Crop src={crop} close={() => { URL.revokeObjectURL(crop); setCrop(undefined); }} done={(d) => attempt(async () => { set({ ...p, photoID: await db.savePhoto(d) }); })} />}</Sheet>;
}

/** Recorte quadrado: arrastar, afastar dois dedos ou usar o cursor. */
function Crop({ src, close, done }: { src: string; close: () => void; done: (d: string) => Promise<boolean> }) {
  const side = Math.min(360, innerWidth - 60, innerHeight - 260), img = useRef<HTMLImageElement>(null), [size, setSize] = useState<{ w: number; h: number }>(), [v, setV] = useState({ z: 1, x: 0, y: 0 }), touches = useRef(new Map<number, { x: number; y: number }>());
  const cover = size ? Math.max(side / size.w, side / size.h) : 1;
  const clamp = (z: number, x: number, y: number) => { const k = cover * z, mx = Math.max(0, (size!.w * k - side) / 2), my = Math.max(0, (size!.h * k - side) / 2); return { z, x: Math.min(Math.max(x, -mx), mx), y: Math.min(Math.max(y, -my), my) }; };
  const move = (e: PointerEvent) => {
    const m = touches.current, prev = m.get(e.pointerId);
    if (!prev || !size) return;
    const other = [...m].find(([i]) => i !== e.pointerId)?.[1], now = { x: e.clientX, y: e.clientY };
    if (other) { const r = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(prev.x - other.x, prev.y - other.y)); setV((o) => { const z = Math.min(6, Math.max(1, o.z * r)); return clamp(z, (o.x * z) / o.z, (o.y * z) / o.z); }); }
    else setV((o) => clamp(o.z, o.x + now.x - prev.x, o.y + now.y - prev.y));
    m.set(e.pointerId, now);
  };
  const up = (e: PointerEvent) => touches.current.delete(e.pointerId);
  const finish = async () => {
    const k = cover * v.z, s = side / k, c = document.createElement('canvas'); c.width = c.height = 480;
    const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high';
    g.drawImage(img.current!, size!.w / 2 - v.x / k - s / 2, size!.h / 2 - v.y / k - s / 2, s, s, 0, 0, 480, 480);
    if (await done(c.toDataURL('image/jpeg', 0.86))) close();
  };
  return <Sheet title="Ajustar rosto" onClose={close} action={<button class="btn main" disabled={!size} onClick={finish}>Usar</button>}>
    <div class="crop" style={{ width: side, height: side }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <img ref={img} src={src} alt="" draggable={false} onLoad={(e) => { const i = e.currentTarget, w = i.naturalWidth, h = i.naturalHeight, k = Math.max(side / w, side / h); setSize({ w, h }); setV({ z: 1, x: 0, y: Math.max(0, (h * k - side) / 2) * 0.6 }); }} onError={() => { notify('Essa imagem não pode ser lida.'); close(); }}
        style={size ? { width: size.w * cover * v.z, height: size.h * cover * v.z, transform: `translate(-50%,-50%) translate(${v.x}px,${v.y}px)` } : { opacity: 0 }} /></div>
    <label class="f">Ampliar<input type="range" min="1" max="6" step="0.02" value={v.z} disabled={!size} onInput={(e) => { const z = Number(e.currentTarget.value); setV((o) => clamp(z, (o.x * z) / o.z, (o.y * z) / o.z)); }} /></label><p class="soft">Arrasta para centrar o rosto.</p></Sheet>;
}

export function Setup() {
  const a = useApp(), [step, setStep] = useState(0), [teamID, setTeam] = useState(a.teams[0]?.id), t = a.teams.find((x) => x.id === teamID);
  const [f, setF] = useState({ opponent: '', competition: '', label: '', minutes: 20, periods: 2, date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) });
  const none = [null, null, null, null, null] as (Id | null)[];
  /** Convocatória, cinco e duração do último jogo da equipa, só com quem ainda lá está. */
  const last = (id?: Id) => {
    const x = a.teams.find((q) => q.id === id), m = a.matches.find((q) => q.match.teamID === id)?.match, has = (i: Id) => !!x?.players.some((p) => p.id === i);
    const c = m ? m.players.map((p) => p.id).filter(has) : [];
    return m && c.length >= 5 ? { m, called: c, five: m.starters.map((i) => (has(i) ? i : null)) } : { m: undefined, called: x?.players.map((p) => p.id) ?? [], five: none };
  };
  const [from, setFrom] = useState(() => last(teamID)), [called, setCalled] = useState<Id[]>(from.called), [five, setFive] = useState<(Id | null)[]>(from.five), [form, setForm] = useState<FormationKey>(from.m?.formation ?? 'diamond');
  const list = useMemo(() => [...(t?.players ?? [])].sort(byNumber), [t]), roster = list.filter((p) => called.includes(p.id)), get = (i: Id | null) => roster.find((p) => p.id === i);
  const choose = (id: Id) => { const n = last(id); setTeam(id); setFrom(n); setCalled(n.called); setFive(n.five); setForm(n.m?.formation ?? 'diamond'); };
  const same = from.m && <p class="soft">Igual ao último jogo ({from.m.opponent}). Muda o que for preciso.</p>;
  const ok = [!!t && f.opponent.trim() !== '' && !Number.isNaN(Date.parse(f.date)), called.length >= 5, five.every(Boolean)][step];
  const place = (p: Player) => { const n = [...five], i = p.isGoalkeeper && !n[0] ? 0 : [1, 2, 3, 4, 0].find((k) => !n[k]); if (i !== undefined) { n[i] = p.id; setFive(n); } };
  const next = () => {
    if (step < 2) return setStep(step + 1);
    const m: Match = { id: uid(), teamID: t!.id, teamName: t!.name, opponent: f.opponent.trim(), competition: f.competition.trim(), label: f.label.trim(), date: Date.parse(f.date), players: roster, starters: five as Id[],
      periodLengths: Array(f.periods).fill(f.minutes * 60000), formation: form, quartets: t!.quartets.filter((q) => q.playerIDs.every((i) => called.includes(i))) };
    return attempt(async () => { await db.saveMatch(m); await openMatch(m.id, 'game'); });
  };
  const txt = (k: 'opponent' | 'competition' | 'label', l: string) => <label class="f">{l}<input class="field" value={f[k]} onInput={(e) => setF({ ...f, [k]: e.currentTarget.value })} /></label>;
  const step1 = (k: 'minutes' | 'periods', l: string, max: number) => <div class="f stepper"><span>{l}</span><button class="btn" aria-label={`Menos: ${l}`} disabled={f[k] <= 1} onClick={() => setF({ ...f, [k]: f[k] - 1 })}>-</button><b>{f[k]}</b><button class="btn" aria-label={`Mais: ${l}`} disabled={f[k] >= max} onClick={() => setF({ ...f, [k]: f[k] + 1 })}>+</button></div>;
  return <main class="page"><header class="head"><button class="btn ghost" onClick={() => (step ? setStep(step - 1) : go({ v: 'home' }))}><Icon n="back" /> {step ? 'Anterior' : 'Cancelar'}</button><h1>{['Dados do jogo', 'Convocatória', 'Cinco inicial'][step]}</h1><button class="btn main" disabled={!ok} onClick={next}>{step === 2 ? 'Abrir jogo' : 'Seguinte'}</button></header>
    {step === 0 && <div class="form"><label class="f">Equipa<select class="field" value={teamID} onChange={(e) => choose(e.currentTarget.value)}>{a.teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      {txt('opponent', 'Adversário')}{txt('competition', 'Competição')}{txt('label', 'Identificação (ex.: 2.ª jornada)')}
      <label class="f">Data<input class="field" type="datetime-local" value={f.date} onInput={(e) => setF({ ...f, date: e.currentTarget.value })} /></label>
      {step1('minutes', 'Minutos de cada parte', 60)}{step1('periods', 'Número de partes', 4)}<p class="soft">O prolongamento acrescenta-se no fim do jogo.</p></div>}
    {step === 1 && <>{same}<div class="head"><h2>{called.length} convocados</h2><button class="btn" onClick={() => setCalled(list.map((p) => p.id))}>Todos</button><button class="btn" onClick={() => { setCalled([]); setFive([null, null, null, null, null]); }}>Nenhum</button></div>
      <div class="tiles">{list.map((p) => <Tile key={p.id} p={p} on={called.includes(p.id)} onClick={() => { const on = called.includes(p.id); setCalled(on ? called.filter((i) => i !== p.id) : [...called, p.id]); if (on) setFive(five.map((i) => (i === p.id ? null : i))); }} />)}</div></>}
    {step === 2 && <>{same}<Seg label="Estrutura" value={form} onChange={setForm} options={Object.entries(FORMATIONS).map(([k, v]) => [k as FormationKey, v.label])} />
      <div class="setcourt"><CourtSVG />{FORMATIONS[form].points.map((q, i) => { const p = get(five[i]); return <button key={i} class={`setslot ${p ? '' : 'empty'}`} style={{ left: `${q.x * 100}%`, top: `${q.y * 100}%` }} onClick={() => setFive(five.map((x, k) => (k === i ? null : x)))} aria-label={p ? `Retirar ${displayName(p)}` : `Lugar ${i + 1} vazio`}>{p ? <><Photo p={p} size={innerWidth < 600 ? 44 : 84} /><b>{displayName(p)}</b></> : i === 0 ? 'GR' : ''}</button>; })}</div>
      {five.every(Boolean) && !five.some((i) => get(i)?.isGoalkeeper) && <p class="soft">{displayName(get(five[0])!)} joga como guarda-redes avançado.</p>}
      <div class="head"><p class="soft" style={{ flex: 1 }}>Toca nos cinco que começam. Toca num jogador em campo para o retirar.</p><button class="btn" disabled={!five.some(Boolean)} onClick={() => setFive(none)}>Limpar</button></div>
      <div class="tiles">{roster.filter((p) => !five.includes(p.id)).map((p) => <Tile key={p.id} p={p} onClick={() => place(p)} />)}</div></>}</main>;
}

export function Settings() {
  const a = useApp(), file = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [data, setData] = useState<string>();
  // A cópia é preparada antes do toque: a folha de partilha do iPad só abre em resposta imediata a um toque.
  useEffect(() => { void db.backup().then(setData).catch(() => {}); }, [a.matches, a.teams]);
  return <main class="page"><h1>Definições</h1><InstallHint />
    <section><h2>Aspeto</h2><Seg label="Aspeto" value={settings.theme} onChange={(v) => (settings.theme = v)} options={[['dark', 'Escuro'], ['light', 'Claro'], ['auto', 'Automático']]} /></section>
    <section><h2>Cores por tempo em campo</h2><AlertSettings /></section>
    <section><h2>Cópia de segurança</h2><p class="soft">Os dados ficam só neste dispositivo. Se apagares a app do ecrã principal, perdem-se: guarda uma cópia depois de cada jogo. A cópia inclui equipas, fotografias e jogos, e serve também para passar tudo para outro iPad.</p>
      <div class="row"><button class="btn main" disabled={!data} onClick={() => attempt(async () => { await share([{ name: `FEP Rotation copia ${new Date().toISOString().slice(0, 10)}.json`, type: 'application/json', data: data! }]); settings.saved = a.matches.filter((m) => m.phase === 'finished').map((m) => m.match.id); })}>Guardar cópia</button>
        <button class="btn" disabled={busy} onClick={() => file.current!.click()}>Repor cópia</button><input ref={file} hidden type="file" accept=".json,application/json" onChange={async (e) => {
          const f = e.currentTarget.files?.[0]; e.currentTarget.value = '';
          if (!f) return;
          const text = await f.text();
          ask({ title: 'Repor esta cópia?', text: 'Junta-se ao que já tens. Equipas e jogos iguais ficam como estão na cópia.', ok: 'Repor', run: async () => { setBusy(true); await attempt(async () => { const r = await db.restore(text); await reload(); notify(`Reposto: ${r.teams} equipa(s) e ${r.matches} jogo(s).`); }); setBusy(false); } });
        }} /></div></section>
    <section><h2>Como se usa</h2><Help /></section>
    <section><h2>Experimentar</h2><button class="btn" onClick={() => attempt(async () => { await installDemo(); go({ v: 'home' }); })}>Carregar equipa e jogos fictícios</button></section>
    <p class="soft">Versão 1.2{a.persisted ? ', armazenamento protegido' : ''}</p></main>;
}
export { refresh };
