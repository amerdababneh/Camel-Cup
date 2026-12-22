import type { CamelDef } from '../race/field';
import { $, badge } from './dom';

export interface RiderTag {
  def: CamelDef;
  name: string;
  /** Its phone is connected; if not, the computer rides for now. */
  online: boolean;
  /** Where the top of the camel's robot is on screen, 0..1 from the top left. */
  x: number;
  y: number;
}

interface Placed {
  el: HTMLElement;
  text: HTMLElement;
  width: number;
  height: number;
  /** How far the tag has stepped up to clear the ones in front of it (eased). */
  lift: number;
}

/** Room between a tag and the camel, and between a tag and the edge of the screen (px). */
const STEM = 14;
const EDGE = 10;

/** Multiplayer: the riders' names over their camels. */
export class RiderTags {
  static readonly template = /* html */ `<div id="rider-tags" class="rider-tags"></div>`;

  private readonly tags = new Map<CamelDef, Placed>();
  private screen = 0;

  /** Called every frame with the riders in the picture. */
  update(riders: RiderTag[], dt = 0) {
    for (const [def, t] of this.tags) {
      if (riders.some((r) => r.def === def)) continue;
      t.el.remove();
      this.tags.delete(def);
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const resized = w !== this.screen; // the letters scale with the screen
    this.screen = w;
    const done: { x: number; y: number; t: Placed }[] = [];
    // nearest camel (lowest on screen) first: the names behind it step up out of its way
    for (const r of [...riders].sort((a, b) => b.y - a.y)) {
      const t = this.tags.get(r.def) ?? this.add(r);
      if (resized || !t.width || t.text.textContent !== r.name) {
        t.text.textContent = r.name;
        t.width = t.el.offsetWidth;
        t.height = t.el.offsetHeight;
      }
      const x = Math.min(w - EDGE - t.width / 2, Math.max(EDGE + t.width / 2, r.x * w));
      const base = r.y * h - STEM;
      let y = base;
      const clash = () => done.find((o) => Math.abs(o.x - x) < (o.t.width + t.width) / 2 + 4 && Math.abs(o.y - y) < t.height + 2);
      for (let o = clash(); o; o = clash()) y = o.y - t.height - 3;
      const lift = base - y;
      t.lift += (lift - t.lift) * (dt ? Math.min(1, dt * 9) : 1);
      const top = Math.min(h - EDGE, Math.max(EDGE + t.height, base - t.lift));
      t.el.style.transform = `translate(${(x - t.width / 2).toFixed(1)}px, ${(top - t.height).toFixed(1)}px)`;
      t.el.style.setProperty('--stem', `${Math.max(0, r.y * h - top).toFixed(1)}px`);
      t.el.classList.toggle('away', !r.online);
      done.push({ x, y, t });
    }
  }

  private add(r: RiderTag): Placed {
    const el = document.createElement('div');
    el.className = 'rider-tag';
    el.style.setProperty('--c', r.def.look.cloth);
    el.innerHTML = `${badge(r.def)}<b dir="auto"></b>`;
    $('rider-tags').appendChild(el);
    const t: Placed = { el, text: el.querySelector('b')!, width: 0, height: 0, lift: 0 };
    this.tags.set(r.def, t);
    return t;
  }
}
