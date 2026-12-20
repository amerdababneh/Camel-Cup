import { lang, tr } from '../i18n/locale';

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** 2024 → ٢٠٢٤ */
export const arabicDigits = (n: number | string) => String(n).replace(/\d/g, (d) => AR_DIGITS[+d]);

/** 1 → "1st", 22 → "22nd" */
export function ordinal(n: number): string {
  if (lang() === 'ar') return String(n);
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** Just the suffix: 1 → "st" */
export const ordinalSuffix = (n: number) => (lang() === 'ar' ? '' : ordinal(n).slice(String(n).length));

/** Race clock: 75.3 → "1:15.3" */
export function clock(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

/** Margin between two finish times, in camel lengths. */
export function margin(dt: number): string {
  const lengths = (dt * 12.5) / 3.0;
  if (lengths < 0.06) return tr('nose');
  if (lengths < 0.2) return tr('head');
  if (lengths < 0.4) return tr('neck');
  const q = Math.round(lengths * 4) / 4;
  const whole = Math.floor(q);
  const frac = ['', '¼', '½', '¾'][Math.round((q - whole) * 4)];
  return `${whole || ''}${frac} ${tr(q <= 1 ? 'length' : 'lengths')}`.trim();
}
