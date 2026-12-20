import { CLOTH_COLORS, RACE } from '../config';
import type { CamelLook } from '../camel/types';

export type Style = 'front' | 'stalker' | 'closer';

export const STYLE_LABEL: Record<Style, string> = {
  front: 'Front-runner',
  stalker: 'Stalker',
  closer: 'Closer',
};

export interface CamelDef {
  post: number; // 1-based post position / neck number
  name: string;
  /** Name in Arabic script. */
  nameAr: string;
  meaning: string;
  style: Style;
  topSpeed: number; // m/s
  accel: number; // m/s²
  stamina: number; // energy capacity multiplier
  look: CamelLook;
  ratings: { speed: number; stamina: number; accel: number; class: number }; // 0..1, for UI
}

/**
 * Fraction of top speed at which this camel, run evenly, spends `budget` of its stamina over any race distance.
 * (The drain per second is drain/d × (f − 0.75)² / stamina and the race lasts d / (f × top).)
 */
export function cruiseEffort(d: Pick<CamelDef, 'topSpeed' | 'stamina'>, budget: number = RACE.cruiseBudget): number {
  const c = (d.topSpeed * d.stamina * budget) / RACE.drain;
  // (f − 0.75)² / f = c  →  f² − (1.5 + c) f + 0.5625 = 0
  const b = 1.5 + c;
  return Math.min(1, (b + Math.sqrt(b * b - 2.25)) / 2);
}

const NAMES: [string, string, string][] = [
  ['Barq', 'Lightning', 'برق'], ['Shaheen', 'Falcon', 'شاهين'], ['Sahm', 'Arrow', 'سهم'], ['Reeh', 'Wind', 'ريح'], ['Asifa', 'Storm', 'عاصفة'],
  ['Ghazal', 'Gazelle', 'غزال'], ['Sarab', 'Mirage', 'سراب'], ['Hilal', 'Crescent', 'هلال'], ['Thuraya', 'Pleiades', 'ثريا'], ['Layl', 'Night', 'ليل'],
  ['Dhahab', 'Gold', 'ذهب'], ['Rimal', 'Sands', 'رمال'], ['Naseem', 'Breeze', 'نسيم'], ['Saqr', 'Hawk', 'صقر'], ['Suhail', 'Canopus', 'سهيل'],
  ['Fajr', 'Dawn', 'فجر'], ['Jamra', 'Ember', 'جمرة'], ['Lulwa', 'Pearl', 'لؤلؤة'], ['Shams', 'Sun', 'شمس'], ['Qamar', 'Moon', 'قمر'],
  ['Najm', 'Star', 'نجم'], ["Zawba'a", 'Whirlwind', 'زوبعة'], ['Wahaj', 'Glow', 'وهج'], ['Sayl', 'Torrent', 'سيل'],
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

/** A balanced random field: faster camels have less stamina, so none is simply best. */
export function makeField(n: number = RACE.fieldSize): CamelDef[] {
  const names = shuffle(NAMES);
  const coats = shuffle(COATS);
  const styles = shuffle<Style>(['front', 'front', 'front', 'stalker', 'stalker', 'stalker', 'stalker', 'closer', 'closer', 'closer']);
  return Array.from({ length: n }, (_, i) => {
    const q = Math.random();
    // speed costs stamina along a curve tuned in race simulations: a fast camel and a stayer finish level when each is run well
    const topSpeed = 12.5 + 0.8 * q;
    const form = (Math.random() - 0.5) * 0.16; // a little class between camels, shown in the star rating
    const evenSpeed = 11.9 + 0.07 * (0.5 - q) + form;
    const f = evenSpeed / topSpeed;
    const stamina = (RACE.drain * (f - 0.75) ** 2) / (f * topSpeed);
    const accel = 1.7 + Math.random() * 0.7;
    const [cloth, accent] = CLOTH_COLORS[i % CLOTH_COLORS.length];
    return {
      post: i + 1,
      name: names[i][0],
      nameAr: names[i][2],
      meaning: names[i][1],
      style: styles[i % styles.length],
      topSpeed,
      accel,
      stamina,
      look: { number: i + 1, coat: coats[i % coats.length], cloth, accent },
      ratings: {
        speed: (topSpeed - 12.3) / 1.1,
        stamina: (stamina - 0.45) / 1.05,
        accel: (accel - 1.6) / 0.85,
        class: (form + 0.08) / 0.16,
      },
    };
  });
}

/** Top speed shown to the player, km/h (the sprint speed). */
export const maxSpeedKmh = (d: CamelDef) => Math.round(d.topSpeed * 3.6);

/** Stamina capacity shown to the player (100 = average). */
export const maxStamina = (d: CamelDef) => Math.round(d.stamina * 100);
