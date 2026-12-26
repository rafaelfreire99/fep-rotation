import { options } from 'preact';
/** O Preact não junta "px" às medidas numéricas: faz-se aqui, antes de desenhar. */
const plain = new Set(['opacity', 'zIndex', 'flex', 'lineHeight', 'fontWeight', 'order']);
const old = options.vnode;
options.vnode = (v) => {
  const s = (v.props as any)?.style;
  if (typeof v.type === 'string' && s && typeof s === 'object') {
    const o: Record<string, unknown> = {};
    for (const k in s) o[k] = typeof s[k] === 'number' && !plain.has(k) ? `${s[k]}px` : s[k];
    (v.props as any).style = o;
  }
  old?.(v);
};
