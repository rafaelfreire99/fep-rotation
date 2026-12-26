// Importação de Excel e CSV num navegador real. Uso: node tests/import.mjs <pasta com ficheiros de teste> <pasta para capturas>
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const [dir, out] = process.argv.slice(2), srv = spawn('npx', ['vite', 'preview', '--port', '4196', '--strictPort'], { stdio: 'ignore', detached: true }); await new Promise((r) => setTimeout(r, 6000));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), bad = []; let n = 0;
const ok = (t, c, x = '') => { c ? n++ : (bad.push(t), console.log('FALHOU', t, x)); };
try {
  for (const file of ['cheio.xlsx', 'lo/cheio.xlsx']) {
    const c = await b.newContext({ viewport: { width: 1194, height: 834 }, hasTouch: true, locale: 'pt-PT' }); c.setDefaultTimeout(8000); const p = await c.newPage(); p.on('pageerror', (e) => bad.push(e.message));
    const btn = (t) => p.getByRole('button', { name: t, exact: true }).last(), load = async (f) => { await btn('Importar Excel').tap(); await p.locator('.sheet input[type=file]').setInputFiles(`${dir}/${f}`); await p.getByText('Confirmar importação').waitFor(); };
    await p.goto('http://localhost:4196/'); await btn('Equipas').tap(); await load(file);
    const t = await p.locator('.sheet').innerText(); if (file === 'cheio.xlsx') await p.screenshot({ path: `${out}/importar.png` });
    ok(file + ' nome', (await p.locator('.sheet input.field').inputValue()) === 'Portugal Teste XL'); ok(file + ' jogadores', (await p.locator('[data-import]').count()) === 7, await p.locator('[data-import]').count());
    ok(file + ' fotografias na linha certa', (await p.locator('[data-import="1"] img').count()) === 1 && (await p.locator('[data-import="7"] img').count()) === 1 && (await p.locator('[data-import] img').count()) === 2);
    ok(file + ' erros', t.includes('o n.º 7 já aparece') && t.includes('"x" não é um número') && t.includes('Mau inclui o guarda-redes'), t);
    await btn('Guardar').tap(); await btn('OK').tap(); ok(file + ' equipa', (await p.locator('.tile[data-number]').count()) === 7 && (await p.locator('.tile img').count()) === 2 && (await p.locator('.quartet').count()) === 1);
    if (file !== 'cheio.xlsx') { await c.close(); continue; }
    await p.screenshot({ path: `${out}/importada.png` });
    // Atualização com imagens dentro das células e outro modelo de colunas.
    await load('celula.xlsx'); await p.screenshot({ path: `${out}/atualizar.png` }); const u = await p.locator('.sheet').innerText(); ok('atualização', u.includes('2 jogador(es) novo(s), 1 atualizado(s)') && u.includes('"libero" não é uma posição'), u); ok('imagens na célula', (await p.locator('[data-import] img').count()) === 3);
    await btn('Guardar').tap(); await btn('OK').tap(); ok('sem apagar nem duplicar', (await p.locator('.tile[data-number]').count()) === 9 && (await p.locator('.quartet').count()) === 1);
    await p.locator('.tile[data-number="7"]').tap(); ok('campos vazios mantêm o que havia', (await p.getByLabel('Nome curto').inputValue()) === 'Salvador' && (await p.getByLabel('Nome completo').inputValue()) === 'Salvador Reis Novo'); await btn('Fechar').tap();
    await load('lista.csv'); ok('CSV', (await p.locator('.sheet').innerText()).includes('2 jogador(es) novo(s)')); await btn('Fechar').tap();
    await btn('Importar Excel').tap(); await p.locator('.sheet input[type=file]').setInputFiles('package.json'); await p.getByText('não é um Excel .xlsx válido').waitFor(); ok('ficheiro errado', true); await btn('OK').tap();
    await p.evaluate(() => { navigator.canShare = () => false; }); const d = p.waitForEvent('download'); await btn('Obter modelo Excel').tap(); ok('modelo', (await d).suggestedFilename().endsWith('.xlsx')); await c.close();
  }
} catch (e) { bad.push(String(e.stack).slice(0, 600)); for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${out}/erro.png` }); }
await b.close(); try { process.kill(-srv.pid); } catch { /* a porta já estava servida */ } console.log(`${n} verificações passaram`, bad.length ? 'ERROS: ' + bad.join(' | ') : 'sem erros'); process.exit(bad.length ? 1 : 0);
