import './px';
import { render } from 'preact';
import './style.css';
import * as db from './db';
import { A, applyTheme, deviceClock, go, notify, openMatch, refresh, reload, useApp } from './ui/app';
import { Dialogs } from './ui/parts';
import { Game } from './ui/game';
import { Home, Matches, Settings, Setup, TeamPage, Teams } from './ui/pages';
import { ReportPage } from './ui/report';
// App instalada no iPhone ou iPad: o conteúdo começa por baixo da barra das horas (ver --st no estilo).
if ((navigator as { standalone?: boolean }).standalone === true && navigator.maxTouchPoints > 1) document.documentElement.dataset.app = Math.min(screen.width, screen.height) >= 700 ? 'ipad' : 'iphone';

function App() {
  const a = useApp(), r = a.route;
  if (!a.ready) return <main class="page"><p class="soft">A abrir...</p><Dialogs /></main>;
  if (r.v === 'game' && a.session) return <><Game key={r.id} s={a.session} /><Dialogs /></>;
  const nav = (['home', 'teams', 'matches', 'settings'] as const).map((v, i) => <button key={v} class={r.v === v || (v === 'teams' && r.v === 'team') ? 'on' : ''} aria-current={r.v === v ? 'page' : undefined} onClick={() => go({ v })}>{['Início', 'Equipas', 'Jogos', 'Definições'][i]}</button>);
  return <>{r.v === 'home' ? <Home /> : r.v === 'teams' ? <Teams /> : r.v === 'team' ? <TeamPage id={r.id} /> : r.v === 'matches' ? <Matches /> : r.v === 'settings' ? <Settings /> : r.v === 'setup' ? <Setup /> : r.v === 'report' && a.session ? <ReportPage s={a.session} /> : null}
    {r.v !== 'setup' && r.v !== 'report' && <nav class="tabs">{nav}</nav>}<Dialogs /></>;
}
applyTheme();
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
document.addEventListener('visibilitychange', () => (document.hidden ? deviceClock.onHide() : deviceClock.onShow()), true);
document.addEventListener('gesturestart', (e) => e.preventDefault());
// Onde se arrasta só contam os nossos gestos: senão o navegador julga que foi um deslize e ignora o toque seguinte.
document.addEventListener('touchstart', (e) => { if ((e.target as Element).closest?.('.card, .crop')) e.preventDefault(); }, { passive: false });
render(<App />, document.getElementById('app')!);

void (async () => {
  try {
    await db.loadPhotos(); await reload();
    A.persisted = (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false;
  } catch { notify('Não foi possível abrir os dados guardados. Fecha a app e abre-a de novo; se continuar, confirma que não estás em navegação privada.'); }
  A.ready = true; refresh();
  // Se a app fechou a meio de um jogo, volta a abri-lo.
  let open: string | null = null;
  try { open = localStorage.getItem('fep:open'); } catch { /* opcional */ }
  if (open && A.matches.some((m) => m.match.id === open && m.phase !== 'finished' && !m.damaged)) await openMatch(open, 'game');
})();

try {
 if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('./sw.js').then((reg) => {
    const ready = () => { const w = reg.waiting; if (w && navigator.serviceWorker.controller) { A.update = () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); w.postMessage('update'); }; refresh(); } };
    ready();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', ready));
  }).catch(() => {});
}
} catch { /* página de experiência: sem uso offline */ }
