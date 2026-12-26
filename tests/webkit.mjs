// Percurso essencial no motor WebKit (o do Safari), via WebKitWebDriver.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((q, r) => { let p = join('dist', new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'; if (!existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': type[extname(p)] ?? 'application/octet-stream' }); r.end(readFileSync(p)); }).listen(4197);
const D = 'http://127.0.0.1:4445', drv = spawn('WebKitWebDriver', ['--port=4445'], { stdio: 'ignore' }), wait = (ms) => new Promise((r) => setTimeout(r, ms)); await wait(1500);
const call = async (m, p, b) => { const r = await (await fetch(D + p, { method: m, body: b && JSON.stringify(b) })).json(); if (r.value?.error) throw new Error(r.value.error + ': ' + r.value.message); return r.value; };
let code = 0;
try {
  const { sessionId } = await call('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation', '--geometry=1194x900'] } } } }), S = '/session/' + sessionId;
  const js = (s, ...args) => call('POST', S + '/execute/sync', { script: s, args }), ajs = (s) => call('POST', S + '/execute/async', { script: s, args: [] });
  const until = async (s, n) => { for (let i = 0; i < 60; i++) { if (await js(`return !!(${s})`)) return; await wait(100); } throw new Error('Tempo esgotado: ' + n); };
  const click = async (t) => { await until(`[...document.querySelectorAll('button')].some(b=>b.textContent.includes('${t}')||b.getAttribute('aria-label')==='${t}')`, t); await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('${t}')||b.getAttribute('aria-label')==='${t}').click()`); };
  const c = (s) => js(`const r=document.querySelector('${s}').getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]`);
  const drag = async (a, b) => { const [x, y] = await c(a), [X, Y] = await c(b); await call('POST', S + '/actions', { actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x, y }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', x: (x + X) >> 1, y: (y + Y) >> 1, duration: 60 }, { type: 'pointerMove', x: X, y: Y, duration: 60 }, { type: 'pointerUp', button: 0 }] }] }); };
  await call('POST', S + '/url', { url: 'http://localhost:4197/' }); console.log(await js('return navigator.userAgent'));
  await js(`window.E=[];addEventListener('error',e=>E.push(e.message));addEventListener('unhandledrejection',e=>E.push(String(e.reason)))`);
  await click('Experimentar com dados'); await until(`document.querySelector('.open')`, 'jogos'); await js(`document.querySelector('.open').click()`); await until(`document.querySelector('[data-court="2"]')`, 'campo');
  await js(`document.querySelector('[data-id=toggle]').click()`); await wait(1200);
  await drag('[data-number="3"]', '[data-court="2"]'); await until(`document.querySelector('[data-court="3"]')&&document.querySelector('[data-bench][data-number="2"]')`, 'arrastar para o campo');
  await drag('[data-court="5"]', '[data-number="6"]'); await until(`document.querySelector('[data-court="6"]')`, 'arrastar para o banco');
  await drag('[data-number="10"]', '[data-court="1"]'); await until(`document.querySelector('[data-court="10"] .role')`, 'GR avançado');
  await click('Anular'); await until(`document.querySelector('[data-court="1"]')`, 'anular'); await wait(300);
  writeFileSync((process.argv[2] ?? '/tmp') + '/webkit-jogo.png', Buffer.from(await call('GET', S + '/screenshot'), 'base64'));
  const n = await js(`return document.querySelector('[data-id=count]').textContent`);
  await call('POST', S + '/refresh', {}); await until(`document.body.textContent.includes('marcador oficial')`, 'recuperação'); await click('Continuar parado'); await until(`document.querySelector('[data-id=count]')`, 'jogo');
  if ((await js(`return document.querySelector('[data-id=count]').textContent`)) !== n) throw new Error('substituições perdidas');
  await click('Sair do jogo'); await until(`[...document.querySelectorAll('.open')].some(o=>o.textContent.includes('Simulado'))`, 'início'); await js(`[...document.querySelectorAll('.open')].find(o=>o.textContent.includes('Simulado')).click()`); await until(`document.querySelector('[data-id=sum]')?.textContent==='200:00'`, 'relatório');
  await js(`window.F=[];const o=URL.createObjectURL;URL.createObjectURL=(f)=>{F.push([f.name,f.size]);return o(f)};HTMLAnchorElement.prototype.click=function(){}`);
  await click('Exportar'); for (const t of ['Exportar XML', 'Exportar PDF', 'Exportar JSON', 'Exportar todas']) { await click(t); await wait(700); } await wait(1500);
  const f = await js('return F'); console.log(f.map(([a, b]) => `${a} (${b})`).join('\n')); if (f.length !== 9 || f.some((x) => x[1] < 200)) throw new Error('exportação');
  console.log('Offline preparado:', await ajs(`const d=arguments[arguments.length-1];navigator.serviceWorker?navigator.serviceWorker.ready.then(async()=>{const k=await caches.keys();d((await (await caches.open(k[0])).keys()).length+' ficheiros')}):d('sem service worker neste navegador')`));
  const e = await js('return window.E||[]'); if (e.length) throw new Error(e.join('; ')); console.log('WebKit: tudo passou');
  await call('DELETE', S);
} catch (e) { console.log('FALHOU', e.message); code = 1; }
drv.kill(); server.close(); process.exit(code);
