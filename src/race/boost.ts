import { RACE } from '../config';

/**
 * A sponsor logo painted on the sand, one in each race. A camel that runs over it gets half of its stamina back, once.
 * The files are in public/logos; add one there and here.
 */
export const BOOST_LOGOS = ['logos/flynas.jpg', 'logos/noon.jpg', 'logos/stc.jpg'] as const;

/** `at`: share of the course run; `width` and `length` in metres. */
export const BOOST = { at: 0.55, restore: 0.5, width: 3.2, length: 4.6 } as const;

/** Which logo, in which lane (0 by the left rail, to 7). */
export interface Boost {
  logo: number;
  lane: number;
}

const random = (n: number) => Math.floor(Math.random() * n);
/** Never an outside lane, so every post has it within reach. */
export const pickBoost = (): Boost => ({ logo: random(BOOST_LOGOS.length), lane: 1 + random(RACE.fieldSize - 2) });

/** The host's pick as one number, for the phones. */
export const packBoost = (b: Boost) => b.logo * 10 + b.lane;
export const unpackBoost = (n: number): Boost => ({ logo: Math.floor(n / 10) % BOOST_LOGOS.length, lane: n % 10 });

export const boostLateral = (b: Boost) => RACE.firstLane + b.lane * RACE.laneWidth;

/** Whether a camel at this spot of a race of `distance` metres stands on the logo. */
export const onBoost = (b: Boost, dist: number, lateral: number, distance: number) =>
  Math.abs(dist - BOOST.at * distance) < BOOST.length / 2 && Math.abs(lateral - boostLateral(b)) < BOOST.width / 2;
