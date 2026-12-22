import type { Controls } from '../settings';
import { $ } from '../ui/dom';
import type { TouchControls } from '../ui/TouchControls';
import { isTouchDevice } from '../util/device';
import { Input } from './Input';
import { TwoFinger, type Gesture } from './TwoFinger';

/** Everything a rider can ride with on this screen: the keys, the race buttons and the two-finger area over the race view. */
export class RideControls {
  readonly input = new Input();
  readonly touchUI = isTouchDevice();
  readonly fingers: TwoFinger;
  /** Called for every gesture (the practice run counts them). */
  onGesture?: (g: Gesture) => void;

  constructor(private readonly touch: TouchControls) {
    touch.bind(this.input.touch);
    this.fingers = new TwoFinger($('swipe-zone'));
    this.fingers.onGesture = (g, side) => {
      if (g !== 'drift') touch.flash(side, g); // light the side of the screen that was used
      this.onGesture?.(g);
    };
  }

  /** Two-finger controls on a touch screen unless Easy Controls are picked (keys work either way). */
  use(controls: Controls) {
    const on = this.touchUI && controls === 'fingers';
    this.input.fingers = on ? this.fingers : null;
    this.fingers.reset();
    this.touch.setFingers(on);
  }
}
