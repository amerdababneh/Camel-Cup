import type { Commentator, Priority } from '../audio/Commentator';
import type { Race, Runner } from '../race/Race';

/** The take of a camel's name: `n_<name>` (tools/chant-lines.mjs uses the same keys). */
const nameTake = (r: Runner) => `n_${r.def.name.toLowerCase().replace(/[^a-z]/g, '')}`;

/** Takes about no camel in particular, in the order a race comes to them. The camels' names load between the two. */
const OPENING = ['welcome', 'start', 'num'];
const GENERAL = ['fill1', 'col', 'fill2', 'bunch', 'gap', 'change', 'distance', 'finish', 'photo', 'after', 'bye'];

/** Distance calls: phrase, metres to go, and the shortest race it is said in. */
const DISTANCES: [string, number, number][] = [['distance_1', 1000, 1200], ['distance_3', 400, 1200], ['distance_4', 200, 0]];

/**
 * The race caller, in the style of Gulf camel racing: a welcome, then one unbroken chant from the off to the
 * line. Events (a new leader, a camel coming through, distances) take the next place in it, and between them it
 * keeps going round the leaders, the chasers and the crowd. It lets go only after chanting the winner home.
 */
export class Commentary {
  enabled = true;
  private leader: Runner | null = null;
  private leaderSince = 0;
  private leaderCalled = false;
  private lastMove = -99;
  private lastSprint = -99;
  private readonly calls = new Set<string>();
  /** Each runner's place a few seconds ago, for spotting big moves. */
  private readonly placeAgo = new Map<Runner, { place: number; t: number }>();
  /** Phrases said to fill the chant: decides what kind comes next. */
  private turn = 0;
  /** This race's last distance call is fifty metres rather than a hundred. */
  private shortCall = false;
  /** Races welcomed so far: the first always opens with بسم الله. */
  private welcomes = 0;
  /** What is left to say once the winner is home (null before that). */
  private farewell: (string | null)[] | null = null;

  constructor(private readonly voice: Commentator) {}

  /** A new field: fetch its names and the general takes in the background. */
  setField(runners: Runner[]) {
    this.voice.load([...OPENING, ...runners.map(nameTake), ...GENERAL]);
  }

  reset() {
    this.voice.stop();
    this.leader = null;
    this.leaderCalled = false;
    this.lastMove = -99;
    this.lastSprint = -99;
    this.calls.clear();
    this.placeAgo.clear();
    this.turn = 0;
    this.farewell = null;
    this.shortCall = Math.random() < 0.4;
  }

  /** Stop talking (pause) without forgetting what has been called. */
  hush() {
    this.voice.stop();
  }

  /** The field walks to the start. */
  intro() {
    this.say(this.welcomes++ ? this.voice.freshest(['welcome_1', 'welcome_2', 'welcome_3']) : 'welcome_1', 2);
  }

  /** Countdown. */
  ready() {
    this.say(this.voice.freshest(['welcome_4', 'welcome_5']), 1);
  }

  /** The booms go up. */
  start() {
    this.say(this.voice.pick('start'), 3);
  }

  /** The player kicks for home. */
  sprint(r: Runner, race: Race) {
    if (!r.isPlayer || r.finished || race.time < 5 || race.time - this.lastSprint < 12) return;
    this.lastSprint = race.time;
    this.say(race.distance - r.dist < 500 ? 'finish_5' : `${nameTake(r)}_duel`, 1);
  }

  finished(r: Runner, race: Race) {
    if (r.place !== 1) return;
    const second = race.standings()[1];
    const photo = second && r.dist - second.dist < 0.5 ? 'photo_1' : null;
    this.say([photo, `${nameTake(r)}_win`], 4);
    // congratulations, a word on the race, and a goodbye: a different one each time
    this.farewell = ['after_1', this.voice.freshest(['after_2', 'after_3']), this.voice.pick('bye')];
  }

  update(race: Race) {
    if (!this.enabled) return;
    if (!race.started) return this.voice.update();
    if (this.farewell) return this.voice.update(() => this.farewell!.shift() ?? null);
    const st = race.standings();
    this.watch(race, st);
    this.voice.update(() => this.chant(st, race.distance - st[0].dist));
  }

