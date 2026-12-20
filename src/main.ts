import './fonts/fonts.css'; // Fredoka + Tajawal, served from src/fonts (same as Shabra-Qamar)
import './styles/index.css';
import { Game } from './Game';

const game = new Game(document.getElementById('app')!, document.getElementById('ui')!);
void game.start();

// handy for poking at the game from the browser console during development
if (import.meta.env.DEV) (window as unknown as { game: Game }).game = game;
