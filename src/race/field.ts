import { CLOTH_COLORS, RACE } from '../config';
import type { CamelLook } from '../camel/types';

export interface CamelDef {
  post: number; // 1-based post position / neck number
  name: string;
  /** Name in Arabic script. */
  nameAr: string;
  meaning: string;
  /** What sets one camel apart from the next, and the only thing: all stamina (0) to all speed (1). No mix is better than another. */
  mix: number;
  topSpeed: number; // m/s
  stamina: number; // energy capacity multiplier
  look: CamelLook;
}

/**
 * Fraction of top speed at which this camel, run evenly, spends its stamina (the `cruiseBudget` of it) over any race distance.
 * (The drain per second is drain/d × (f − 0.75)² / stamina and the race lasts d / (f × top).)
 */
export function cruiseEffort(d: Pick<CamelDef, 'topSpeed' | 'stamina'>): number {
  const c = (d.topSpeed * d.stamina * RACE.cruiseBudget) / RACE.drain;
  // (f − 0.75)² / f = c  →  f² − (1.5 + c) f + 0.5625 = 0
  const b = 1.5 + c;
  return Math.min(1, (b + Math.sqrt(b * b - 2.25)) / 2);
}

/** The best share of the course to sprint, up to the line: the more stamina, the longer. */
export const sprintShare = (d: Pick<CamelDef, 'mix'>) => 0.485 - 0.125 * d.mix;

/**
 * Top speed and stamina for a mix of the two. Speed costs stamina along a curve tuned in race simulations: ridden equally well,
 * by a person or the computer, every mix comes home in the same time, at every distance (to about a tenth of a second).
 */
function build(mix: number): Pick<CamelDef, 'mix' | 'topSpeed' | 'stamina'> {
  const topSpeed = 12.5 + 0.8 * mix;
  const even = 11.982 - 0.2 * mix + 0.07 * mix * mix; // the speed it can hold from start to finish
  const f = even / topSpeed;
  return { mix, topSpeed, stamina: (RACE.drain * (f - 0.75) ** 2) / (f * topSpeed) };
}

const NAMES: [string, string, string][] = [
  ['Barq', 'Lightning', 'برق'], ['Shaheen', 'Falcon', 'شاهين'], ['Sahm', 'Arrow', 'سهم'], ['Asifa', 'Storm', 'عاصفة'],
  ['Ghazal', 'Gazelle', 'غزال'], ['Sarab', 'Mirage', 'سراب'], ['Hilal', 'Crescent', 'هلال'], ['Thuraya', 'Pleiades', 'ثريا'],
  ['Dhahab', 'Gold', 'ذهب'], ['Rimal', 'Sands', 'رمال'], ['Suhail', 'Canopus', 'سهيل'], ['Fajr', 'Dawn', 'فجر'],
  ['Jamra', 'Ember', 'جمرة'], ['Lulwa', 'Pearl', 'لؤلؤة'], ['Shams', 'Sun', 'شمس'], ['Qamar', 'Moon', 'قمر'],
];

/** Racing dromedary coats: cream (wadha), pale gold, sandy, honey, red (hamra), chestnut, grey-beige, ash, dark brown, near black. */
const COATS = ['#e4d6bb', '#d6b98c', '#c6a174', '#c08a4f', '#a3613a', '#86532f', '#b9a98f', '#8f7c69', '#5c4130', '#3a2c24'];

function shuffle<T>(a: T[]): T[] {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

/** A random field: every camel as good as the next, in mixes of speed and stamina spread evenly from one end to the other. */
export function makeField(n: number = RACE.fieldSize): CamelDef[] {
  const names = shuffle(NAMES);
  const coats = shuffle(COATS);
  const mixes = shuffle(Array.from({ length: n }, (_, i) => (i + Math.random()) / n));
  return mixes.map((mix, i) => {
    const [cloth, accent] = CLOTH_COLORS[i % CLOTH_COLORS.length];
    return {
      post: i + 1,
      name: names[i][0],
      nameAr: names[i][2],
      meaning: names[i][1],
      ...build(mix),
      look: { number: i + 1, coat: coats[i % coats.length], cloth, accent },
    };
  });
}

/** Top speed shown to the player, km/h (the sprint speed). */
export const maxSpeedKmh = (d: CamelDef) => Math.round(d.topSpeed * 3.6);

/** Stamina capacity shown to the player (100 = average). */
export const maxStamina = (d: CamelDef) => Math.round(d.stamina * 100);
