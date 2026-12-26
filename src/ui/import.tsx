import { useEffect, useMemo, useState } from 'preact/hooks';
import { Id, POSITIONS, Team, displayName } from '../core/types';
import { ImportResult, mergeTeam, parseTeam, readCSV, readXLSX, sameTeam } from '../core/importer';
import * as db from '../db';
import { share } from '../share';
import { attempt, go, notify, reload, useApp } from './app';
import { Photo, Sheet } from './parts';

/** Recorte quadrado automático: centrado na largura e mais acima na altura, onde costuma estar o rosto. */
async function square(data: Uint8Array, type: string): Promise<string | undefined> {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  try {
    const i = new Image(); i.src = url; await i.decode();
    const w = i.naturalWidth, h = i.naturalHeight, s = Math.min(w, h), c = document.createElement('canvas'); c.width = c.height = 480;
    const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, 480, 480);
    g.drawImage(i, (w - s) / 2, (h - s) * 0.2, s, s, 0, 0, 480, 480);
    return c.toDataURL('image/jpeg', 0.86);
  } catch { return undefined; } finally { URL.revokeObjectURL(url); }
}

/** Botão e folha de importação. Com `into`, atualiza essa equipa; sem ela, cria ou atualiza pelo nome. */
export function ImportButton({ into }: { into?: Team }) {
  const a = useApp(), [open, setOpen] = useState(false), [r, setR] = useState<ImportResult>(), [pics, setPics] = useState(new Map<number, string>()), [name, setName] = useState(''), [busy, setBusy] = useState(false), [model, setModel] = useState<ArrayBuffer>();
  // O modelo é lido antes do toque: a folha de partilha só abre em resposta imediata.
  useEffect(() => { if (open && !model) void fetch('./modelo-equipa.xlsx').then((x) => (x.ok ? x.arrayBuffer() : undefined)).then(setModel).catch(() => {}); }, [open]);
  const close = () => { setOpen(false); setR(undefined); setPics(new Map()); };
  const pick = async (e: Event) => {
    const i = e.currentTarget as HTMLInputElement, f = i.files?.[0]; i.value = '';
    if (!f) return;
    setBusy(true);
    await attempt(async () => {
      if (f.size > 80_000_000) throw new Error('O ficheiro é demasiado grande. Reduz o tamanho das fotografias.');
      const csv = /\.(csv|txt)$/i.test(f.name), res = parseTeam(csv ? readCSV(await f.text()) : readXLSX(new Uint8Array(await f.arrayBuffer())), f.name.replace(/\.[^.]+$/, '')), m = new Map<number, string>();
      for (const x of res.rows) if (x.image) { const d = await square(x.image.data, x.image.type); if (d) m.set(x.player.number, d); else x.notes.push('A fotografia não pôde ser lida.'); }
      setPics(m); setName(res.teamName); setR(res);
    });
    setBusy(false);
  };
  const target = into ?? a.teams.find((t) => sameTeam(t.name, name)), plan = useMemo(() => r && mergeTeam(target, r, new Map()), [r, target]);
  const save = async () => {
    setBusy(true);
    const ok = await attempt(async () => {
      const ids = new Map<number, Id>();
      for (const [n, d] of pics) ids.set(n, await db.savePhoto(d));
      const out = mergeTeam(target, { ...r!, teamName: name.trim() }, ids);
      await db.saveTeam(out.team); await db.cleanPhotos(); await reload();
      close(); go({ v: 'team', id: out.team.id });
      notify(`${out.team.name}: ${out.added} jogador(es) criado(s) e ${out.updated} atualizado(s).`);
    });
    if (!ok) setBusy(false); else setBusy(false);
  };
  return <><button class="btn" onClick={() => setOpen(true)}>Importar Excel</button>
    {open && <Sheet title={r ? 'Confirmar importação' : 'Importar Excel'} wide={!!r} onClose={close} action={r && <button class="btn main" disabled={busy || !r.rows.length || !name.trim()} onClick={save}>Guardar</button>}>
      {!r ? <><p>{into ? `Os jogadores do ficheiro juntam-se a ${into.name}. Quem tiver o mesmo número é atualizado.` : 'Cria uma equipa a partir de um Excel com números, nomes, posições e fotografias.'}</p>
        <section><h3>1. Preenche o modelo</h3><button class="btn" disabled={!model} onClick={() => attempt(() => share([{ name: 'Modelo equipa FEP Rotation.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', data: model! }]))}>Obter modelo Excel</button></section>
        <section><h3>2. Escolhe o ficheiro preenchido</h3><label class={`btn main ${busy ? 'busy' : ''}`}>{busy ? 'A ler...' : 'Escolher ficheiro'}<input type="file" disabled={busy} accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={pick} /></label><p class="soft">Também aceita outros Excel e CSV que tenham as colunas Número e Nome completo.</p></section></>
        : <>{!into && <label class="f">Nome da equipa<input class="field" value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>}
          <p><b>{plan!.added}</b> jogador(es) novo(s){target ? <>, <b>{plan!.updated}</b> atualizado(s) em {target.name}. Os restantes jogadores da equipa ficam como estão.</> : '.'}{r.quartets.length > 0 && ` ${r.quartets.length} quarteto(s).`}{pics.size > 0 && ` ${pics.size} fotografia(s).`}</p>
          {r.errors.length > 0 && <div class="issues"><b>Não vão ser importados:</b><ul class="list">{r.errors.map((x) => <li key={x}>{x}</li>)}</ul><small>Corrige no Excel e escolhe o ficheiro outra vez, ou guarda só os restantes.</small></div>}
          <div class="tiles">{r.rows.map(({ player, notes }) => { const old = target?.players.some((x) => x.number === player.number), p = plan!.team.players.find((x) => x.number === player.number)!; return <div class="tile" key={p.number} data-import={p.number}><Photo p={p} src={pics.get(p.number)} size={92} /><b>{displayName(p)}</b><small>{POSITIONS[p.position]}{old ? ', atualiza' : ''}</small>{notes.map((n) => <small class="warn" key={n}>{n}</small>)}</div>; })}</div>
          <button class="btn" onClick={() => setR(undefined)}>Escolher outro ficheiro</button></>}</Sheet>}</>;
}
