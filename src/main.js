import { Game } from './core/Game.js';

const canvas = document.getElementById('game-canvas');
const fatal = document.getElementById('fatal');

function showFatal(msg) {
  fatal.textContent = msg;
  fatal.classList.remove('hidden');
}

window.addEventListener('error', (e) => console.error('Uncaught:', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => console.error('Unhandled rejection:', e.reason));

const game = new Game(canvas);
window.__game = game; // handy for debugging / automated tests

game.init().catch((err) => {
  console.error(err);
  showFatal(
    'Failed to start the game.\n\n' + (err && err.stack ? err.stack : String(err)) +
    '\n\nCheck that your browser supports WebAssembly and Canvas 2D.',
  );
});
