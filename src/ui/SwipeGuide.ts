import { tr } from '../i18n/locale';
import { $, show } from './dom';

/** What a rider can do with two fingers. */
export type Move = 'run' | 'pace' | 'drift';

/** How long the tour before a race stays on each move (ms). */
const TOUR_MS = 1850;
const TOUR: [Move, string][] = [
  ['run', 'Swipe down in turn to run'],
  ['pace', 'Tap in turn to pace'],
  ['drift', 'Swipe sideways to drift'],
];

const TIP = '<i class="pd-tip"><b></b></i>';
/** A thick neon arrow that draws itself: a shaft and its head, once in colour and once as the white core. */
const arrow = (cls: string, box: string, shaft: string, head: string) => {
  const lines = `<path class="shaft" pathLength="1" d="${shaft}"/><path class="head" d="${head}"/>`;
  return `<svg class="pd-arrow ${cls}" viewBox="${box}"><g class="glow">${lines}</g><g class="core">${lines}</g></svg>`;
};
const DOWN = arrow('down', '0 0 100 210', 'M50 20V178', 'M20 148 50 182 80 148');
const POINT = arrow('point', '0 0 100 90', 'M50 12V66', 'M26 46 50 72 74 46');
const LEFT = arrow('to-l', '0 0 170 100', 'M150 50H26', 'M56 20 22 50 56 80');
const RIGHT = arrow('to-r', '0 0 170 100', 'M20 50H144', 'M114 20 148 50 114 80');

/**
 * Big neon arrows over the race view that show a finger what to do: swipe down left and right in turn, tap
 * left and right in turn, or swipe sideways. The practice run shows the move being taught; before a race they
 * go through all three. They never block a finger.
 */
export class SwipeGuide {
  static readonly template = /* html */ `
<div id="swipe-guide" class="swipe-guide hidden" aria-hidden="true"><div class="pd-moves" id="sg-moves"></div><p class="pd-caption" id="sg-caption"></p></div>`;

  private timer = 0;

  /** One move, until told otherwise. */
  show(move: Move) {
    this.hide();
    this.draw(move, '');
  }

  /** All the moves, one after the other with a line of text, until hidden. */
  tour() {
    if (this.timer) return;
    let i = 0;
    const next = () => this.draw(...TOUR[i++ % TOUR.length]);
    next();
    this.timer = window.setInterval(next, TOUR_MS);
  }

  hide() {
    clearInterval(this.timer);
    this.timer = 0;
    show('swipe-guide', false);
  }

  private draw(move: Move, caption: string) {
    const lane = (side: 'l' | 'r', art: string, label: string) => `<span class="pd-lane ${side}">${art}${TIP}<em>${tr(label)}</em></span>`;
    $('sg-moves').className = `pd-moves ${move}`;
    $('sg-moves').innerHTML =
      move === 'run' ? lane('l', DOWN, 'Swipe') + lane('r', DOWN, 'Swipe')
      : move === 'pace' ? lane('l', POINT, 'Tap') + lane('r', POINT, 'Tap')
      : lane('l', LEFT, 'Swipe') + lane('r', RIGHT, 'Swipe');
    $('sg-caption').textContent = caption && tr(caption);
    show('swipe-guide', true);
  }
}
