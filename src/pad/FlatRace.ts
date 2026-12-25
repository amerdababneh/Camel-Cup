import type { CamelAudio } from '../audio/CamelAudio';
import { tr } from '../i18n/locale';
import { unpackCamel, type RaceMsg } from '../net/protocol';
import type { CamelDef } from '../race/field';
import { rank } from '../race/Race';
import { StaminaGuide, sprintFrom } from '../race/guide';
import type { Hud } from '../ui/Hud';
import type { HudRunner } from '../ui/RaceHud';
import { ordinal } from '../util/format';

type FlatRunner = HudRunner & { place: number; boosted: boolean };

/**
 * The race on a phone without its 3D view (still loading, or too much for the phone): the same race screen
 * and controls over a plain background, fed straight from what the host sends.
 */
export class FlatRace {
  private runners: FlatRunner[] = [];
  private count = 0;
  private readonly watch = new StaminaGuide();
  /** When the host was last heard (ms). */
  private at = 0;

  constructor(private readonly hud: Hud, private readonly audio: CamelAudio) {}

  get running() {
    return this.runners.length > 0;
  }

  start(field: CamelDef[], post: number, distance: number) {
    this.runners = field.map((def) => ({ def, dist: 0, speed: 0, energy: 1, mode: null, spent: false, finished: false, boosted: false, place: 0, isPlayer: def.post === post }));
    this.count = 0;
    this.hud.race.setup(this.runners, distance);
    this.hud.race.show(true);
    this.hud.touch.show(true);
  }

  /** The 3D view takes over, or the race is over. */
  stop() {
    this.runners = [];
  }

  update(m: RaceMsg, distance: number) {
    const { hud, audio } = this;
    const me = this.runners.find((r) => r.isPlayer);
    if (!me) return;
    const { spent, finished, boosted } = me;
    this.runners.forEach((r, i) => Object.assign(r, unpackCamel(m.camels[i])));
    const st = rank(this.runners);
    const from = sprintFrom(me, distance);
    hud.race.racing(m.phase === 'running');
    hud.race.updateStandings(st);
    hud.race.updatePlayer(me, st.indexOf(me) + 1, distance - me.dist, from);
    hud.touch.setMode(me.mode, me.spent);
    const now = performance.now();
    const hint = m.phase === 'running' && this.watch.check(me, distance, from, Math.min(1, (now - this.at) / 1000));
    if (hint) hud.messages.hint(hint);
    this.at = now;

    const count = m.phase === 'countdown' ? 3 - Math.floor(m.phaseT) : 0;
    if (count > 0 && count !== this.count) {
      hud.messages.banner(String(count), '', 800, 'count');
      audio.beep(false);
    } else if (this.count && m.phase === 'running') {
      hud.messages.banner(tr('Go!'), tr('Yalla!'), 900, 'go');
      audio.startHorn();
    }
    this.count = count;
    if (m.phase === 'running' && me.boosted && !boosted) {
      hud.messages.boost();
      hud.race.boost();
      audio.pickup();
    }
    if (me.spent && !spent) hud.messages.toast(tr('Out of stamina! Pace to recover'));
    if (me.finished && !finished) hud.messages.banner(me.place === 1 ? tr('You win!') : tr('You finished {0}', ordinal(me.place)), '', 2600);
  }
}
