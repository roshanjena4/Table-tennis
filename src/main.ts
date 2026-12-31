import { Game } from './core/Game';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
const uiRoot = document.querySelector<HTMLElement>('#ui');
if (!canvas || !uiRoot) throw new Error('Page markup is incomplete');

function boot(target: HTMLCanvasElement, ui: HTMLElement): void {
  let game: Game;
  try {
    game = new Game(target, ui);
  } catch (e) {
    console.error(e);
    ui.textContent = 'Ping Pong 3D needs WebGL. Turn on hardware acceleration or try another browser.';
    ui.style.cssText = 'display:grid;place-content:center;padding:24px;text-align:center';
    return;
  }
  game.start().catch((e: unknown) => {
    console.error(e);
    game.showError('Some game files did not load. Check your connection and try again.');
  });
  if (import.meta.env.DEV) Object.assign(window, { __game: game });
  import.meta.hot?.dispose(() => game.dispose());
}

// The arena banners are drawn to canvas, so their font has to be ready first (but never block on it).
const font = document.fonts.load('700 62px "Saira Condensed"').catch(() => []);
const timeout = new Promise((resolve) => { setTimeout(resolve, 1500); });
void Promise.race([font, timeout]).then(() => boot(canvas, uiRoot));
