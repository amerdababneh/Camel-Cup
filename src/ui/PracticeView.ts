import { tr } from '../i18n/locale';
import type { Gesture } from '../input/TwoFinger';
import type { PlayerInput } from '../input/PlayerInput';
import type { Controls } from '../settings';
import { $, icon, segmented, show } from './dom';
import type { SwipeGuide } from './SwipeGuide';

/** How the player rides: two fingers on the screen, the PACE / RUN buttons, or a keyboard. */
export type Scheme = 'fingers' | 'buttons' | 'keys';

type Step = 'run' | 'pace' | 'drift' | 'stamina' | 'done';
const STEPS: Step[] = ['run', 'pace', 'drift', 'stamina'];

/** What each step asks, per way of riding. */
const TEXT: Record<Exclude<Step, 'done' | 'stamina'>, Record<Scheme, [string, string]>> = {
  run: {
    fingers: ['Swipe down with two fingers, left then right', 'Keep swiping in turn: faster swipes, faster run'],
    buttons: ['Hold Sprint to run', 'Your stamina drains while you sprint'],
    keys: ['Hold W or Up Arrow to sprint', 'Your stamina drains while you sprint'],
  },
  pace: {
    fingers: ['Tap left and right in turn to pace', 'Pacing wins your stamina back'],
    buttons: ['Hold Pace to keep moving', 'Pacing wins your stamina back'],
    keys: ['Hold S or Down Arrow to pace', 'Pacing wins your stamina back'],
  },
  drift: {
    fingers: ['Swipe left or right to drift', 'Find a gap in the field'],
    buttons: ['Hold an arrow button to drift', 'Find a gap in the field'],
    keys: ['Hold Left or Right Arrow to drift', 'Find a gap in the field'],
  },
};

/** The stamina step is the same for all: pace up to the green part of the course strip, then sprint. */
const STAMINA = {
  save: ['Make your stamina last', 'Pace until the green zone on the course bar'],
  early: ['Too early! Ease back to Pace', 'Sprinting now shrinks your green zone'],
  go: ['Green zone: sprint now!', 'From here your stamina lasts to the finish'],
} as const;

/**
 * The practice run (GDD): the camel runs alone up a short course while a card teaches run, pace, drift and how to spread
 * the stamina, for the way this screen is ridden. Each step ends when the player has done it; Skip skips the lessons.
 * Then the card says to ride on to the finish line and steps aside (the game ends the run at the line).
 */
export class PracticeView {
  static readonly template = /* html */ `
<div id="practice" class="practice hidden" role="status">
  <div class="pt-kicker">Practice run</div>
  <p class="pt-step" id="pt-step"></p>
  <p class="pt-sub" id="pt-sub"></p>
  <div class="pt-keys" id="pt-keys"></div>
  <div class="pt-plan" dir="ltr">
    <span class="pp-pace" id="pp-pace"><b></b></span><span class="pp-sprint"><b></b></span>
    <i id="pp-me">${icon('i-camel')}</i>
  </div>
  <div class="pt-meter"><i id="pt-meter"></i></div>
  <div class="pt-dots" id="pt-dots"><i></i><i></i><i></i><i></i></div>
  <div class="pt-foot"><div class="seg pt-choice hidden" id="pt-choice"></div><button class="pt-skip" id="pt-skip">Skip</button></div>
</div>`;

  private scheme: Scheme = 'keys';
  private step: Step = 'run';
  private progress = 0;
  private hold = 0;
  /** In the stamina step: the green zone is reached. */
  private green = false;
  /** Sprinting before it. */
  private early = false;
  private pick: (c: Controls) => void = () => {};

  constructor(private readonly guide: SwipeGuide) {}

  get active() {
    return !$('practice').classList.contains('hidden');
  }

  /** `pick`: the rider chose the other way to ride on the card (touch screens only). */
  start(scheme: Scheme, pick: (c: Controls) => void) {
    this.scheme = scheme;
    this.pick = pick;
    $('pt-skip').onclick = () => this.go('done');
    show('practice', true);
    this.go('run');
  }

  /** The controls changed, on the card or in Settings: teach the same step the new way. */
  setScheme(scheme: Scheme) {
    if (scheme === this.scheme) return;
    this.scheme = scheme;
    if (this.active) this.go(this.step);
  }

  hide() {
    show('practice', false);
    delete $('hud').dataset.coach;
    this.guide.hide();
    delete $('touch').dataset.coach;
  }

  /** A finger gesture on the race screen (two-finger controls only). */
  gesture(g: Gesture) {
    if (this.scheme !== 'fingers') return;
    if (this.step === 'run' && g === 'hit') this.advance(1 / 6);
    else if (this.step === 'pace' && g === 'tap') this.advance(1 / 3);
    else if (this.step === 'drift' && g === 'drift') this.advance(0.5);
  }

