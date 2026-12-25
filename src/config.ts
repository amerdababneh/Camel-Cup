/** Working title — change freely. */
export const GAME_TITLE = 'Hajin Cup';
export const GAME_TITLE_AR = 'كأس الهجن';

/**
 * One straight course along +Z with the finish line at z = 0. All units are metres.
 * Camels face +Z, so their left is +X. Lateral positions are measured from the left rail.
 */
export const TRACK = {
  width: 18, // racing surface between the rails: eight lanes of 2.1 m with room at both rails
  behindStart: 160, // course continues this far behind the longest start
  runOut: 240, // and this far past the finish
  /** Owners' roads either side of the rails: gap from the rail, width, lane spacing. */
  leftRoad: { gap: 2.5, width: 18, lanes: 4 },
  rightRoad: { gap: 2.5, width: 18, lanes: 4 },
} as const;

export const RACE = {
  distances: [800, 1200, 2000],
  defaultDistance: 1200,
  /** The practice run (Home): a short course, ridden all the way to the finish line. */
  practiceDistance: 400,
  fieldSize: 8,
  firstLane: 1.65, // lateral offset of post 1 from the left rail (the field sits centred on the track)
  laneWidth: 2.1,
  bodyLength: 3.2, // nose-to-tail spacing used for blocking
  bodyWidth: 1.5, // side-by-side spacing used for blocking
  nose: 2.2, // camel origin → nose; race distance is measured at the nose
  /** How fast every camel gets off the line, m/s² (halved by the time it is at top speed). */
  accel: 2.05,
  /** Stamina drain scale: a race of d metres drains `drain / d` × (fraction of top speed − 0.75)² / capacity per second. */
  drain: 352.8,
  /** The share of its stamina a camel's even cruising speed is set to spend over a race (see `cruiseEffort`). */
  cruiseBudget: 0.98,
  /** Pace runs this far below the camel's own cruising speed (fraction of top speed); Sprint is top speed. The computer's riders have the same two. */
  paceBelowCruise: 0.03,
  sprintEffort: 1.0,
  /** With neither Sprint nor Pace asked for, a ridden camel paces on for this long (seconds): the time to change from one to the other. Then it slows to a stop. */
  letGo: 1,
  /** Extra stamina cost of a sprint. */
  sprintCost: 1.1,
  /** Stamina won back per second at Pace in a 1200 m race (scaled with the race's drain), before capacity divides it. */
  paceRecovery: 0.003,
  /**
   * A camel that has sprinted early, and so has this much less stamina than steady pacing would have left it, wins stamina back
   * at Pace: `rate` a second in a 1200 m race (in proportion at others), up to that mark.
   */
  recovery: { behind: 0.08, rate: 0.004 },
  /** After running out, sprint unlocks again at this much stamina. */
  spentRecover: 0.2,
  /**
   * How far from perfect the computer's riders are, drawn for each camel in every race: up to `ease` slower than it could go and
   * up to `tempo` quicker or slower on the way (fractions of top speed), with a sprint up to `timing` too long or too short (share of it).
   */
  computer: { ease: 0.024, tempo: 0.01, timing: 0.12 },
} as const;

/** Owners' cars driving alongside, per road (one per camel: 4 + 4 for the field of 8), and parked cars around the finish. */
export const CARS = { left: 4, right: 4, parked: 16 } as const;

/** Saddle-cloth and halter colours by post position: [cloth, accent]. */
export const CLOTH_COLORS: [string, string][] = [
  ['#d32f2f', '#ffd54f'],
  ['#2e7d32', '#ffffff'],
  ['#f06292', '#ffffff'],
  ['#fbc02d', '#c62828'],
  ['#1565c0', '#ffffff'],
  ['#f5f5f5', '#1b1b1b'],
  ['#212121', '#ffd54f'],
  ['#ef6c00', '#1b1b1b'],
  ['#6a1b9a', '#ffd54f'],
  ['#00897b', '#ffffff'],
];

/** World X of a lateral position (metres from the left rail). */
export const latToX = (lat: number) => TRACK.width / 2 - lat;

/** X range [inner edge, outer edge] of each road; inner is the edge next to the rail. */
export const LEFT_ROAD = { inner: TRACK.width / 2 + TRACK.leftRoad.gap, outer: TRACK.width / 2 + TRACK.leftRoad.gap + TRACK.leftRoad.width };
export const RIGHT_ROAD = { inner: -TRACK.width / 2 - TRACK.rightRoad.gap, outer: -TRACK.width / 2 - TRACK.rightRoad.gap - TRACK.rightRoad.width };

export const COURSE = {
  zMin: -(Math.max(...RACE.distances) + TRACK.behindStart),
  zMax: TRACK.runOut,
};

/** Grandstands, majlis and the spectator apron sit beyond the left road around the finish. */
export const VENUE = {
  standX: LEFT_ROAD.outer + 6.5,
  /** z ranges of the two grandstand blocks either side of the majlis. */
  stands: [[-58, -14], [14, 46]] as [number, number][],
  majlis: { z: -12, width: 24 },
  /** z range of the whole finish-area build (stands plus their surrounds): scenery and flags keep clear of it. */
  area: { z0: -76, z1: 64 },
  /** Cars park beyond the right road around the finish. */
  park: { x0: RIGHT_ROAD.outer - 4, x1: RIGHT_ROAD.outer - 26, z0: -16, z1: 56 },
  /** Big screen beyond the right road, facing the grandstand across the course. */
  screen: { x: RIGHT_ROAD.outer - 12, z: -42, width: 14, height: 7.9, base: 4.2 },
};