  /** What has just happened that must be said. */
  private watch(race: Race, st: Runner[]) {
    const t = race.time;
    const lead = st[0];
    const rem = race.distance - lead.dist;

    // a new leader who has held it for a moment
    if (lead !== this.leader) {
      this.leader = lead;
      this.leaderSince = t;
      this.leaderCalled = false;
    } else if (!this.leaderCalled && t - this.leaderSince > 0.8 && t > 5) {
      const first = !this.calls.has('leader');
      this.calls.add('leader');
      this.leaderCalled = true;
      this.say([!first && rem > 500 && Math.random() < 0.6 ? this.voice.pick('change') : null, this.voice.since(`${nameTake(lead)}_lead1`) > 10 ? `${nameTake(lead)}_lead1` : `${nameTake(lead)}_lead2`], first ? 2 : 3);
    }

    for (const [id, metres, from] of DISTANCES) if (rem < metres && race.distance >= from) this.once(id, 3);
    if (rem < race.distance / 2) this.once('distance_2', 3);
    if (rem < (this.shortCall ? 65 : 110)) this.once(this.shortCall ? 'distance_6' : 'distance_5', 3);
    if (rem < 45 && st.length > 1 && lead.dist - st[1].dist < 1.5) this.once('finish_2', 3);

    // a camel climbing two or more places in a few seconds
    st.forEach((r, i) => {
      const was = this.placeAgo.get(r);
      if (!was || t - was.t > 4) {
        this.placeAgo.set(r, { place: i, t });
      } else if (was.place - i >= 2 && i > 0 && i < 4 && t - this.lastMove > 7 && t > 8) {
        this.lastMove = t;
        this.placeAgo.set(r, { place: i, t });
        this.say(this.coming(r), 1);
      }
    });
  }

  /** The next phrase of the chant when nothing in particular has happened. */
  private chant(st: Runner[], rem: number): string | null {
    const { voice } = this;
    const [lead, second, third] = st;
    const say = (r: Runner | undefined, ...kinds: string[]) => (r ? voice.freshest(kinds.map((k) => `${nameTake(r)}_${k}`)) : null);
    // the first strides: the whole field, until someone has the lead
    if (!this.calls.has('leader')) return voice.freshest(['start_4', 'fill1_1', 'fill1_3']) ?? voice.pick('fill1');
    const turn = this.turn++;
    const near = second && lead.dist - second.dist < 3;
    let id: string | null;
    if (rem < 300) {
      // the run-in: the two in front, over and over
      id = [
        () => say(lead, 'lead2', 'duel', 'lead1'),
        () => say(second, near ? 'second2' : 'second1', 'duel'),
        () => voice.freshest(['finish_1', 'finish_3', 'finish_4', ...(near ? ['finish_2'] : [])]),
      ][turn % 3]();
    } else {
      id = [
        () => say(lead, 'lead2', 'own'),
        () => say(second, near ? 'second2' : 'second1', 'second1'),
        () => say(third, 'third'),
        () => voice.pick('fill1'),
        () => say(lead, 'lead2', 'lead1', 'own'),
        () => this.coming(st[Math.min(st.length - 1, 1 + ((Math.random() * 4) | 0))]),
        () => (st[3] && lead.dist - st[3].dist < 6 ? voice.pick('bunch') : second && lead.dist - second.dist > 8 ? voice.pick('gap') : say(second, 'own', 'second1')),
        () => voice.pick('fill2'),
      ][turn % 8]();
    }
    return id ?? voice.pick('fill1');
  }

  /** A camel coming through: by name, neck number or colour, whichever was heard longest ago. */
  private coming(r: Runner): string | null {
    return this.voice.freshest([`${nameTake(r)}_move`, `num_${r.def.post}`, `col_${r.def.post}`]);
  }

  private once(id: string, priority: Priority) {
    if (this.calls.has(id)) return;
    this.calls.add(id);
    this.say(id, priority);
  }

  private say(ids: string | (string | null)[] | null, priority: Priority) {
    if (this.enabled) this.voice.say(ids, priority);
  }
}
