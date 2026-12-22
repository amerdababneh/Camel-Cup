/**
 * Every model file the game loads. Files live in `Camel/assets/models/<group>/`; the `?url` import lets
 * Vite serve them in dev and copy them (content-hashed) into the build.
 */
import camelUrl from '../../assets/models/camel/camel.glb?url';
import fahadUrl from '../../assets/models/people/fahad.glb?url';
import omarUrl from '../../assets/models/people/omar.glb?url';
import bushLargeUrl from '../../assets/models/plants/bush-large.glb?url';
import bushesUrl from '../../assets/models/plants/bushes.glb?url';
import datePalmUrl from '../../assets/models/plants/date-palm.glb?url';
import rifleUrl from '../../assets/models/props/rifle.glb?url';

export interface ModelEntry {
  url: string;
  /** Shown on the loading screen. */
  label: string;
  /** Approximate file size in bytes, used to weight the progress bar before the server reports sizes. */
  bytes: number;
}

export const MODELS = {
  camel: { url: camelUrl, label: 'Racing camels', bytes: 975_444 },
  fahad: { url: fahadUrl, label: 'Spectators', bytes: 1_114_560 },
  omar: { url: omarUrl, label: 'Young spectators', bytes: 773_920 },
  rifle: { url: rifleUrl, label: 'Ardah rifles', bytes: 569_148 },
  datePalm: { url: datePalmUrl, label: 'Date palms', bytes: 248_300 },
  bushLarge: { url: bushLargeUrl, label: 'Desert scrub', bytes: 131_172 },
  bushes: { url: bushesUrl, label: 'Garden planting', bytes: 472_900 },
} satisfies Record<string, ModelEntry>;

export type ModelKey = keyof typeof MODELS;

/** The spectators' models and how tall they stand (metres). */
export const PEOPLE = [
  ['fahad', 1.74],
  ['omar', 1.42],
] as const;
