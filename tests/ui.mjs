// Percurso completo num navegador real, com toque. Uso: node tests/ui.mjs [pasta para capturas]
// top-level: erros guardam uma captura
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';
const out = process.argv[2] ?? '/tmp/shots'; mkdirSync(out, { recursive: true });
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((q, r) => { let p = join('dist', new URL(q.url, 'http://x').pathname.replace(/^\/fep/, '')); if (p.endsWith('/') || p === 'dist') p = join(p, 'index.html'); if (!existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': type[extname(p)] ?? 'application/octet-stream' }); r.end(readFileSync(p)); }).listen(4199);
const URL_ = 'http://localhost:4199/fep/', browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let passed = 0; const errors = [];
const check = (n, ok, extra = '') => { if (!ok) { errors.push(n); console.log('FALHOU', n, extra); } else passed++; };
const open = async (w, h) => { const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, deviceScaleFactor: 2, locale: 'pt-PT', acceptDownloads: true }); c.setDefaultTimeout(6000); const p = await c.newPage(); p.on('pageerror', (e) => errors.push('JS: ' + e.message)); p.on('console', (m) => m.type() === 'error' && errors.push('consola: ' + m.text())); await p.goto(URL_); return [c, p]; };
const touch = async (p, from, to, end = 'touchEnd') => {
  const c = await p.context().newCDPSession(p), b = async (s) => { if (Array.isArray(s)) return s; const r = await p.locator(s).first().boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [x, y] = await b(from), [X, Y] = await b(to);
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + ((X - x) * i) / 8, y: y + ((Y - y) * i) / 8 }] });
  if (end === 'hold') return () => c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await c.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] });
};
process.on('unhandledRejectionX', async (e) => { console.log(String(e).slice(0, 300)); for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: out + '/erro.png' }).catch(() => {}); process.exit(1); });
const btn = (p, n, exact = false) => p.getByRole('button', { name: n, exact }).first(), court = (n) => `[data-court="${n}"]`, bench = (n) => `[data-bench][data-number="${n}"]`, has = (p, s) => p.locator(s).first().waitFor({ timeout: 1500 }).then(() => true, () => false);

