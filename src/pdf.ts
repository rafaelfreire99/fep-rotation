import { jsPDF } from 'jspdf';
import { MatchEvent, Ms, clock, countdown, dur } from './core/types';
import type { MatchState } from './core/state';
import { LineupStats, goals, integrity, playerStats, quartetStats, quintetStats } from './core/stats';

const COLORS = ['#2a78d6', '#eb6834', '#1baf7a'];
export const periodColor = (p: number) => COLORS[Math.min(p, 3) - 1];
/** As fontes do PDF só têm caracteres latinos; os outros perdem o acento ou passam a "?". */
const t = (s: string) => [...s].map((c) => (c.charCodeAt(0) < 256 ? c : c.normalize('NFD')[0].charCodeAt(0) < 256 ? c.normalize('NFD')[0] : '?')).join('');

export function reportPDF(s: MatchState, _: MatchEvent[], live: Ms): ArrayBuffer {
  const d = new jsPDF({ unit: 'pt', format: 'a4' }), L = 40, R = 555, stats = playerStats(s, live).sort((a, b) => b.total - a.total || a.number - b.number), total = s.totalPlayed(live), played = s.periods(live).filter((p) => p.played > 0);
  let y = 50;
  const text = (v: string, x: number, size = 9, o: { bold?: boolean; align?: 'left' | 'right'; color?: string } = {}) => {
    d.setFont('helvetica', o.bold ? 'bold' : 'normal'); d.setFontSize(size); d.setTextColor(o.color ?? '#111820'); d.text(t(v), x, y, { align: o.align ?? 'left' });
  };
  const fit = (v: string, w: number) => { let x = t(v); while (d.getTextWidth(x) > w && x.length > 4) x = x.slice(0, -4) + '...'; return x; };
  const heading = (v: string) => { y += 14; text(v, L, 13, { bold: true }); y += 18; };
  const space = (h: number) => { if (y + h > 790) { d.addPage(); y = 50; } };

  text(`${s.match.teamName} - ${s.match.opponent}`, L, 18, { bold: true }); y += 17;
  text([s.match.competition, s.match.label, new Date(s.match.date).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' })].filter(Boolean).join(', '), L, 10); y += 14;
  text(`Tempo efetivo ${clock(total)}, ${s.substitutions.length} substituições, soma dos tempos individuais ${clock(integrity(s, live).players)}`, L, 10, { color: '#4c5966' }); y += 8;

  const gs = goals(s), pname = (p: number) => (p <= s.match.periodLengths.length ? `${p}.ª parte` : `Prolong. ${p - s.match.periodLengths.length}`), when = (x: { period: number; at: Ms }) => `${pname(x.period)}, ${countdown(s.clock.remaining(x.period, x.at))}`;
  const reds = s.timeline.flatMap((x): { x: { period: number; at: Ms }; who: string }[] => ('change' in x ? (x.change.expelled ? [...x.change.removed, ...(x.change.banned ?? [])].map((i) => ({ x, who: s.name(i) })) : []) : x.mark === 'expulsion' ? [{ x, who: s.match.opponent }] : []));
  if (s.marks.length || reds.length) {
    heading(`Resultado: ${s.score('us')}-${s.score('them')}`);
    for (const g of gs) { space(15); text(`${g.us}-${g.them}`, L, 9.5, { bold: true }); text(fit(g.who, 180), L + 40, 9.5); text(when(g.m), L + 235, 9.5); text(g.situation, L + 340, 9.5); y += 15; }
    y += 4;
    for (const [side, name] of [['us', s.match.teamName], ['them', s.match.opponent]] as const) {
      space(15); const to = s.marks.filter((m) => m.mark === 'timeout' && m.team === side).map(when).join(' e ');
      text(fit(`${name}: faltas ${played.map((p) => s.marks.filter((m) => m.mark === 'foul' && m.team === side && m.period === p.number).length).join(' + ')}${to ? `; desconto de tempo na ${to}` : ''}`, 510), L, 9.5); y += 15;
    }
    for (const r of reds) { space(15); text(fit(`Expulsão: ${r.who}, ${when(r.x)}`, 510), L, 9.5); y += 15; }
  }
  space(60 + stats.length * 16);
  heading('Jogadores');
  const flying = stats.some((p) => p.flying > 0), cols: [string, (p: (typeof stats)[0]) => string][] = [['Total', (p) => clock(p.total)], ...(gs.length ? [['Golos', (p: (typeof stats)[0]) => (p.goals ? String(p.goals) : '-')], ['+/-', (p: (typeof stats)[0]) => (p.total ? `${p.scored > p.conceded ? '+' : ''}${p.scored - p.conceded}` : '-')]] as [string, (p: (typeof stats)[0]) => string][] : []), ...played.map((q): [string, (p: (typeof stats)[0]) => string] => [`P${q.number}`, (p) => clock(p.byPeriod[q.number - 1])]),
    ['Uso', (p) => `${Math.round(p.usage)} %`], ['Entr.', (p) => String(p.entries)], ['Rot.', (p) => String(p.rotations)], ['Média', (p) => clock(p.average)], ['Máx.', (p) => clock(p.longest)], ['Mín.', (p) => clock(p.shortest)], ...(flying ? [['GR av.', (p: (typeof stats)[0]) => (p.flying ? clock(p.flying) : '-')] as [string, (p: (typeof stats)[0]) => string]] : [])];
  const step = (R - 175) / cols.length, X = (i: number) => 175 + step * (i + 1);
  cols.forEach(([h], i) => text(h, X(i), 8.5, { align: 'right', color: '#4c5966' })); y += 5;
  d.setDrawColor('#c9d1d9'); d.line(L, y, R, y); y += 13;
  for (const p of stats) { text(String(p.number), L + 14, 9.5, { bold: true, align: 'right' }); text(fit(p.name, 100), L + 22, 9.5); cols.forEach(([, f], i) => text(f(p), X(i), 9.5, { align: 'right', bold: i === 0 })); y += 16; }

  const legend = () => { let x = L + 90; played.forEach((p) => { d.setFillColor(periodColor(p.number)); d.rect(x, y - 7, 8, 8, 'F'); text(p.number <= s.match.periodLengths.length ? `${p.number}.ª parte` : `Prolong. ${p.number - s.match.periodLengths.length}`, x + 12, 8.5); x += 70; }); y += 14; };
  space(40 + stats.length * 16); heading('Tempo total por jogador'); 
  const max = Math.max(1, ...stats.map((p) => p.total));
  for (const p of stats) { text(fit(`${p.number} ${p.name}`, 82), L, 9); d.setFillColor('#2a78d6'); const w = (p.total / max) * 370; if (w > 0) d.rect(L + 90, y - 8, w, 9, 'F'); text(clock(p.total), L + 96 + w, 9, { bold: true }); y += 16; }
  space(60 + stats.length * 16); heading('Em campo e no banco'); legend();
  const stints = s.stints(live).filter((x) => dur(x) > 0);
  for (const p of [...stats].sort((a, b) => a.number - b.number)) {
    text(fit(`${p.number} ${p.name}`, 82), L, 9); d.setFillColor('#e2e7ec'); d.rect(L + 90, y - 8, R - L - 90, 9, 'F');
    for (const x of stints.filter((z) => z.playerID === p.id)) { const k = (R - L - 90) / Math.max(1, total); d.setFillColor(periodColor(x.period)); d.rect(L + 90 + (s.playedBefore(x.period) + x.start) * k, y - 8, Math.max(0.5, dur(x) * k - 0.6), 9, 'F'); }
    y += 16;
  }
  const list = (h: string, rows: LineupStats[]) => {
    space(60 + Math.min(rows.length, 15) * 14); heading(h);
    (['Tempo', '% jogo', 'Usos', 'Média'] as const).forEach((c, i) => text(c, 400 + i * 51.6, 8.5, { align: 'right', color: '#4c5966' })); if (gs.length) text('Golos', 352, 8.5, { align: 'right', color: '#4c5966' }); y += 13;
    for (const r of rows.slice(0, 15)) {
      text(fit(r.names.join(', ') + (r.category === 'standard' ? '' : ` (${r.situation})`), gs.length ? 270 : 325), L, 9);
      if (gs.length) text(`${r.scored}-${r.conceded}`, 352, 9, { align: 'right' });
      [clock(r.total), `${Math.round(r.share)} %`, String(r.uses), clock(r.average)].forEach((c, i) => text(c, 400 + i * 51.6, 9, { align: 'right', bold: i === 0 })); y += 14;
    }
  };
  list('Quartetos com mais tempo', quartetStats(s, live)); list('Quintetos com mais tempo', quintetStats(s, live));
  const n = d.getNumberOfPages();
  for (let i = 1; i <= n; i++) { d.setPage(i); y = 818; text('FEP Rotation', L, 8, { color: '#4c5966' }); text(`${i} de ${n}`, R, 8, { align: 'right', color: '#4c5966' }); }
  return d.output('arraybuffer');
}
