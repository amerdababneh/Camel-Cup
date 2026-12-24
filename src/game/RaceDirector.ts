import type { CameraRig } from '../camera/CameraRig';
import { SPAN } from '../camera/groupShot';
import type { Race, Runner } from '../race/Race';
import { RACE_CAMS, type RaceCam } from '../settings';
import { smoothstep } from '../util/parts';
import type { Broadcast } from './Broadcast';

/** A rider who comes in after the finish camera has gone sees the end of the run from behind for this long (seconds). */
const HOME = 0.8;
/** A winner too far ahead for the rider's own picture gets one this long after the rider is home (seconds). */
const WINNER = 2.4;

/**
 * The TV director: which camera is live, when to cut to the finish camera and slow motion,
 * and how excited the crowd and the drivers are.
 */
export class RaceDirector {
  /** Game-time multiplier (slow motion at a close finish). */
  timeScale = 1;
  /** 0..1 crowd excitement: drives crowd animation and noise. */
  excite = 0.15;
  /** Drivers' honking eagerness. */
  honkEx = 0;
  /** On a multiplayer host that only shows the race it is a live broadcast, which picks its own cameras. */
  broadcast: Broadcast | null = null;
  /** Slow motion at the finish: not in a room, where every phone would slow down with the host's screen. */
  slowMotion = true;
  private finishCam = false;
  /** The player is home: the camera looks back at the camels, each with its name and place. */
  private homeCam = false;
  private winnerCam = false;
  /** The camels in that picture, the one it is about first: the player, then a winner farther on. */
  around: Runner[] = [];

  /** `camera` is the player's race camera (Settings, or C / 1–3). */
  constructor(
    private readonly rig: CameraRig,
    private camera: RaceCam,
  ) {}

  reset() {
    this.timeScale = 1;
    this.finishCam = this.homeCam = this.winnerCam = false;
    this.excite = 0.15;
    this.honkEx = 0;
  }

  /** Switch the race camera; it cuts in now unless the finish camera is live. */
  setCamera(cam: RaceCam, race: Race | null) {
    this.camera = cam;
    if (race && !this.finishCam) this.rig.setMode(cam);
  }

  /** The camera after the current one (C key). */
  nextCamera(): RaceCam {
    return RACE_CAMS[(RACE_CAMS.indexOf(this.camera) + 1) % RACE_CAMS.length];
  }

  /** Back to normal speed and the results camera. */
  results() {
    this.timeScale = 1;
    this.finishCam = this.homeCam = this.winnerCam = false;
    this.rig.setMode('results');
  }

  update(raw: number, race: Race, riders: Runner[]) {
    const st = race.standings();
    const leader = st[0];
    const p = race.player;
    const rem = race.distance - leader.dist;

    this.excite = leader.finished ? 0.75 : 0.25 + 0.75 * smoothstep(race.distance * 0.35, 0, rem);
    this.honkEx = leader.finished ? 1.2 : 1 - Math.min(1, rem / (race.distance * 0.3));
    if (this.broadcast) return this.broadcast.update(raw, race, riders);

    // TV-style finish camera + slow motion, but only when the player is in the fight
    const contender = p.finished || leader.dist - p.dist < 18;
    const wantFinish = contender && rem < 45 && leader.dist < race.distance + 9 && race.time > 1;
    const home = p.finished && !wantFinish && (this.finishCam || race.time - p.finishTime > HOME);
    if (wantFinish !== this.finishCam) {
      this.finishCam = wantFinish;
      this.rig.setMode(wantFinish ? 'finish' : this.camera);
    }
    if (home && !this.homeCam) {
      this.homeCam = true;
      this.rig.setMode('front');
    }
    if (this.homeCam) {
      if (!this.winnerCam && race.time - p.finishTime > WINNER && leader.dist - p.dist > SPAN) {
        this.winnerCam = true;
        this.rig.cutTo('front');
      }
      const main = this.winnerCam ? leader : p;
      this.around = [main, ...st.filter((r) => r !== main && r !== p && r.dist < main.dist + SPAN)];
    }
    // leave the start camera once the field is away
    if (!this.finishCam && this.rig.mode === 'gate' && p.dist > 12) this.rig.setMode(this.camera);

    const close = st.length > 1 && Math.abs(st[0].dist - st[1].dist) < 2;
    const slow = this.slowMotion && this.finishCam && rem < 14 && rem > -5 ? (close ? 0.3 : 0.5) : 1;
    this.timeScale += (slow - this.timeScale) * Math.min(1, raw * 6);
  }
}
