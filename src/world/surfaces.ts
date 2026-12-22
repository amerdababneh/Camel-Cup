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

export const jobs = {
  terrain() {
    return { ground: groundModel(), ranges: rangeModels() };
  },
  rocks: rockModels,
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

export type Terrain = Generated['terrain'];
type Decoded<T> = T extends ImageData ? ImageData | ImageBitmap | HTMLImageElement : { [K in keyof T]: Decoded<T[K]> };
export type Surfaces = Pick<Generated, 'terrain' | 'rocks'> & Decoded<Omit<Generated, 'terrain' | 'rocks'>>;
