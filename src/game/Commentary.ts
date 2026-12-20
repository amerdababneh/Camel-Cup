import type { Commentator, Priority } from '../audio/Commentator';
import type { Race, Runner } from '../race/Race';

/** Clip id stem for a camel: `n_<name>` (tools/audio-lines.mjs uses the same rule). */
const nameKey = (r: Runner) => `n_${r.def.name.toLowerCase().replace(/[^a-z]/g, '')}`;

/**
 * The race caller, in the style of Gulf camel-race commentary: a calm "بسم الله وعلى بركة الله" opening,
 * roll calls of the leading three, every change at the front called out (by name, or by neck number or
 * colour when that name was just said), distance calls, rising excitement, and the winner's name chanted.
 */
export class Commentary {
  enabled = true;
  private leader: Runner | null = null;
  private leaderSince = 0;
  private lastLead = -99;
  private lastRoll = 0;
  private lastMove = -99;
  private lastLine = 0;
  private calls = new Set<string>();
  private flavoured = new Set<Runner>();
  /** Each runner's place a few seconds ago, for spotting big moves. */
  private placeAgo = new Map<Runner, { place: number; t: number }>();
  private closeCalled = false;
  private endAt = -1;
  private lastOrder = '';
  private fillerTurn = 0;
  /** Race clock at the last update, for spacing lines out. */
  private raceTime = 0;

  constructor(private readonly voice: Commentator) {}

  /** A new field: fetch this race's name clips and the generic lines in the background. */
  setField(runners: Runner[]) {
    const ids: string[] = [];
    for (const g of ['intro', 'field', 'ready', 'start', 'early', 'bunch', 'change', 'half', 'm400', 'm200', 'wow', 'sprint', 'close', 'photo', 'end'])
      for (let i = 1; i < 6; i++) ids.push(`g_${g}_${i}`);
    for (const r of runners) {
      for (const ev of ['p1', 'p2', 'p3', 'lead', 'move', 'tired', 'win', 'flavour']) ids.push(`${nameKey(r)}_${ev}`);
      ids.push(`num_${r.def.post}_lead`, `num_${r.def.post}_push`, `col_${r.def.post}_push`);
    }
    this.voice.preload(ids);
  }

  reset() {
    this.voice.stop();
    this.leader = null;
    this.lastLead = -99;
    this.lastRoll = 0;
    this.lastMove = -99;
    this.lastLine = 0;
    this.calls.clear();
    this.flavoured.clear();
    this.placeAgo.clear();
    this.closeCalled = false;
    this.endAt = -1;
    this.raceTime = 0;
    this.lastOrder = '';
    this.fillerTurn = 0;
  }

  /** Stop talking (pause) without forgetting what has been called. */
  hush() {
    this.voice.stop();
  }

  /** The field walks to the start. */
  intro() {
    // the opening at the same rank as the start call, so "they're off" waits for it instead of cutting it
    this.say(this.voice.pick('intro'), 3);
    this.say(this.voice.pick('field'), 1);
  }

  /** Countdown. */
  ready() {
    this.say(this.voice.pick('ready'), 1);
  }

  /** The booms go up (waits for the opening to finish rather than cutting it off). */
  start() {
    this.say(this.voice.pick('start'), 3);
  }

  /** The player kicks for home. */
  sprint(r: Runner, race: Race) {
    if (!r.isPlayer || race.time < 5 || this.voice.since('g_sprint_1') < 12 || this.voice.since('g_sprint_2') < 12) return;
    this.say(this.voice.pick('sprint'), 1);
  }

  /** The player's camel is out of stamina. */
  spent(r: Runner) {
    this.say(`${nameKey(r)}_tired`, 2);
  }

  finished(r: Runner, race: Race) {
    if (r.place === 1) {
      const n = nameKey(r);
      this.say(`${n}_win`, 4);
      this.endAt = race.time + 4.5;
    } else if (r.place === 2 && r.finishTime - race.finishOrder[0].finishTime < 0.25) {
      this.say(this.voice.pick('photo'), 2);
    }
  }

