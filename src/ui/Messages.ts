import { $ } from './dom';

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

  toast(text: string) {
    const t = $('toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('show'), 1300);
  }
}
