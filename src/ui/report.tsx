import { useMemo, useState } from 'preact/hooks';
import { Id, clock, displayName, dur } from '../core/types';
import { quartetOf } from '../core/state';
import { MatchSession } from '../core/session';
import { LineupStats, integrity, playerStats, quartetStats, quintetStats } from '../core/stats';
import { Base, TABLES, Table, csv, defaultStarts, fileName, json, parseVideoTime, sportscodeXML, videoTime } from '../core/export';
import { reportPDF } from '../pdf';
import { Out, share } from '../share';
import { closeMatch, notify, useSession } from './app';
import { HistorySheet } from './history';
import { Icon, Photo, Seg, Sheet } from './parts';

export function ReportPage({ s }: { s: MatchSession }) {
  return <main class="page wide"><header class="head"><button class="btn ghost" aria-label="Voltar" onClick={() => void closeMatch()}><Icon n="back" /></button><h1>{s.match.teamName} - {s.match.opponent}</h1></header><Report s={s} /></main>;
}
type Tab = 'players' | 'charts' | 'timeline' | 'lineups';
export function Report({ s }: { s: MatchSession }) {
  const st = useSession(s), [tab, setTab] = useState<Tab>('players'), [panel, setPanel] = useState<'export' | 'history'>(), [pick, setPick] = useState<Id>();
  const e = s.elapsed, stats = playerStats(st, e).sort((a, b) => b.total - a.total || a.number - b.number), byNum = [...stats].sort((a, b) => a.number - b.number), per = st.periods(e).filter((p) => p.played > 0), total = st.totalPlayed(e), sum = integrity(st, e), reg = s.match.periodLengths.length;
  const pn = (n: number) => (n <= reg ? `${n}.ª parte` : `Prolong. ${n - reg}`), max = Math.max(1, ...stats.map((p) => p.total)), pmax = Math.max(1, ...stats.flatMap((p) => p.byPeriod)), fly = stats.some((p) => p.flying > 0), nums = (ids: Id[]) => ids.map((i) => st.player(i)!.number).sort((a, b) => a - b).join('-');
  const quart = quartetStats(st, e), quint = quintetStats(st, e), at = (p: number, x: number) => ((st.playedBefore(p) + x) / Math.max(1, total)) * 100;
  const legend = <p class="legend">{per.map((p) => <span key={p.number}><i class={`p${Math.min(p.number, 3)}`} />{pn(p.number)}</span>)}</p>;
  const cuts = per.slice(1).map((p) => <i key={p.number} class="cut" style={{ left: `${at(p.number, 0)}%` }} />);
  const seg = (k: string, p: number, a: number, b: number, title: string) => <i key={k} class={`seg-b p${Math.min(p, 3)}`} title={title} style={{ left: `${at(p, a)}%`, width: `${((b - a) / Math.max(1, total)) * 100}%` }} />;
  const axis = <div class="line axis"><span /><div>{[0, 0.25, 0.5, 0.75, 1].map((x) => <small key={x} style={{ left: `${x * 100}%` }}>{Math.round((x * total) / 60000)}'</small>)}</div></div>;
  const bars = (rows: { k: string; label: string; v: number; text: string }[], m: number) => rows.map((r) => <div class="line" key={r.k}><span>{r.label}</span><div class="barbox"><i class="p1" style={{ width: `${(r.v / m) * 78}%` }} /><b>{r.text}</b></div></div>);
  const lname = (r: LineupStats) => nums(r.ids) + (r.category === 'standard' ? '' : r.flying ? ` (GR av. ${st.player(r.flying)!.number})` : ` (${r.situation})`);
  const field = st.stints(e).filter((x) => dur(x) > 0), sel = pick ?? stats.find((p) => !st.isGk(p.id) && p.total)?.id, mine = field.filter((x) => x.playerID === sel).sort((a, b) => a.period - b.period || a.start - b.start), rmax = Math.max(60000, ...field.filter((x) => !st.isGk(x.playerID) || x.playerID === sel).map(dur)), sx = (x: (typeof field)[0]) => 40 + at(x.period, x.start) * 7.4, sy = (x: (typeof field)[0]) => 230 - (dur(x) / rmax) * 195;
  const top = quart.filter((q) => q.kind === 'quartet').slice(0, 8).map((q) => nums(q.ids)), seq = st.lineups(e).filter((l) => dur(l) > 0).map((l) => { const q = quartetOf(l), n = q ? nums(q) : l.category === 'flyingGoalkeeper' ? 'GR avançado' : 'Outras situações'; return { l, row: q && !top.includes(n) ? 'Outros' : n }; }), rows = [...new Set(seq.map((x) => x.row))].sort((a, b) => Number(a === 'Outros') - Number(b === 'Outros'));
  const table = (rs: LineupStats[]) => <div class="scroll"><table><thead><tr><th>Jogadores</th><th>Tempo</th><th>% jogo</th><th>Usos</th><th>Média</th></tr></thead><tbody>{rs.map((r) => <tr key={r.key}><td>{r.names.join(', ')}{r.category !== 'standard' && <small>{r.situation}</small>}</td><td><b>{clock(r.total)}</b></td><td>{Math.round(r.share)} %</td><td>{r.uses}</td><td>{clock(r.average)}</td></tr>)}</tbody></table></div>;
  if (!total) return <p class="soft">O relatório aparece depois de o relógio começar a contar.</p>;
  return <div class="report"><div class="kpis"><div><b>{clock(total)}</b><small>Tempo efetivo</small></div><div><b>{st.substitutions.length}</b><small>Substituições</small></div><div><b>{quart.filter((q) => q.kind === 'quartet').length}</b><small>Quartetos</small></div><div><b data-id="sum">{clock(sum.players)}</b><small>Soma dos tempos</small></div>
    <span class="acts"><button class="btn" onClick={() => setPanel('history')}>Histórico</button><button class="btn main" onClick={() => setPanel('export')}><Icon n="share" s={20} /> Exportar</button></span></div>
    {!sum.valid && <p class="warn">Os tempos não coincidem. Exporta o JSON deste jogo antes de o utilizares.</p>}
    <Seg label="Vista" value={tab} onChange={setTab} options={[['players', 'Jogadores'], ['charts', 'Gráficos'], ['timeline', 'Linha de tempo'], ['lineups', 'Quartetos']]} />
    {tab === 'players' && <section class="panel scroll"><table><thead><tr><th>Jogador</th><th>Total</th>{per.map((p) => <th key={p.number}>{p.number <= reg ? `${p.number}.ª` : `P${p.number - reg}`}</th>)}<th>Uso</th><th>Entr.</th><th>Rot.</th><th>Média</th><th>Máx.</th><th>Mín.</th>{fly && <th>GR av.</th>}</tr></thead>
      <tbody>{stats.map((p) => <tr key={p.id}><td class="who"><Photo p={st.player(p.id)!} size={40} /> {p.name}</td><td><b>{clock(p.total)}</b></td>{per.map((q) => <td key={q.number}>{clock(p.byPeriod[q.number - 1])}</td>)}<td>{Math.round(p.usage)} %</td><td>{p.entries}</td><td>{p.rotations}</td><td>{clock(p.average)}</td><td>{clock(p.longest)}</td><td>{clock(p.shortest)}</td>{fly && <td>{p.flying ? clock(p.flying) : '-'}</td>}</tr>)}</tbody></table></section>}
    {tab === 'charts' && <><section class="panel"><h3>Tempo total por jogador</h3>{bars(stats.map((p) => ({ k: p.id, label: `${p.number} ${p.name}`, v: p.total, text: clock(p.total) })), max)}</section>
      <section class="panel"><h3>Tempo por parte</h3>{legend}{stats.filter((p) => p.total).map((p) => <div class="line dual" key={p.id}><span>{p.number} {p.name}</span><div>{per.map((q) => <div class="barbox" key={q.number}><i class={`p${Math.min(q.number, 3)}`} style={{ width: `${(p.byPeriod[q.number - 1] / pmax) * 78}%` }} /><small>{clock(p.byPeriod[q.number - 1])}</small></div>)}</div></div>)}</section>
      <section class="panel"><h3>Evolução das rotações</h3><select class="field" aria-label="Jogador" value={sel} onChange={(x) => setPick(x.currentTarget.value)}>{byNum.filter((p) => p.total).map((p) => <option key={p.id} value={p.id}>{p.number} {p.name}</option>)}</select>
        <svg class="rots" viewBox="0 0 800 265" role="img" aria-label="Duração de cada rotação ao longo do jogo">{[...Array(Math.floor(rmax / 60000) + 1).keys()].filter((m) => rmax < 480000 || m % 4 === 0).map((m) => { const y = 230 - ((m * 60000) / rmax) * 195; return <g key={m}><path d={`M40 ${y}H785`} class="grid" /><text x="32" y={y + 4} text-anchor="end">{m}'</text></g>; })}{[0, 0.25, 0.5, 0.75, 1].map((x) => <text key={x} x={40 + x * 740} y="252" text-anchor="middle">{Math.round((x * total) / 60000)}'</text>)}
          {field.filter((x) => x.playerID !== sel && !st.isGk(x.playerID)).map((x, i) => <circle key={i} cx={sx(x)} cy={sy(x)} r="4" class="others" />)}<path d={mine.map((x, i) => `${i ? 'L' : 'M'}${sx(x)} ${sy(x)}`).join('')} class="trend" />{mine.map((x, i) => <g key={`m${i}`}><circle cx={sx(x)} cy={sy(x)} r="6" class="mine" /><text x={sx(x)} y={sy(x) - 11} text-anchor="middle" class="val">{clock(dur(x))}</text></g>)}</svg>
        <p class="soft">Em cima, a duração de cada rotação; em baixo, o minuto de entrada. Os pontos cinzentos são os restantes jogadores de campo.</p></section></>}
    {tab === 'timeline' && <><section class="panel"><h3>Em campo e no banco, por jogador</h3>{legend}{byNum.map((p) => <div class="line" key={p.id}><span>{p.number} {p.name}</span><div class="track">{field.filter((x) => x.playerID === p.id).map((x, i) => seg(String(i), x.period, x.start, x.end, `${pn(x.period)}, ${clock(dur(x))}`))}{cuts}</div></div>)}{axis}</section>
      <section class="panel"><h3>Quartetos ao longo do jogo</h3>{legend}{rows.map((r) => <div class="line" key={r}><span>{r}</span><div class="track">{seq.filter((x) => x.row === r).map((x, i) => seg(String(i), x.l.period, x.l.start, x.l.end, `${pn(x.l.period)}, ${clock(dur(x.l))}`))}{cuts}</div></div>)}{axis}</section></>}
    {tab === 'lineups' && <>{([['Quartetos', quart], ['Quintetos', quint]] as [string, LineupStats[]][]).map(([t, r]) => <section class="panel" key={t}><h3>{t}</h3><div class="longlabel">{bars(r.slice(0, 10).map((x) => ({ k: x.key, label: lname(x), v: x.total, text: `${clock(x.total)}, ${x.uses}x` })), Math.max(1, r[0]?.total ?? 1))}</div>{table(r)}</section>)}</>}
    {panel === 'history' && <HistorySheet s={s} close={() => setPanel(undefined)} />}{panel === 'export' && <ExportSheet s={s} close={() => setPanel(undefined)} />}</div>;
}

function ExportSheet({ s, close }: { s: MatchSession; close: () => void }) {
  const st = s.state, e = useMemo(() => s.elapsed, []), init = (b: Base) => Object.fromEntries(Object.entries(defaultStarts(st, s.events, b, e)).map(([k, v]) => [k, videoTime(v)])) as Record<number, string>;
  const [base, setBase] = useState<Base>('full'), [starts, setStarts] = useState(() => init('full')), parsed = Object.entries(starts).map(([k, v]) => [Number(k), parseVideoTime(v)] as const), ok = parsed.every(([, v]) => v !== undefined);
  const name = (x: string, ext: string) => fileName(s.match, x, ext), send = (f: () => Out[]) => { try { void share(f()).catch(() => notify('Não foi possível partilhar o ficheiro.')); } catch { notify('Não foi possível gerar o ficheiro.'); } };
  const xml = (): Out => ({ name: name(base === 'full' ? 'sportscode' : 'sportscode tempo util', 'xml'), type: 'text/xml', data: sportscodeXML(st, s.events, base, Object.fromEntries(parsed) as Record<number, number>, e) });
  const pdf = (): Out => ({ name: name('relatorio', 'pdf'), type: 'application/pdf', data: reportPDF(st, s.events, e) }), one = (t: Table): Out => ({ name: name(TABLES[t][1], 'csv'), type: 'text/csv', data: csv(t, st, s.events, e) });
  const js = (): Out => ({ name: name('dados', 'json'), type: 'application/json', data: json(st, s.events, e) }), tables = Object.keys(TABLES) as Table[];
  return <Sheet title="Exportar" onClose={close}><section><h3>XML para o Sportscode</h3><Seg label="Vídeo" value={base} onChange={(b) => { setBase(b); setStarts(init(b)); }} options={[['full', 'Vídeo completo'], ['effective', 'Só tempo útil']]} />
    {parsed.map(([p]) => <label class="f inline" key={p}>{p}.ª parte começa no vídeo em<input class="field" value={starts[p]} onInput={(x) => setStarts({ ...starts, [p]: x.currentTarget.value })} aria-invalid={parseVideoTime(starts[p]) === undefined} /></label>)}
    <p class={ok ? 'soft' : 'warn'}>{ok ? 'Instante do vídeo em que o relógio arranca. Os valores propostos assumem as partes seguidas, sem intervalo.' : 'Escreve os tempos como 0:12:30 ou 12:30.'}</p><button class="btn main" disabled={!ok} onClick={() => send(() => [xml()])}>Exportar XML</button></section>
    <section><h3>Relatório</h3><button class="btn main" onClick={() => send(() => [pdf()])}>Exportar PDF</button></section>
    <section><h3>Tabelas para Excel (CSV)</h3><button class="btn main" onClick={() => send(() => tables.map(one))}>Exportar todas</button><div class="grid2">{tables.map((t) => <button key={t} class="btn" onClick={() => send(() => [one(t)])}>{TABLES[t][0]}</button>)}</div></section>
    <section><h3>Dados completos</h3><button class="btn" onClick={() => send(() => [js()])}>Exportar JSON</button></section></Sheet>;
}
export { displayName };
