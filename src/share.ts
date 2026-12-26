export interface Out { name: string; type: string; data: BlobPart }
/** Folha de partilha do iPad; se não existir, transfere os ficheiros. */
export async function share(files: Out[]): Promise<void> {
  const list = files.map((f) => new File([f.data], f.name, { type: f.type }));
  if (navigator.canShare?.({ files: list }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: list }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  for (const f of list) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    await new Promise((r) => setTimeout(r, 250));
  }
}
