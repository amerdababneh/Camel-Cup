import { Vector3 } from 'three';
import type { CamelAudio } from '../audio/CamelAudio';
import type { CameraRig } from '../camera/CameraRig';
import type { Car, CarFleet } from '../cars/CarFleet';
import type { Race } from '../race/Race';

const tmp = new Vector3();
const right = new Vector3();

/** Wires race and fleet events to sound: footfalls near the camera, horns placed in stereo. */
export class RaceSounds {
  constructor(
    private readonly audio: CamelAudio,
    private readonly rig: CameraRig,
    race: Race,
    private readonly fleet: CarFleet,
  ) {
    // footfalls: the player's camel up close, and any other camel near the camera, panned to its side
    race.onFootfall = (r, n) => {
      const m = rig.mode;
      const close = m === 'chase' || m === 'side';
      const pace = Math.min(1, r.speed / 12);
      if (r === race.player && close) {
        for (let i = 0; i < n; i++) audio.footfall(pace * 0.3);
        return;
      }
      const cam = rig.camera;
      tmp.copy(r.pos).sub(cam.position);
      const d = tmp.length();
      if (d > 14) return;
      right.set(1, 0, 0).applyQuaternion(cam.quaternion);
      const pan = d > 0.1 ? (tmp.dot(right) / d) * 0.8 : 0;
      const vol = pace * 0.18 * Math.min(1, 3 / (1 + d * 0.5));
      for (let i = 0; i < n; i++) audio.footfall(vol, pan);
    };
    race.onSprint = (r) => {
      if (r.isPlayer) {
        this.honk(fleet.playerCar, true);
      } else if (Math.random() < 0.3) {
        const car = fleet.cars.find((c) => c.follow === r);
        if (car) this.honk(car, Math.random() < 0.5);
      }
    };
    fleet.onHonk = (car) => this.honk(car, Math.random() < 0.3);
  }

  /** Engine drone from the cars near the camera. */
  update(paused: boolean) {
    this.audio.setEngines(paused ? 0 : this.fleet.engineLevel(this.rig.camera.position), this.fleet.playerCar.speed);
  }

  /** A car horn, placed relative to the camera. */
  private honk(car: Car, double: boolean) {
    const cam = this.rig.camera;
    tmp.set(car.x, 1, car.z).sub(cam.position);
    const d = tmp.length();
    right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    const pan = d > 0.1 ? tmp.dot(right) / d : 0;
    let vol = 0.4 / (1 + d / 28);
    if (car.isPlayer) vol = Math.max(vol, 0.32);
    this.audio.horn(vol, pan, 0.86 + (car.weave % 1) * 0.32, double);
  }
}
