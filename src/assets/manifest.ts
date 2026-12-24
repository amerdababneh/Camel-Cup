/**
 * Every model file the game loads. The originals live in `assets/models/<group>/`; what ships are the small copies
 * tools/shrink-models.mjs makes of them. The `?url` import lets Vite serve them in dev and copy them (content-hashed)
 * into the build.
 */
import camelUrl from '../../assets/generated/camel.glb?url';
import fahadUrl from '../../assets/generated/fahad.glb?url';
import omarUrl from '../../assets/generated/omar.glb?url';
import bushLargeUrl from '../../assets/generated/bush-large.glb?url';
import bushesUrl from '../../assets/generated/bushes.glb?url';
import datePalmUrl from '../../assets/generated/date-palm.glb?url';
import rifleUrl from '../../assets/generated/rifle.glb?url';

export interface ModelEntry {
  url: string;
  /** Shown on the loading screen. */
  label: string;
  /** Approximate file size in bytes, used to weight the progress bar before the server reports sizes. */
  bytes: number;
}

export const MODELS = {
  camel: { url: camelUrl, label: 'Racing camels', bytes: 332_000 },
  fahad: { url: fahadUrl, label: 'Spectators', bytes: 298_000 },
  omar: { url: omarUrl, label: 'Young spectators', bytes: 138_000 },
  rifle: { url: rifleUrl, label: 'Ardah rifles', bytes: 48_000 },
  datePalm: { url: datePalmUrl, label: 'Date palms', bytes: 108_000 },
  bushLarge: { url: bushLargeUrl, label: 'Desert scrub', bytes: 27_000 },
  bushes: { url: bushesUrl, label: 'Garden planting', bytes: 73_000 },
} satisfies Record<string, ModelEntry>;

export type ModelKey = keyof typeof MODELS;

/** The spectators' models and how tall they stand (metres). */
export const PEOPLE = [
  ['fahad', 1.74],
  ['omar', 1.42],
] as const;
