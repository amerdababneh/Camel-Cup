import type { CamelDef } from '../race/field';
import { ordinal } from '../util/format';
import { $, badge } from './dom';

export interface RiderTag {
  def: CamelDef;
  name: string;
  /** Whose name it is: this screen's own rider's, another player's, or the camel's own (the computer rides it). */
  look: 'me' | 'rider' | 'camel';
  /** Its rider's phone is away: the computer rides for now. */
  away: boolean;
  /** Where it came in: shown instead of its number once it is over the line, 0 until then. */
  place: number;
  /** Where the top of the camel's robot is on screen, 0..1 from the top left. */
  x: number;
  y: number;
  /** How tall the camel with its robot is on screen, as a share of the screen's height. */
  size: number;
}

interface Placed {
  el: HTMLElement;
  /** At its full size (px). */
  width: number;
  height: number;
  name: string;
  look: string;
  place: number;
  /** How far the tag has stepped up to clear the ones in front of it (eased). */
  lift: number;
  /** The stem's length and the place in the pile as last written. */
  stem: number;
  z: number;
}

/** Players' names keep their place over the camel; the camels' own names step aside for them. */
const FIRST: Record<RiderTag['look'], number> = { me: 0, rider: 1, camel: 2 };

/** Room between a tag and the camel, and between a tag and the edge of the screen (px). */
const STEM = 14;
const EDGE = 10;

/**
 * A name is at its full size over a camel this tall (a share of the screen's height). With distance it shrinks along with the
 * camel, down to the smallest that can still be read (px), and over a camel too far away to make out there is none.
 */
const SIZE = { full: 0.16, none: 0.015, smallest: 12 } as const;

/** These lie over the names: a name that gets behind one of them is left out until it is clear again. */
const OVER = '.hud-tl > *, .stamina-pill, .course, .hud-tr';

/** The names over the camels: the rider's, or the camel's own where the computer rides. */
export class RiderTags {
  static readonly template = /* html */ `<div id="rider-tags" class="rider-tags"></div>`;

  private readonly tags = new Map<CamelDef, Placed>();
  private screen = 0;
  private opacity = 1;
  private over: DOMRect[] = [];

  /** Called every frame with the camels in the picture. `opacity`: of all the names together. */
  update(camels: RiderTag[], dt = 0, opacity = 1) {
    if (opacity !== this.opacity) $('rider-tags').style.opacity = String((this.opacity = opacity));
    for (const [def, t] of this.tags) {
      if (camels.some((r) => r.def === def)) continue;
      t.el.remove();
      this.tags.delete(def);
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const resized = w !== this.screen; // the letters scale with the screen
    this.screen = w;
    if (camels.length && (resized || !this.tags.size)) this.over = [...document.querySelectorAll(OVER)].map((e) => e.getBoundingClientRect()).filter((b) => b.width);
    const done: { x: number; y: number; width: number; height: number }[] = [];
    // players first, then the nearest camel (lowest on screen): the names after them step up out of the way
    for (const r of [...camels].sort((a, b) => FIRST[a.look] - FIRST[b.look] || b.y - a.y)) {
      const t = this.tags.get(r.def) ?? this.add(r);
      if (resized || t.look !== r.look || t.name !== r.name || t.place !== r.place) {
        t.el.className = `rider-tag ${(t.look = r.look)}`;
        t.place = r.place;
        t.el.innerHTML = `${r.place ? `<i class="place p${r.place}">${ordinal(r.place)}</i>` : badge(r.def)}<b dir="auto"></b>`;
        t.el.lastElementChild!.textContent = t.name = r.name;
        t.width = t.el.offsetWidth;
        t.height = t.el.offsetHeight;
      }
      const scale = Math.min(1, Math.max(Math.sqrt(r.size / SIZE.full), SIZE.smallest / t.height));
      const width = t.width * scale;
      const height = t.height * scale;
      const x = Math.min(w - EDGE - width / 2, Math.max(EDGE + width / 2, r.x * w));
      const base = r.y * h - STEM * scale;
      let y = base;
      // (x is a tag's middle, y its lower edge)
      const clash = () => done.find((o) => Math.abs(o.x - x) < (o.width + width) / 2 + 4 && y > o.y - o.height - 2 && y - height < o.y + 2);
      for (let o = clash(); o; o = clash()) y = o.y - o.height - 3;
      const lift = base - y;
      t.lift += (lift - t.lift) * (dt ? Math.min(1, dt * 9) : 1);
      const bottom = Math.min(h - EDGE, Math.max(EDGE + height, base - t.lift));
      const top = bottom - height;
      const left = x - width / 2;
      t.el.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) scale(${scale.toFixed(3)})`;
      const far = r.size < SIZE.none;
      t.el.classList.toggle('out', far || this.over.some((b) => left < b.right && left + width > b.left && top < b.bottom && bottom > b.top));
      // only what changes is written: the stem's length is a repaint, moving the tag is not
      const stem = Math.max(0, Math.round((r.y * h - bottom) / scale));
      if (stem !== t.stem) t.el.style.setProperty('--stem', `${(t.stem = stem)}px`);
      const z = camels.length - done.length; // a stem passes behind the names before it
      if (z !== t.z) t.el.style.zIndex = String((t.z = z));
      t.el.classList.toggle('away', r.away);
      if (!far) done.push({ x, y, width, height });
    }
  }

  private add(r: RiderTag): Placed {
    const el = document.createElement('div');
    el.style.setProperty('--c', r.def.look.cloth);
    $('rider-tags').appendChild(el);
    const t: Placed = { el, width: 0, height: 0, name: '', look: '', place: 0, lift: 0, stem: -1, z: 0 };
    this.tags.set(r.def, t);
    return t;
  }
}
