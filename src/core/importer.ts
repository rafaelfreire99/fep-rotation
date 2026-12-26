import { strFromU8, unzipSync } from 'fflate';
import { Id, Player, Position, Quartet, Team, displayName, uid } from './types';

/** Conteúdo de uma folha: texto por célula e imagens por linha. */
export interface SheetData { name: string; rows: string[][]; images: Map<number, { data: Uint8Array; type: string }> }
export interface ImportRow { player: Player; image?: { data: Uint8Array; type: string }; notes: string[]; /** Campos vazios no ficheiro: numa atualização mantêm o valor que já existia. */ blank: { short: boolean; position: boolean } }
export interface ImportResult { teamName: string; rows: ImportRow[]; errors: string[]; quartets: { name: string; numbers: number[] }[] }

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', bmp: 'image/bmp' };
const column = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Lê um .xlsx no próprio dispositivo, sem enviar nada para a Internet. */
export function readXLSX(bytes: Uint8Array): SheetData[] {
  let zip: Record<string, Uint8Array>;
  try { zip = unzipSync(bytes, { filter: (f) => /\.(xml|rels)$/i.test(f.name) || /^xl\/media\//i.test(f.name) }); } catch { throw new Error('O ficheiro não é um Excel .xlsx válido. Se for .xls, guarda-o primeiro como .xlsx.'); }
  const xml = (p: string) => (zip[p] ? new DOMParser().parseFromString(strFromU8(zip[p]), 'application/xml') : undefined);
  const all = (n: Document | Element | undefined, tag: string) => (n ? [...n.getElementsByTagNameNS('*', tag)] : []);
  const rel = (e: Element, k: string) => e.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', k) ?? e.getAttributeNS('http://purl.oclc.org/ooxml/officeDocument/relationships', k) ?? '';
  const rels = (p: string) => {
    const i = p.lastIndexOf('/'), dir = p.slice(0, i), out = new Map<string, string>();
    for (const r of all(xml(`${dir}/_rels/${p.slice(i + 1)}.rels`), 'Relationship')) {
      const t = r.getAttribute('Target') ?? '', parts = t.startsWith('/') ? [] : dir.split('/');
      for (const x of t.split('/')) { if (x === '..') parts.pop(); else if (x && x !== '.') parts.push(x); }
      out.set(r.getAttribute('Id') ?? '', parts.join('/'));
    }
    return out;
  };
  const media = (p?: string) => { const d = p && zip[p], t = TYPES[p?.split('.').pop()?.toLowerCase() ?? '']; return d && t ? { data: d, type: t } : undefined; };
  const book = xml('xl/workbook.xml');
  if (!book) throw new Error('O ficheiro não é um Excel .xlsx válido.');
  const text = (e: Element) => all(e, 't').filter((t) => t.parentElement?.localName !== 'rPh').map((t) => t.textContent ?? '').join('');
  const shared = all(xml('xl/sharedStrings.xml'), 'si').map(text), bookRels = rels('xl/workbook.xml');

  // Imagens "dentro da célula" (Excel recente): célula > metadados > valor rico > ficheiro.
  const meta = xml('xl/metadata.xml'), future = all(meta, 'futureMetadata').find((f) => f.getAttribute('name') === 'XLRICHVALUE');
  const rich = all(future, 'bk').map((b) => Number(all(b, 'rvb')[0]?.getAttribute('i') ?? -1)), values = all(all(meta, 'valueMetadata')[0], 'rc').map((r) => Number(r.getAttribute('v')));
  const rv = all(xml('xl/richData/rdrichvalue.xml'), 'rv').map((r) => Number(all(r, 'v')[0]?.textContent ?? -1)), rvRels = rels('xl/richData/richValueRel.xml'), order = all(xml('xl/richData/richValueRel.xml'), 'rel').map((r) => rvRels.get(rel(r, 'id')));
  const inCell = (vm: string | null) => (vm ? media(order[rv[rich[values[Number(vm) - 1]]]]) : undefined);

  return all(book, 'sheet').map((s) => {
    const path = bookRels.get(rel(s, 'id')) ?? '', doc = xml(path), rows: string[][] = [], images: SheetData['images'] = new Map();
    let last = -1;
    for (const r of all(doc, 'row')) {
      const n = r.getAttribute('r') ? Number(r.getAttribute('r')) - 1 : last + 1, line: string[] = []; last = n;
      if (n > 5000) break;
      let c = -1;
      for (const e of all(r, 'c')) {
        c = e.getAttribute('r') ? column(e.getAttribute('r')!) : c + 1;
        const pic = inCell(e.getAttribute('vm'));
        if (pic) { images.set(n, pic); continue; }
        const t = e.getAttribute('t'), v = all(e, 'v')[0]?.textContent ?? '';
        line[c] = (t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? text(e) : t === 'e' ? '' : v).trim();
      }
      rows[n] = Array.from(line, (x) => x ?? '');
    }
    const sheetRels = rels(path);
    for (const d of all(doc, 'drawing')) {
      const p = sheetRels.get(rel(d, 'id')) ?? '', dr = rels(p);
      for (const a of [...all(xml(p), 'twoCellAnchor'), ...all(xml(p), 'oneCellAnchor')]) {
        const from = all(a, 'from')[0], to = all(a, 'to')[0], blip = all(a, 'blip')[0], pic = blip && media(dr.get(rel(blip, 'embed')));
        if (!from || !pic) continue;
        const y = (e: Element) => Number(all(e, 'row')[0]?.textContent), off = (e: Element) => Number(all(e, 'rowOff')[0]?.textContent ?? 0);
        // Uma imagem que mal toca na linha de cima pertence à de baixo.
        const row = to && y(to) > y(from) && off(from) > 400_000 ? y(from) + 1 : y(from);
        if (!images.has(row)) images.set(row, pic);
      }
    }
    return { name: s.getAttribute('name') ?? '', rows: Array.from(rows, (x) => x ?? []), images };
  });
}

/** CSV com ";" "," ou tabulação. */
export function readCSV(t: string): SheetData[] {
  const s = t.replace(/^\uFEFF/, ''), first = s.split(/\r?\n/)[0] ?? '', sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0], rows: string[][] = [[]];
  let v = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { v += c; i++; } else q = false; } else v += c; }
    else if (c === '"' && !v) q = true;
    else if (c === sep || c === '\n') { rows[rows.length - 1].push(v.trim()); v = ''; if (c === '\n') rows.push([]); }
    else if (c !== '\r') v += c;
  }
  rows[rows.length - 1].push(v.trim());
  return [{ name: '', rows, images: new Map() }];
}