  update(race: Race) {
    this.raceTime = race.started ? race.time : 0;
    if (!this.enabled || !race.started) {
      this.voice.update();
      return;
    }
    const t = race.time;
    const st = race.standings();
    const lead = st[0];
    const rem = race.distance - lead.dist;
    const d = race.distance;

    if (this.endAt > 0) {
      if (t >= this.endAt) {
        this.endAt = -1;
        this.say(this.voice.pick('end'), 1);
      }
      this.voice.update();
      return;
    }
    if (lead.finished) {
      this.voice.update();
      return;
    }

    // a new leader who has held it for a moment
    if (lead !== this.leader) {
      this.leader = lead;
      this.leaderSince = t;
    } else if (t - this.leaderSince > 0.8 && this.lastLead < this.leaderSince && t > 5) {
      this.lastLead = t;
      const n = nameKey(lead);
      const byName = this.voice.since(`${n}_lead`) > 10;
      const line = byName ? `${n}_lead` : `num_${lead.def.post}_lead`;
      const pre = Math.random() < 0.35 && rem > 150 ? this.voice.pick('change') : null;
      this.say([pre, line], rem < 250 ? 3 : 2);
    }

    // distance calls
    if (d > 800 && rem < d / 2) this.once('half', 2);
    if (rem < 400 && d >= 800) this.once('m400', 2);
    if (rem < 200) this.once('m200', 3);
    if (!this.closeCalled && rem < 40 && st.length > 1 && st[0].dist - st[1].dist < 1.2) {
      this.closeCalled = true;
      this.say(this.voice.pick('close'), 3);
    }
    if (t > 6) this.once('early', 1);

    // a camel climbing two or more places in a few seconds
    for (let i = 0; i < st.length; i++) {
      const r = st[i];
      const was = this.placeAgo.get(r);
      if (!was || t - was.t > 4) {
        this.placeAgo.set(r, { place: i, t });
        continue;
      }
      if (was.place - i >= 2 && i > 0 && i < 4 && t - this.lastMove > 7 && t > 8) {
        this.lastMove = t;
        this.placeAgo.set(r, { place: i, t });
        const n = nameKey(r);
        const opts = [`${n}_move`, `num_${r.def.post}_push`, `col_${r.def.post}_push`];
        this.say(this.voice.since(opts[0]) > 15 ? opts[0] : opts[1 + ((Math.random() * 2) | 0)], 1);
      }
    }

    // roll call of the leading three when it's quiet (only when the order has changed since the last one)
    const quiet = !this.voice.busy;
    const order = st.slice(0, 3).map((r) => r.def.post).join(',');
    if (quiet && t - this.lastRoll > 14 && t - this.lastLine > 3 && rem > 220 && st.length >= 3 && t > 9) {
      this.lastRoll = t;
      if (order !== this.lastOrder) {
        this.lastOrder = order;
        this.say([`${nameKey(st[0])}_p1`, `${nameKey(st[1])}_p2`, `${nameKey(st[2])}_p3`], 1);
      } else {
        this.say(this.chaser(st[1 + ((Math.random() * Math.min(3, st.length - 1)) | 0)]), 1);
      }
    } else if (quiet && t - this.lastLine > (rem < 300 ? 2.2 : 7) && t > 7) {
      this.say(this.filler(st, rem), 0);
    }
    this.voice.update();
  }

  /** Something to say in a quiet moment, varied so no kind of line repeats back to back. */
  private filler(st: Runner[], rem: number): string | null {
    const lead = st[0];
    const k = this.fillerTurn++ % 3;
    if (rem < 300) {
      // the run-in: the leader, the closest chaser, a cry, in turn
      if (k === 0) return this.fresh([`${nameKey(lead)}_lead`, `num_${lead.def.post}_lead`]);
      if (k === 1 && st.length > 1) return this.chaser(st[1]);
      return this.voice.pick('wow');
    }
    const spread = st.length > 3 ? st[0].dist - st[3].dist : 99;
    if (k === 0) {
      const r = st.slice(0, 4).find((x) => !this.flavoured.has(x));
      if (r) {
        this.flavoured.add(r);
        return `${nameKey(r)}_flavour`;
      }
    }
    if (k === 1 && st.length > 2) return this.chaser(st[1 + ((Math.random() * 2) | 0)]);
    return this.voice.pick(spread < 5 ? 'bunch' : 'wow');
  }

  /** A chasing camel on the move: by name, neck number or colour, whichever was heard least lately. */
  private chaser(r: Runner): string | null {
    return this.fresh([`${nameKey(r)}_move`, `num_${r.def.post}_push`, `col_${r.def.post}_push`]);
  }

  /** The option heard longest ago. */
  private fresh(ids: string[]): string {
    return ids.reduce((a, b) => (this.voice.since(b) > this.voice.since(a) ? b : a));
  }

  private once(group: string, priority: Priority) {
    if (this.calls.has(group)) return;
    this.calls.add(group);
    this.say(this.voice.pick(group), priority);
  }

  private say(ids: string | (string | null)[] | null, priority: Priority) {
    if (!this.enabled || !ids) return;
    this.voice.say(ids, priority);
    this.lastLine = this.raceTime;
  }
}
