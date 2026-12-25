import { tr } from '../i18n/locale';
import type { Hint } from '../race/guide';
import { $ } from './dom';

const HINTS: Record<Hint, [string, number]> = {
  save: ['Pace first, sprint in the green zone', 3200],
  early: ['Too early to sprint! Pace to win stamina back', 2600],
  now: ['Sprint now! Your stamina will last', 2600],
};

/** Big centre banner (countdown, "Go!", results) and the small toast. */
export class Messages {
  static readonly template = /* html */ `
<div id="banner" class="banner"><div class="b-main" id="b-main"></div><div class="b-sub" id="b-sub"></div></div>
<div id="toast" class="toast"></div>`;

  private bannerTimer = 0;
  private toastTimer = 0;

  banner(main: string, sub = '', ms = 1800, kind = '') {
    const b = $('banner');
    $('b-main').textContent = main;
    $('b-sub').textContent = sub;
    b.className = 'banner';
    void b.offsetWidth; // restart the animation
    b.className = `banner show ${kind}`;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => b.classList.remove('show'), ms);
  }

  /** The rider has taken the stamina logo. */
  boost() {
    this.banner(tr('+50%'), tr('Stamina boost!'), 1600, 'boost');
  }

  /** How to spread the stamina (see StaminaGuide). */
  hint(h: Hint) {
    const [text, ms] = HINTS[h];
    this.toast(tr(text), ms, h);
  }

  toast(text: string, ms = 1300, kind = '') {
    const t = $('toast');
    t.textContent = text;
    t.dataset.kind = kind;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('show'), ms);
  }
}