export function parsePosition(raw: string): Position | undefined {
  const p = plain(raw);
  if (/^(gr|gk|guarda( redes)?|goleiro|goalkeeper|keeper)$/.test(p)) return 'goalkeeper';
  const found = ([['fixo', /\b(fixo|fix|cierre|defender)\b/], ['ala', /\b(ala|winger)\b/], ['pivo', /\b(pivo|pivot|piv)\b/], ['universal', /\b(universal|uni)\b/]] as [Position, RegExp][]).filter(([, r]) => r.test(p)).map(([k]) => k);
  return found.length > 1 ? 'universal' : found[0];
}
const COLS: Record<string, RegExp> = { number: /^(n|no|num|numero|camisola|n camisola|numero camisola|numero da camisola|dorsal|number)$/, full: /^(nome completo|nome|jogador|atleta|name)$/, short: /^(nome curto|nome desportivo|alcunha|apelido|nome camisola|short name)$/, position: /^(posicao|pos|position)$/ };
const number = (v: string) => { const n = Number(v.replace(',', '.').replace(/^(n\.?\s*[ºo°]?|#)\s*/i, '')); return v !== '' && Number.isInteger(n) && n >= 0 && n <= 99 ? n : undefined; };

export function parseTeam(sheets: SheetData[], fallback: string): ImportResult {
  const head = (r: string[]) => { const m: Record<string, number> = {}; r.forEach((c, i) => { for (const k in COLS) if (m[k] === undefined && COLS[k].test(plain(c))) m[k] = i; }); return m; };
  let sheet: SheetData | undefined, at = -1, cols: Record<string, number> = {};
  for (const s of sheets) { at = s.rows.findIndex((r) => { const h = head(r); return h.number !== undefined && (h.full !== undefined || h.short !== undefined); }); if (at >= 0) { sheet = s; cols = head(s.rows[at]); break; } }
  if (!sheet) throw new Error('Não encontrei as colunas "Número" e "Nome completo". Usa o modelo da app.');
  let teamName = '';
  for (const r of sheet.rows.slice(0, at)) { const i = r.findIndex((c) => /^(nome da equipa|equipa)$/.test(plain(c))); if (i >= 0) teamName = r.slice(i + 1).find(Boolean) ?? ''; }
  const errors: string[] = [], rows: ImportRow[] = [], seen = new Map<number, number>();
  for (let n = at + 1; n < sheet.rows.length; n++) {
    const get = (k: string) => (cols[k] === undefined ? '' : sheet!.rows[n][cols[k]] ?? ''), raw = get('number'), full = get('full'), short = get('short');
    if (!raw && !full && !short) continue;
    const num = number(raw), who = `Linha ${n + 1}`, notes: string[] = [];
    if (num === undefined) { errors.push(`${who}: ${raw ? `"${raw}" não é um número de 0 a 99` : `falta o número de ${full || short}`}.`); continue; }
    if (!full && !short) { errors.push(`${who}: falta o nome do n.º ${num}.`); continue; }
    if (seen.has(num)) { errors.push(`${who}: o n.º ${num} já aparece na linha ${seen.get(num)}.`); continue; }
    seen.set(num, n + 1);
    const pos = get('position'), position = parsePosition(pos);
    if (pos && !position) notes.push(`"${pos}" não é uma posição conhecida: ficou Universal.`);
    rows.push({ player: { id: uid(), number: num, fullName: full, shortName: short || full.split(/\s+/).pop()!, position: position ?? 'universal', isGoalkeeper: position === 'goalkeeper' }, image: sheet.images.get(n), notes, blank: { short: !short, position: !position } });
  }
  if (!rows.length && !errors.length) errors.push('O ficheiro não tem jogadores preenchidos.');
  const quartets: ImportResult['quartets'] = [], qs = sheets.find((s) => plain(s.name) === 'quartetos');
  if (qs) {
    const h = qs.rows.findIndex((r) => plain(r[0] ?? '') === 'quarteto');
    qs.rows.slice(h + 1).forEach((r, i) => {
      const cells = r.slice(1, 5).filter(Boolean);
      if (h < 0 || !cells.length) return;
      const name = r[0] || `Quarteto ${quartets.length + 1}`, nums = cells.map(number), bad = nums.find((x) => x === undefined || !seen.has(x)), gk = rows.find((x) => x.player.isGoalkeeper && nums.includes(x.player.number));
      const why = new Set(nums).size !== 4 ? 'tem de ter quatro números diferentes' : bad !== undefined || nums.includes(undefined) ? `tem um número que não está na lista` : gk ? `inclui o guarda-redes ${displayName(gk.player)}` : '';
      if (why) errors.push(`Quartetos, linha ${h + 2 + i}: ${name} ${why}.`); else quartets.push({ name, numbers: nums as number[] });
    });
  }
  return { teamName: teamName || fallback, rows, errors, quartets };
}

/**
 * Junta a importação a uma equipa. Quem tem o mesmo número é atualizado e mantém identidade e fotografia
 * (se o Excel não trouxer outra). Quem não está no ficheiro fica como estava.
 */
export function mergeTeam(base: Team | undefined, r: ImportResult, photos: Map<number, Id>): { team: Team; added: number; updated: number } {
  const team: Team = base ? { ...base, players: [...base.players], quartets: [...base.quartets] } : { id: uid(), name: r.teamName, players: [], quartets: [] };
  let added = 0, updated = 0;
  for (const { player, blank } of r.rows) {
    const i = team.players.findIndex((p) => p.number === player.number), old = team.players[i], photoID = photos.get(player.number) ?? old?.photoID;
    if (old) { team.players[i] = { ...player, id: old.id, photoID, fullName: player.fullName || old.fullName, shortName: blank.short && old.shortName ? old.shortName : player.shortName, ...(blank.position ? { position: old.position, isGoalkeeper: old.isGoalkeeper } : {}) }; updated++; } else { team.players.push({ ...player, photoID }); added++; }
  }
  for (const q of r.quartets) {
    const playerIDs = q.numbers.map((n) => team.players.find((p) => p.number === n)!.id), i = team.quartets.findIndex((x) => plain(x.name) === plain(q.name)), n: Quartet = { id: team.quartets[i]?.id ?? uid(), name: q.name, playerIDs };
    if (i >= 0) team.quartets[i] = n; else team.quartets.push(n);
  }
  return { team, added, updated };
}
export const sameTeam = (a: string, b: string) => plain(a) === plain(b);