  /** Every frame while the practice runs, with what the rider is doing. `at`: the share of the course run; `from`: where a sprint begins to last to the line. */
  update(dt: number, s: PlayerInput, at: number, from: number) {
    if (!this.active) return;
    if (this.step === 'done') {
      // the lessons are over: leave the card up a moment, then clear the view for the ride to the line
      this.hold += dt;
      if (this.hold > 3) this.hide();
      return;
    }
    if (this.step === 'stamina') {
      // the plan on the card, live: how much of the course to pace and how much to sprint
      if (!this.green) $('pp-pace').style.width = `${(from * 100).toFixed(1)}%`;
      $('pp-me').style.left = `${(Math.min(1, at) * 100).toFixed(1)}%`;
      const green = this.green || from <= at;
      const early = !green && s.mode === 'sprint';
      if (green !== this.green || early !== this.early) {
        this.green = green;
        this.early = early;
        this.paint();
        this.demo();
      }
      if (this.green && s.mode === 'sprint') this.advance(dt / 1.5);
      return;
    }
    if (this.scheme === 'fingers') return; // gestures move it on
    if (this.step === 'run' && s.mode === 'sprint') this.advance(dt / 1.5);
    else if (this.step === 'pace' && s.mode === 'pace') this.advance(dt / 1.2);
    else if (this.step === 'drift' && s.steer) this.advance(dt / 0.6);
  }

  /** Language switched: rewrite the current step. */
  refresh() {
    if (this.active) this.paint();
  }

  private advance(by: number) {
    this.progress = Math.min(1, this.progress + by);
    $('pt-meter').style.width = `${Math.round(this.progress * 100)}%`;
    if (this.progress < 1) return;
    const next = STEPS[STEPS.indexOf(this.step as Exclude<Step, 'done'>) + 1];
    this.go(next ?? 'done');
  }

  private go(step: Step) {
    this.step = step;
    this.progress = 0;
    this.hold = 0;
    this.green = this.early = false;
    $('pt-meter').style.width = '0%';
    $('practice').classList.toggle('done', step === 'done');
    const dots = $('pt-dots').children;
    for (let i = 0; i < dots.length; i++) dots[i].classList.toggle('on', step === 'done' || i <= STEPS.indexOf(step as Exclude<Step, 'done'>));
    this.paint();
    this.demo();
  }

  /**
   * The on-screen instructions: for two fingers, neon arrows over the race view; for keys, the keys to press;
   * and the real buttons of this step pulse (PACE, RUN, the arrows).
   */
  private demo() {
    const { scheme } = this;
    const step = this.step === 'stamina' ? (this.green ? 'run' : 'pace') : this.step;
    $('pt-keys').innerHTML = '';
    this.guide.hide();
    // the stamina bar and the green zone themselves light up with the plan
    if (this.step === 'stamina') $('hud').dataset.coach = this.green ? 'sprint' : 'pace';
    else delete $('hud').dataset.coach;
    if (step === 'done') {
      delete $('touch').dataset.coach;
      return;
    }
    $('touch').dataset.coach = step;
    if (scheme === 'fingers') this.guide.show(step);
    if (scheme !== 'keys') return;
    const keys = step === 'run' ? ['W', '↑'] : step === 'pace' ? ['S', '↓'] : ['←', '→'];
    // the keys go in the card, clear of the camel
    $('pt-keys').innerHTML = `<div class="pd-keys">${keys.map((k) => `<kbd>${k}</kbd>`).join(`<span>${tr('or')}</span>`)}</div>`;
  }

  private paint() {
    const [head, sub] = this.step === 'done' ? ["You're ready!", 'Ride on to the finish line'] : this.step === 'stamina' ? STAMINA[this.green ? 'go' : this.early ? 'early' : 'save'] : TEXT[this.step][this.scheme];
    $('pt-step').textContent = tr(head);
    $('pt-sub').textContent = tr(sub);
    $('pt-skip').textContent = tr('Skip');
    const card = $('practice');
    card.classList.toggle('stamina', this.step === 'stamina');
    card.classList.toggle('early', this.early);
    card.querySelector('.pp-pace b')!.textContent = tr('Pace');
    card.querySelector('.pp-sprint b')!.textContent = tr('Sprint');
    show('pt-choice', this.scheme !== 'keys' && this.step !== 'done');
    segmented<Controls>(
      $('pt-choice'), ['fingers', 'easy'], this.scheme === 'fingers' ? 'fingers' : 'easy',
      (c) => tr(c === 'fingers' ? 'Swipe' : 'Buttons'), (c) => this.pick(c),
    );
    $('practice').querySelector('.pt-kicker')!.textContent = tr('Practice run');
  }
}
