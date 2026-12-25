import { isFullscreen } from '../util/fullscreen';
import { isBack } from './keys';

/** Entries kept on top of the page's own in the browser's history, for Back to use up instead of the page: two, for a quick second press. */
const SPARE = 2;
/** Two signs of Back this close together are one press (ms). */
const ONE_PRESS = 500;

const spare = () => Number((history.state as { spare?: number } | null)?.spare ?? 0);

/**
 * Back on a TV's remote. Some TVs send a key, some browsers go back in the page's history instead (on Android they do),
 * some do both, and in full screen many only leave that. `pressed` is called once for a press, and no press leaves the page.
 */
export class BackButton {
  /** The first sign of the latest press: another kind soon after it is the same press. */
  private sign: { of: 'key' | 'history' | 'fullscreen'; at: number } | null = null;
  /** In full screen, when last looked at. */
  private full = false;

  constructor(private readonly pressed: () => void) {
    this.guard();
    addEventListener('keydown', this.onKey, true);
    addEventListener('keyup', (e) => isBack(e) && this.still(), true);
    addEventListener('popstate', this.onHistory);
    document.addEventListener('fullscreenchange', this.look);
  }

  /** Browsers skip entries made before the first press, until there has been one: the ones made as the page opened count from then on. */
  private guard() {
    for (let i = spare() + 1; i <= SPARE; i++) history.pushState({ spare: i }, '');
  }

  /** Out of full screen since? Its event can come after the others. */
  private readonly look = () => {
    const { full } = this;
    this.full = isFullscreen();
    if (full && !this.full) this.sees('fullscreen');
  };

  private readonly onKey = (e: KeyboardEvent) => {
    if (!isBack(e)) return this.guard();
    this.look();
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) this.still();
    else this.sees('key');
  };

  private readonly onHistory = () => {
    const left = spare();
    if (left === SPARE) return; // the way back up, below
    history.go(SPARE - left);
    this.look();
    this.sees('history');
  };

  /** The key is still down, or just up: what follows belongs to the same press. */
  private still() {
    if (this.sign?.of === 'key') this.sign.at = performance.now();
  }

  private sees(of: 'key' | 'history' | 'fullscreen') {
    const { sign } = this;
    const at = performance.now();
    if (sign && sign.of !== of && at - sign.at < ONE_PRESS) return;
    this.sign = { of, at };
    if (of !== 'fullscreen') this.pressed();
  }
}
