import { COURSE, LEFT_ROAD, RACE, RIGHT_ROAD, TRACK } from '../config';
import { rangeModels } from './ranges';
import { groundModel, rockModels } from './terrain';
import { asphaltNormalTexture, roadTexture, sandNormalTexture, sandTexture, trackTextures } from './textures';

export const TILE = 16;
export const ROAD_TILE = 18;
export const HALF = Math.min(LEFT_ROAD.inner, -RIGHT_ROAD.inner) - 1;
export const ROADS = [
  { ...LEFT_ROAD, lanes: TRACK.leftRoad.lanes },
  { ...RIGHT_ROAD, lanes: TRACK.rightRoad.lanes },
];

// Bump when changing the geometry or texture recipes. Course dimensions invalidate automatically.
export const surfaceVersion = JSON.stringify([2, COURSE, TRACK, TILE, ROAD_TILE, RACE.fieldSize, RACE.firstLane, RACE.laneWidth]);

// The same for the shapes of the land.
export const landVersion = JSON.stringify([1, COURSE]);

const land = (simple: boolean) => ({ ground: groundModel(simple), ranges: rangeModels(simple), rocks: rockModels(simple) });

export const jobs = {
  land: () => land(false),
  /** Coarser, for slow phones. */
  'land-low': () => land(true),
  track() {
    const lanes = Array.from({ length: RACE.fieldSize }, (_, i) => RACE.firstLane + i * RACE.laneWidth);
    return trackTextures(2 * HALF, TILE, HALF - TRACK.width / 2, lanes);
  },
  landscape() {
    return {
      sand: sandTexture(),
      sandNormal: sandNormalTexture(),
      berm: sandTexture(),
    };
  },
  asphalt() {
    return {
      grain: asphaltNormalTexture(),
      roads: ROADS.map(({ inner, outer, lanes }) => roadTexture(Math.abs(outer - inner) + 2, 1, lanes, ROAD_TILE)),
    };
  },
};
export type Generated = { [K in keyof typeof jobs]: ReturnType<typeof jobs[K]> };

/** The land's shapes in their shortest form: heights on a grid, and rocks as how far each corner is from the middle. */
export type Land = Generated['land'];
export type Picture = ImageData | ImageBitmap | HTMLImageElement;
/** `sandNormal`, `grain` and `relief` (the track's) are the ground's relief: Low does without. */
export type PictureName = 'track' | 'sand' | 'berm' | 'left' | 'right' | 'relief' | 'sandNormal' | 'grain';
/** The pictures of the ground, the course and the roads. */
export type Ground = Record<'track' | 'sand' | 'berm' | 'left' | 'right', Picture>;
export type Surfaces = Ground & { land: Land };