try {
for (const [name, w, h] of [['ipad', 1194, 834], ['ipad-mini', 1133, 744], ['ipad-alto', 834, 1194], ['telemovel', 390, 844], ['telemovel-deitado', 844, 390]]) {
  const [ctx, p] = await open(w, h);
  await btn(p, 'Experimentar com dados fictícios').tap(); await p.getByText('Por iniciar').first().waitFor();
  if (name === 'ipad' || name === 'telemovel') await p.screenshot({ path: `${out}/${name}-inicio.png` });
  await p.locator('.open').first().tap(); await p.locator(court(2)).waitFor();
  await p.locator('[data-id=toggle]').tap(); await p.waitForTimeout(1200);
  const t0 = Date.now(); await touch(p, bench(3), court(2)); await p.locator(court(3)).waitFor(); check(`${name}: arrastar banco para campo`, (await has(p, bench(2))), ''); console.log(name, 'arrasto completo em', Date.now() - t0, 'ms');
  await touch(p, court(5), bench(6)); check(`${name}: arrastar campo para banco`, (await has(p, court(6))) && (await has(p, bench(5))));
  await touch(p, bench(4), [w - 3, 3]); check(`${name}: arrasto cancelado`, (await has(p, bench(4))));
  await touch(p, bench(4), court(3), 'touchCancel'); check(`${name}: arrasto interrompido pelo sistema`, (await has(p, bench(4))) && (await has(p, court(3))));
  await p.locator(court(7)).tap(); await p.locator(bench(8)).tap(); check(`${name}: dois toques`, await has(p, court(8)));
  if (name.startsWith('telemovel')) await p.waitForTimeout(2000);
  if (name === 'telemovel-deitado') { await btn(p, 'Mais').tap(); await btn(p, 'Múltipla').tap(); } else await p.locator('[data-id=multi]').tap();
  for (const s of [court(3), bench(2), court(6), bench(5)]) await p.locator(s).tap();
  if (name === 'ipad') await p.screenshot({ path: `${out}/${name}-multipla.png` });
  await p.locator('[data-id=confirm]').first().tap(); check(`${name}: múltipla`, (await has(p, court(2))) && (await has(p, court(5))));
  await touch(p, bench(10), court(1)); check(`${name}: guarda-redes avançado`, (await p.locator(`${court(10)} .role`).innerText()) === 'GR');
  await btn(p, 'Anular', true).tap(); check(`${name}: anular`, await has(p, court(1)));
  await p.waitForTimeout(2100); await p.screenshot({ path: `${out}/${name}-jogo.png` });
  const over = await p.evaluate(() => [...document.querySelectorAll('.card, .bar > *, aside > *, .tools > *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1; }).length); check(`${name}: tudo dentro do ecrã`, over === 0, over);
  const clip = await p.evaluate(() => [...document.querySelectorAll('.card')].filter((e) => { const b = e.getBoundingClientRect(), l = [...e.children].filter((c) => c.className !== 'ord').pop().getBoundingClientRect(); return l.bottom > b.bottom + 1; }).length); check(`${name}: textos dos cartões inteiros`, clip === 0, clip);
  if (name === 'ipad') { const up = await touch(p, bench(3), court(2), 'hold'); await p.waitForTimeout(100); await p.screenshot({ path: `${out}/ipad-arrastar.png` }); await up(); check('ipad: largar', await has(p, court(3))); }

  if (name === 'ipad') {
    await p.locator('.clock').tap(); await p.screenshot({ path: `${out}/ipad-relogio.png` }); const r0 = await p.locator('.bigclock').innerText(); await btn(p, '-5 s').tap(); await p.waitForTimeout(250); const r1 = await p.locator('.bigclock').innerText(); check('correção', r0 !== r1, `${r0} ${r1}`);
    await btn(p, '+5 s').tap(); await btn(p, 'Fechar').tap();
    // Cores: acertar o relógio soma tempo à rotação de quem está em campo.
    const tone = (n) => p.locator(court(n)).getAttribute('data-tone').then((t) => t || ''), at = async (m, sec) => { await p.locator('.clock').tap(); await p.getByLabel('Minutos').selectOption(m); await p.getByLabel('Segundos').selectOption(sec); await btn(p, 'Acertar', true).tap(); await btn(p, 'Fechar').tap(); await p.waitForTimeout(300); };
    check('cores: normal', (await tone(9)) === ''); await at('17', '30'); check('cores: amarelo aos 2 min', (await tone(9)) === 'warn' && (await tone(1)) === '', await tone(9)); await touch(p, bench(13), court(9)); await p.locator(court(13)).waitFor(); await at('16', '20'); await p.waitForTimeout(1900); check('cores: vermelho aos 3 min', (await tone(5)) === 'late' && (await tone(13)) === ''); await p.screenshot({ path: `${out}/ipad-cores.png` });
    await btn(p, 'Cores por tempo em campo').tap(); await p.getByLabel('Amarelo a partir de').selectOption('60'); await p.getByLabel('Vermelho a partir de').selectOption('300'); await p.getByRole('switch').tap(); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/ipad-limites.png` }); await btn(p, 'Fechar').tap(); check('cores: limites alterados', (await tone(5)) === 'warn' && (await tone(13)) === 'warn' && (await tone(1)) === 'warn', `${await tone(5)} ${await tone(13)} ${await tone(1)}`);
    await btn(p, 'Histórico').tap(); await p.locator('.hist button').first().waitFor(); await p.screenshot({ path: `${out}/ipad-historico.png` }); await btn(p, 'Inserir esquecida').tap(); await p.screenshot({ path: `${out}/ipad-editor.png` }); await btn(p, 'Fechar').tap(); await btn(p, 'Fechar').tap();
    // Fecho abrupto com o relógio a contar, sem Internet.
    await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(800); const before = await p.locator('[data-id=count]').first().innerText();
    await ctx.setOffline(true); server.closeAllConnections(); await p.close(); const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push('JS: ' + e.message)); await q.waitForTimeout(3000); await q.goto(URL_);
    await q.getByText('Que tempo mostra o marcador oficial?').waitFor(); check('limites guardados', (await q.evaluate(() => localStorage.getItem('fep:yellow'))) === '60'); check('abre sem Internet e pede o tempo do marcador', true); await q.screenshot({ path: `${out}/ipad-recuperar.png` });
    await btn(q, 'Continuar parado').tap(); await q.locator('.shade').waitFor({ state: 'detached' }); check('substituições recuperadas', (await q.locator('[data-id=count]').first().innerText()) === before);
    await btn(q, 'Sair do jogo').tap(); await q.getByText('Terminado').first().waitFor(); await q.locator('.open', { hasText: 'Adversário Simulado' }).tap(); check('relatório: 200 minutos', (await q.locator('[data-id=sum]').innerText()) === '200:00'); await q.screenshot({ path: `${out}/ipad-relatorio.png` });
    for (const [t, f] of [['Gráficos', 'graficos'], ['Linha de tempo', 'tempo'], ['Quartetos', 'quartetos']]) { await btn(q, t, true).tap(); await q.screenshot({ path: `${out}/ipad-${f}.png`, fullPage: true }); }
    await btn(q, 'Exportar').tap(); await q.screenshot({ path: `${out}/ipad-exportar.png` });
    await q.evaluate(() => { navigator.canShare = () => false; });
    for (const [b, n] of [['Exportar XML', 'xml'], ['Exportar PDF', 'pdf'], ['Quintetos', 'csv'], ['Exportar JSON', 'json']]) { const d = q.waitForEvent('download'); await q.locator('.sheet').getByRole('button', { name: b, exact: true }).tap(); const f = await d; await f.saveAs(`${out}/exemplo.${n}`); check(`exportar ${n}`, f.suggestedFilename().endsWith('.' + n), f.suggestedFilename()); }
    await btn(q, 'Fechar').tap(); await btn(q, 'Voltar').tap();
    // Equipa, fotografia e criação de jogo.
    await btn(q, 'Equipas').tap(); await btn(q, 'Nova equipa').tap(); await q.locator('.alert input').fill('Portugal Teste'); await btn(q, 'Criar', true).tap();
    for (let i = 1; i <= 6; i++) { await btn(q, 'Novo jogador').tap(); await q.getByLabel('Nome completo').fill(`Jogador Nome${i}`); if (i === 1) { await q.getByLabel('Posição').selectOption('goalkeeper'); await q.locator('input[type=file]').setInputFiles('public/icons/512.png'); await btn(q, 'Usar').waitFor(); await q.waitForTimeout(300); await touch(q, '.crop', [600, 500]); await q.screenshot({ path: `${out}/ipad-recorte.png` }); await btn(q, 'Usar').tap(); await q.locator('.photoedit img').waitFor(); } await btn(q, 'Guardar', true).tap(); await q.locator('.sheet').waitFor({ state: 'detached' }); }
    check('jogadores criados', (await q.locator('.tile[data-number]').count()) === 6); check('fotografia guardada', (await q.locator('.tile img').count()) === 1); await q.screenshot({ path: `${out}/ipad-equipa.png` });
    // Cópia de segurança: guardar, apagar tudo e repor.
    await btn(q, 'Definições').tap(); await q.evaluate(() => { navigator.canShare = () => false; }); const g = btn(q, 'Guardar cópia'), d = q.waitForEvent('download'); await q.waitForTimeout(500); await g.tap(); await (await d).saveAs(`${out}/copia.json`); await q.screenshot({ path: `${out}/ipad-definicoes.png`, fullPage: true });
    await btn(q, 'Início').tap(); await btn(q, 'Novo jogo').tap(); await q.locator('.form select').first().selectOption({ label: 'Portugal Teste' }); await q.getByLabel('Adversário').fill('Espanha'); await btn(q, 'Seguinte').tap(); await btn(q, 'Seguinte').tap(); for (let i = 1; i <= 5; i++) await q.locator('.tile').first().tap(); await q.screenshot({ path: `${out}/ipad-cinco.png` }); await btn(q, 'Abrir jogo').tap(); await q.locator(court(1)).waitFor(); check('novo jogo com fotografia em campo', (await q.locator(`${court(1)} img`).count()) === 1);
    await ctx.setOffline(false);
    const [c2, r] = await open(w, h); await btn(r, 'Definições').tap(); await r.locator('input[type=file]').setInputFiles(`${out}/copia.json`); await btn(r, 'Repor', true).last().tap(); await r.getByText('Reposto: 2 equipa(s) e 2 jogo(s).').waitFor(); await btn(r, 'OK').tap(); await btn(r, 'Equipas').tap(); check('cópia reposta noutro dispositivo', (await r.getByText('Portugal Teste').count()) > 0); await c2.close();
  }
  await ctx.close();
}
} catch (e) { errors.push(String(e.stack).slice(0, 900)); for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${out}/erro.png` }).catch(() => {}); }
await browser.close(); server.close();
console.log(`${passed} verificações passaram`, errors.length ? 'ERROS: ' + errors.join(' | ') : 'sem erros'); process.exit(errors.length ? 1 : 0);
