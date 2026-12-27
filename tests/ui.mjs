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
  // Tocar no relógio pára e retoma; largar com a fotografia (e não o dedo) por cima de quem sai também troca.
  const running = () => p.locator('.clock.run').count().then((x) => x === 1); await p.locator('.clock').tap(); const off = !(await running()); await p.locator('.clock').tap(); check(`${name}: tocar no relógio`, off && (await running()));
  for (const [n, o] of [[6, 5], [5, 6]]) { const q = await p.locator(court(o)).boundingBox(); await touch(p, bench(n), [q.x + q.width / 2, q.y + q.height + 25]); check(`${name}: largar com a fotografia (${n})`, await has(p, court(n))); }
  await touch(p, court(5), bench(6)); check(`${name}: arrastar campo para banco`, (await has(p, court(6))) && (await has(p, bench(5))));
  await touch(p, bench(4), [w - 3, 3]); check(`${name}: arrasto cancelado`, (await has(p, bench(4))));
  await touch(p, bench(4), court(3), 'touchCancel'); check(`${name}: arrasto interrompido pelo sistema`, (await has(p, bench(4))) && (await has(p, court(3))));
  await p.locator(court(7)).tap(); await p.locator(bench(8)).tap(); check(`${name}: dois toques`, await has(p, court(8)));
  if (name.startsWith('telemovel')) await p.waitForTimeout(2000);
  { const m = await p.locator('[data-id=multi]').boundingBox(), v = p.viewportSize(); const f = await p.locator('.field-area').boundingBox(), over = await p.evaluate(() => { const a = document.querySelector('[data-id=multi]').getBoundingClientRect(); return [...document.querySelectorAll('[data-slot]')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top; }).length; }); check(`${name}: múltipla dentro do campo, em baixo, sem tapar jogadores`, m.x > f.x && m.y > f.y + f.height * 0.7 && m.x + m.width < f.x + f.width && m.y + m.height < f.y + f.height && m.width > m.height * 2 && over === 0, JSON.stringify([m, f, over])); if (name !== 'telemovel-deitado') { const [g, e] = [await p.locator('[data-id=toggle]').boundingBox(), await p.locator('[data-id=end]').boundingBox()]; check(`${name}: fim por baixo da pausa`, e.y >= g.y + g.height && Math.abs(e.x - g.x) < 2, JSON.stringify([g, e])); const bar = await p.locator('.bar, .head-tv').boundingBox(), ck = await p.locator('.clock').boundingBox(); check(`${name}: botões dentro da barra`, e.y + e.height <= bar.y + bar.height + 1 && ck.x + ck.width <= g.x && ck.y < e.y + e.height && ck.y + ck.height > g.y, JSON.stringify([bar, ck, g, e])); } } await p.locator('[data-id=multi]').tap();
  for (const s of [court(3), bench(2), court(6), bench(5)]) await p.locator(s).tap();
  if (name === 'ipad') await p.screenshot({ path: `${out}/${name}-multipla.png` });
  await p.locator('[data-id=confirm]').first().tap(); check(`${name}: múltipla`, (await has(p, court(2))) && (await has(p, court(5))));
  await touch(p, bench(10), court(1)); check(`${name}: guarda-redes avançado`, (await p.locator(`${court(10)} :is(.role, .gr)`).innerText()).startsWith('GR'));
  await btn(p, 'Anular', true).tap(); check(`${name}: anular`, await has(p, court(1)));
  await p.waitForTimeout(2100); await p.screenshot({ path: `${out}/${name}-jogo.png` });
  const cover = await p.evaluate(() => { const l = [...document.querySelectorAll('.bar > *')].map((e) => e.getBoundingClientRect()); return l.some((a, i) => l.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)); }); check(`${name}: barra sem sobreposições`, !cover); const over = await p.evaluate(() => [...document.querySelectorAll('.card, .bar > *, .head-tv > *, .acts4 > *, aside > *, .tools > *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1; }).length); check(`${name}: tudo dentro do ecrã`, over === 0, over);
  const clip = await p.evaluate(() => [...document.querySelectorAll('.card')].filter((e) => { const b = e.getBoundingClientRect(), l = [...e.querySelectorAll('.nm,.two,.bt,.ago,.plate>*')].map((c) => c.getBoundingClientRect().bottom); return Math.max(...l) > b.bottom + 1; }).length); check(`${name}: textos dos cartões inteiros`, clip === 0, clip);
  if (name === 'ipad') { const up = await touch(p, bench(3), court(2), 'hold'); await p.waitForTimeout(100); await p.screenshot({ path: `${out}/ipad-arrastar.png` }); await up(); check('ipad: largar', await has(p, court(3))); }

  if (name.startsWith('ipad')) {
    // Quartetos à vista e a um toque; guardar o que está em campo; guarda-redes avançado automático.
    const vis = await p.evaluate(() => { const m = (document.querySelector('.quarts') ?? document.querySelector('.qrow')).getBoundingClientRect(); return [...document.querySelectorAll('.quart')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom <= m.bottom + 1 && r.right <= m.right + 1; }).length; }); check(`${name}: quartetos visíveis`, vis === 2, vis);
    await p.locator('[data-quartet="Quarteto B"]').tap(); check(`${name}: quarteto em campo`, (await has(p, court(3))) && (await has(p, court(11))) && (await has(p, '.quart.on'))); await btn(p, 'Anular', true).tap(); await p.waitForTimeout(150);
    if (name !== 'ipad-alto') { await p.locator('[data-id=save-quartet]').tap(); await p.locator('.alert input').fill('Pressão alta'); await btn(p, 'Guardar', true).tap(); check(`${name}: guardar quarteto`, await has(p, '[data-quartet="Pressão alta"].on')); }
    await touch(p, bench(10), court(1)); const fx = await p.locator('[data-slot="1"]').getAttribute('data-court'); await touch(p, court(fx), court(10)); await p.waitForTimeout(150); check(`${name}: quem vai para a baliza é GR avançado`, (await p.locator(`${court(fx)} .gr`).count()) === 1 && (await p.locator('.gr').count()) === 1);
    await touch(p, bench(1), court(9)); await p.waitForTimeout(150); check(`${name}: guarda-redes volta à baliza`, (await p.locator('[data-slot="0"]').getAttribute('data-court')) === '1' && (await p.locator('.gr').count()) === 0); await btn(p, 'Anular', true).tap(); await btn(p, 'Anular', true).tap(); await p.waitForTimeout(150);
    if ((await p.locator('[data-slot="0"]').getAttribute('data-court')) !== '1') await touch(p, court(1), '[data-slot="0"]'); await p.waitForTimeout(150);
  }
  // Virar o campo, expulsão com contagem de 2 minutos e reposição.
  const more = async () => { await btn(p, 'Opções').tap(); }, mid = async (n) => { const b = await p.locator(court(n)).boundingBox(); return [b.x, b.y]; };
  const g0 = await mid(1); await more(); await btn(p, 'Virar o campo').tap(); await p.waitForTimeout(250); if (await p.locator('.sheet').count()) await btn(p, 'Fechar').tap(); const g1 = await mid(1); check(`${name}: virar o campo`, Math.hypot(g0[0] - g1[0], g0[1] - g1[1]) > 100); await p.screenshot({ path: `${out}/${name}-virado.png` }); { const hit = await p.evaluate(() => { const a = document.querySelector('[data-id=multi]').getBoundingClientRect(); return [...document.querySelectorAll('[data-slot]')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top; }).length; }); check(`${name}: múltipla livre com o campo virado`, hit === 0, hit); }
  { const q = await p.locator(court(9)).boundingBox(); await touch(p, bench(11), [q.x + q.width / 2, q.y + q.height / 2]); check(`${name}: arrastar com o campo virado`, await has(p, court(11))); await btn(p, 'Anular', true).tap(); }
  await more(); await btn(p, 'Virar o campo').tap(); if (await p.locator('.sheet').count()) await btn(p, 'Fechar').tap();
  await p.locator(court(9)).tap(); await btn(p, 'Expulso', true).tap(); await p.waitForTimeout(400); check(`${name}: contagem da expulsão`, /Expulso\s*[12]:/.test(await p.locator('.vacant').innerText()), await p.locator('.vacant').innerText().catch(() => '')); await p.waitForTimeout(2700); await p.screenshot({ path: `${out}/${name}-expulsao.png` });
  await btn(p, 'Anular', true).tap(); check(`${name}: anular expulsão`, await has(p, court(9)));
  // Golos, faltas, descontos e expulsões das duas equipas.
  {
    const id = (k) => p.locator(`[data-id=${k}]`), run = async () => { if (!(await p.locator('.clock.run').count())) await p.locator('.clock').tap(); }, clean = async () => { for (let i = 0; i < 12 && !(await btn(p, 'Anular', true).isDisabled()); i++) { await btn(p, 'Anular', true).tap(); await p.waitForTimeout(60); if ((await id('goal-us').innerText()).includes('0') && (await id('goal-them').innerText()).includes('0') && (await p.locator('.vacant').count()) === 0 && (await id('red-them').getAttribute('data-state')) !== 'active') break; } };
    await run(); await id('goal-us').tap(); await p.getByText('Quem marcou?').waitFor(); check(`${name}: golo pára o relógio`, (await p.locator('.clock.run').count()) === 0); await p.locator('[data-pick="9"]').tap(); check(`${name}: golo nosso`, (await id('goal-us').innerText()).includes('1'));
    for (let i = 0; i < 5; i++) await id('foul-us').tap(); await p.waitForTimeout(100); check(`${name}: 5 faltas`, (await p.locator('.foul.limit').count()) === 1 && (await id('foul-us').innerText()).includes('5'));
    if (name === 'telemovel') { await btn(p, 'Opções').tap(); await id('more-timeout-us').tap(); } else await id('timeout-us').tap(); await p.waitForTimeout(3000); check(`${name}: desconto a contar`, await has(p, 'text=/^Desconto 00:5/'));
    await run(); await p.locator(court(9)).tap(); await btn(p, 'Expulso', true).tap(); await p.waitForTimeout(150); check(`${name}: expulsão pára o relógio`, (await p.locator('.clock.run').count()) === 0); check(`${name}: contagem visível`, /[12]:\d\d/.test(await id('red-us').innerText()) && (await id('red-us').getAttribute('data-state')) === 'active');
    await id('red-us').tap(); await p.locator('.sheet [data-pick="5"]').tap(); await p.waitForTimeout(200); check(`${name}: dois expulsos`, (await p.locator('.vacant').count()) === 2 && (await id('red-us').getAttribute('data-n')) === '2'); await run(); await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/${name}-dois-expulsos.png` }); const cutText = await p.evaluate(() => [...document.querySelectorAll('.sb, .facts > div, .vacant, .acts4 .ic')].filter((e) => { const r = e.getBoundingClientRect(); return [...e.children].some((c) => { const q = c.getBoundingClientRect(); return q.width && (q.left < r.left - 1 || q.right > r.right + 1 || c.scrollWidth > c.clientWidth + 2); }); }).map((e) => e.textContent)); check(`${name}: marcador sem textos cortados`, cutText.length === 0, cutText.join('|'));
    // Entrar antes do tempo pede confirmação; um golo sofrido em inferioridade abre logo a escolha de quem entra.
    await touch(p, bench(10), '.vacant'); check(`${name}: aviso antes do tempo`, await has(p, 'text=Ainda em inferioridade')); await btn(p, 'Fechar').tap();
    await id('goal-them').tap(); await p.getByText('Quem entra?').waitFor(); await p.locator('[data-pick="10"]').tap(); await p.waitForTimeout(400); check(`${name}: golo sofrido repõe um`, (await has(p, court(10))) && (await p.locator('.vacant').count()) === 1 && (await id('red-us').getAttribute('data-state')) === 'active');
    await id('red-them').tap(); await id('confirm-red').tap(); await p.waitForTimeout(150); check(`${name}: adversário expulso`, /[12]:\d\d/.test(await id('red-them').innerText()));
    await id('goal-them').tap(); await p.waitForTimeout(400); check(`${name}: 4x4, golo não repõe`, (await p.locator('.vacant').count()) === 1 && (await p.locator('.sheet').count()) === 0);
    await clean(); await run(); check(`${name}: tudo anulado`, (await p.locator('.vacant').count()) === 0 && (await has(p, court(9))), await p.locator('.vacant').count());
    // Guarda-redes expulso.
    await p.locator(court(1)).tap(); await btn(p, 'Expulso', true).tap(); await p.getByText('para a baliza. Quem sai?').waitFor(); await p.locator('.sheet [data-pick="9"]').tap(); await p.waitForTimeout(200); check(`${name}: guarda-redes expulso`, (await p.locator('[data-slot="0"]').getAttribute('data-court')) === '12' && (await p.locator('.vacant').count()) === 1); await btn(p, 'Anular', true).tap(); check(`${name}: repõe o guarda-redes`, await has(p, court(1)));
    await run();
  }
  if (name === 'ipad') {
    await p.locator('[data-id=adjust]').tap(); await p.screenshot({ path: `${out}/ipad-relogio.png` }); const r0 = await p.locator('.bigclock').innerText(); await btn(p, '-5 s').tap(); await p.waitForTimeout(250); const r1 = await p.locator('.bigclock').innerText(); check('correção', r0 !== r1, `${r0} ${r1}`);
    await btn(p, '+5 s').tap(); await btn(p, 'Fechar').tap();
    // Cores: acertar o relógio soma tempo à rotação de quem está em campo.
    const tone = (n) => p.locator(court(n)).getAttribute('data-tone').then((t) => t || ''), at = async (m, sec) => { await p.locator('[data-id=adjust]').tap(); await p.getByLabel('Minutos').selectOption(m); await p.getByLabel('Segundos').selectOption(sec); await btn(p, 'Acertar', true).tap(); await btn(p, 'Fechar').tap(); await p.waitForTimeout(300); };
    check('cores: normal', (await tone(9)) === ''); await at('17', '30'); check('cores: amarelo aos 2 min', (await tone(9)) === 'warn' && (await tone(1)) === '', await tone(9)); await touch(p, bench(13), court(9)); await p.locator(court(13)).waitFor(); await at('16', '20'); await p.waitForTimeout(1900); check('cores: vermelho aos 3 min', (await tone(5)) === 'late' && (await tone(13)) === ''); await p.screenshot({ path: `${out}/ipad-cores.png` });
    await btn(p, 'Opções').tap(); await p.getByLabel('Amarelo a partir de').selectOption('60'); await p.getByLabel('Vermelho a partir de').selectOption('300'); await p.getByRole('switch').tap(); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/ipad-limites.png` }); await btn(p, 'Fechar').tap(); check('cores: limites alterados', (await tone(5)) === 'warn' && (await tone(13)) === 'warn' && (await tone(1)) === 'warn', `${await tone(5)} ${await tone(13)} ${await tone(1)}`);
    await btn(p, 'Opções').tap(); await btn(p, 'Corrigir registos').tap(); await p.locator('.hist button').first().waitFor(); await p.screenshot({ path: `${out}/ipad-historico.png` }); await btn(p, 'Inserir esquecida').tap(); await p.screenshot({ path: `${out}/ipad-editor.png` }); await btn(p, 'Fechar').tap(); await btn(p, 'Fechar').tap();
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
    await btn(q, 'Início').tap(); await btn(q, 'Definições').tap(); await q.evaluate(() => { navigator.canShare = () => false; }); const g = btn(q, 'Guardar cópia'), d = q.waitForEvent('download'); await q.waitForTimeout(500); await g.tap(); await (await d).saveAs(`${out}/copia.json`); await q.screenshot({ path: `${out}/ipad-definicoes.png`, fullPage: true });
    await btn(q, 'Início').tap(); await btn(q, 'Novo jogo').tap(); await q.locator('.form select').first().selectOption({ label: 'Portugal Teste' }); await q.getByLabel('Adversário').fill('Espanha'); await btn(q, 'Seguinte').tap(); await btn(q, 'Seguinte').tap(); for (let i = 1; i <= 5; i++) await q.locator('.tile').first().tap(); await q.screenshot({ path: `${out}/ipad-cinco.png` }); await btn(q, 'Abrir jogo').tap(); await q.locator(court(1)).waitFor(); check('novo jogo com fotografia em campo', (await q.locator(`${court(1)} img`).count()) === 1);
    // Segundo jogo da mesma equipa: vem preenchido com o anterior.
    await q.locator('.game').waitFor(); const gk = async () => (await q.locator('[data-slot="0"]').boundingBox()).x, x1 = await gk(), end = async (b) => { await q.locator('.clock').tap(); await q.waitForTimeout(400); await btn(q, 'Fim parte / jogo').tap(); await btn(q, b).tap(); };
    await q.screenshot({ path: `${out}/ipad-antes.png` }); await q.locator('.clock').tap(); await q.waitForTimeout(300); await q.locator('.clock').tap(); check('parado há', await has(q, 'text=Parado há')); await end('Terminar a parte'); await q.waitForTimeout(300); check('campo vira na 2.ª parte', (await gk()) > x1 + 200); await end('Terminar o jogo');
    await btn(q, 'Sair do jogo').tap(); check('aviso de cópia em falta', await has(q, 'text=Há 1 jogo sem cópia de segurança')); await btn(q, 'Novo jogo').tap(); await q.locator('.form select').first().selectOption({ label: 'Portugal Teste' }); await q.getByLabel('Adversário').fill('França'); await btn(q, 'Seguinte').tap(); check('jogo novo igual ao último', await q.getByText('Igual ao último jogo (Espanha)').count() === 1); await btn(q, 'Seguinte').tap(); check('cinco já escolhido', !(await btn(q, 'Abrir jogo').isDisabled())); await q.screenshot({ path: `${out}/ipad-repetir.png` });
    await ctx.setOffline(false);
    const [c2, r] = await open(w, h); await btn(r, 'Definições').tap(); await r.locator('input[type=file]').setInputFiles(`${out}/copia.json`); await btn(r, 'Repor', true).last().tap(); await r.getByText('Reposto: 2 equipa(s) e 2 jogo(s).').waitFor(); await btn(r, 'OK').tap(); await btn(r, 'Equipas').tap(); check('cópia reposta noutro dispositivo', (await r.getByText('Portugal Teste').count()) > 0); await c2.close();
  }
  if (name !== 'ipad') { await p.locator('.clock').tap(); await p.waitForTimeout(2800); await p.screenshot({ path: `${out}/${name}-parado.png` }); }
  await ctx.close();
}
  {
    // App instalada no iPad: tudo começa por baixo da barra das horas, sem nada cortado em baixo, também no tema claro.
    const c3 = await browser.newContext({ viewport: { width: 1080, height: 810 }, hasTouch: true, locale: 'pt-PT' }), w = await c3.newPage(); w.setDefaultTimeout(8000);
    await w.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true }); Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }); });
    await w.goto(URL_); await btn(w, 'Experimentar com dados fictícios').tap(); await w.getByText('Por iniciar').first().waitFor(); check('barra das horas livre no início', await w.evaluate(() => document.querySelector('h1').getBoundingClientRect().top >= 36));
    await w.locator('.open').first().tap(); await w.locator('.head-tv').waitFor(); await w.waitForTimeout(300); const m = await w.evaluate(() => [document.querySelector('.head-tv').getBoundingClientRect().top, Math.max(...[...document.querySelectorAll('[data-bench]')].map((e) => e.getBoundingClientRect().bottom)), innerHeight, getComputedStyle(document.body, '::before').height]); check('barra das horas livre no jogo', m[0] >= 36 && m[1] <= m[2] && parseFloat(m[3]) >= 32, m.join(' ')); await c3.close();
  }
} catch (e) { errors.push(String(e.stack).slice(0, 900)); for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${out}/erro.png` }).catch(() => {}); }
await browser.close(); server.close();
console.log(`${passed} verificações passaram`, errors.length ? 'ERROS: ' + errors.join(' | ') : 'sem erros'); process.exit(errors.length ? 1 : 0);
