// The game's rules and state, with no drawing and no browser in it: the figure-eight track
// geometry, the car physics, lap and checkpoint tracking, and the ghost-car recording. step()
// advances one fixed step and returns what happened as bit flags, so the caller can react
// without the world knowing about screens or sound. Nothing here allocates after createWorld
// returns, except the per-lap ghost recording (one small object per step, capped at one lap).
import { CAR, FIELD, LAPS, SECTORS, STEP, TRACK_HALF_WIDTH, TRACK_POINTS, TRACK_SUBDIVISIONS } from './config.js';

export const EVENT_LAP = 1;
export const EVENT_FINISH = 2;

/** Catmull-Rom through the control points, closed, flattened to evenly spaced samples. */
function buildCentreline() {
  const pts = TRACK_POINTS;
  const n = pts.length;
  const raw = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < TRACK_SUBDIVISIONS; s += 1) {
      const t = s / TRACK_SUBDIVISIONS;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      raw.push({ x, y });
    }
  }
  // Resample to even arc-length spacing so the ghost and the progress bar move steadily.
  const total = raw.length;
  const cum = [0];
  for (let i = 1; i <= total; i += 1) {
    const a = raw[i - 1];
    const b = raw[i % total];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const length = cum[total];
  const count = total;
  const spacing = length / count;
  const samples = [];
  let seg = 0;
  for (let i = 0; i < count; i += 1) {
    const target = i * spacing;
    while (seg < total - 1 && cum[seg + 1] < target) seg += 1;
    const a = raw[seg % total];
    const b = raw[(seg + 1) % total];
    const span = cum[seg + 1] - cum[seg] || 1;
    const f = Math.min(1, Math.max(0, (target - cum[seg]) / span));
    samples.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: 0 });
  }
  for (let i = 0; i < count; i += 1) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    a.angle = Math.atan2(b.y - a.y, b.x - a.x);
  }
  return { samples, length, count };
}

const TWO_PI = Math.PI * 2;

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= TWO_PI;
  while (d < -Math.PI) d += TWO_PI;
  return d;
}

export function createWorld(random) {
  const track = buildCentreline();
  const count = track.count;
  const sectorSize = count / SECTORS;
  const car = { x: 0, y: 0, angle: 0, speed: 0, offTrack: false };
  const state = {
    track,
    car,
    lap: 1,
    raceTime: 0,
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    finished: false,
    finalTime: 0,
    nextSector: 1,
    nearest: 0,
    /** Best-lap ghost: positions per step, plus that lap's time in seconds. */
    ghost: null,
    ghostLapTime: 0,
    progress: 0,
  };
  let recording = [];

  function placeAtStart() {
    // A few samples before the finish line, facing along the track.
    const idx = (count - 8 + count) % count;
    const s = track.samples[idx];
    car.x = s.x;
    car.y = s.y;
    car.angle = s.angle;
    car.speed = 0;
    car.offTrack = false;
    state.nearest = idx;
    state.nextSector = 1;
    state.progress = 0;
  }

  function reset() {
    placeAtStart();
    state.lap = 1;
    state.raceTime = 0;
    state.lapStart = 0;
    state.lapTimes = [];
    state.finished = false;
    state.finalTime = 0;
    recording = [];
  }

  function setBestLap(ms, ghost) {
    state.bestLap = ms;
    if (ghost) {
      state.ghost = ghost;
      state.ghostLapTime = ms / 1000;
    }
  }

  /** Nearest centreline sample to the car; a local search around the last one is enough, since
   * the car moves a few samples per step, and a full search runs when it ever loses the thread. */
  function nearestSample() {
    const range = 48;
    let best = state.nearest;
    let bestD = Infinity;
    for (let d = -range; d <= range; d += 1) {
      const i = (state.nearest + d + count) % count;
      const s = track.samples[i];
      const dist = (s.x - car.x) * (s.x - car.x) + (s.y - car.y) * (s.y - car.y);
      if (dist < bestD) {
        bestD = dist;
        best = i;
      }
    }
    if (bestD > TRACK_HALF_WIDTH * TRACK_HALF_WIDTH * 9) {
      // Lost the thread (a jump or a wild slide): search the whole loop once.
      for (let i = 0; i < count; i += 1) {
        const s = track.samples[i];
        const dist = (s.x - car.x) * (s.x - car.x) + (s.y - car.y) * (s.y - car.y);
        if (dist < bestD) {
          bestD = dist;
          best = i;
        }
      }
    }
    state.nearest = best;
    return { index: best, dist: Math.sqrt(bestD) };
  }

  function onTrackInfo() {
    const { index, dist } = nearestSample();
    const sector = Math.floor(index / sectorSize);
    return { index, dist, sector };
  }

  function step(dt, controls) {
    if (state.finished) return 0;
    let events = 0;
    state.raceTime += dt;
    const info = onTrackInfo();
    car.offTrack = info.dist > TRACK_HALF_WIDTH;

    // --- speed: throttle, brake/reverse, or coast ---
    const maxSpeed = car.offTrack ? CAR.maxSpeed * CAR.offTrackSpeed : CAR.maxSpeed;
    if (controls.throttle) {
      car.speed = Math.min(maxSpeed, car.speed + CAR.accel * dt);
      if (car.speed < 0) car.speed = Math.min(0, car.speed + CAR.brake * dt);
    } else if (controls.brake) {
      if (car.speed > 0) car.speed = Math.max(0, car.speed - CAR.brake * dt);
      else car.speed = Math.max(-CAR.maxReverse, car.speed - CAR.accel * dt);
    } else if (car.speed > 0) {
      car.speed = Math.max(0, car.speed - CAR.drag * dt);
    } else if (car.speed < 0) {
      car.speed = Math.min(0, car.speed + CAR.drag * dt);
    }
    if (car.speed > maxSpeed) car.speed = Math.max(maxSpeed, car.speed - CAR.brake * dt);

    // --- steering: turn rate scales linearly with speed, weaker off-track ---
    const steerScale = Math.min(1, Math.abs(car.speed) / CAR.fullSteerSpeed) * (car.offTrack ? CAR.offTrackGrip : 1);
    const turn = (CAR.turnRate * Math.PI / 180) * steerScale * dt;
    car.angle += controls.steer * turn * (car.speed < 0 ? -1 : 1);

    // --- move, then the field walls deflect the car instead of trapping it ---
    car.x += Math.cos(car.angle) * car.speed * dt;
    car.y += Math.sin(car.angle) * car.speed * dt;
    const margin = 14;
    if (car.x < margin) {
      car.x = margin;
      car.angle = Math.PI - car.angle;
      car.speed *= 0.8;
    } else if (car.x > FIELD.width - margin) {
      car.x = FIELD.width - margin;
      car.angle = Math.PI - car.angle;
      car.speed *= 0.8;
    }
    if (car.y < margin) {
      car.y = margin;
      car.angle = -car.angle;
      car.speed *= 0.8;
    } else if (car.y > FIELD.height - margin) {
      car.y = FIELD.height - margin;
      car.angle = -car.angle;
      car.speed *= 0.8;
    }

    // --- record this step for a possible best-lap ghost ---
    recording.push({ x: car.x, y: car.y, angle: car.angle });

    // --- checkpoints, in order; a lap counts only after every sector was visited ---
    const after = onTrackInfo();
    const sector = after.sector;
    if (sector === state.nextSector) {
      if (state.nextSector === 0) {
        const lapMs = Math.round((state.raceTime - state.lapStart) * 1000);
        state.lapTimes.push(lapMs);
        if (state.bestLap === null || lapMs < state.bestLap) {
          state.bestLap = lapMs;
          state.ghost = recording;
          state.ghostLapTime = lapMs / 1000;
        }
        recording = [];
        events |= EVENT_LAP;
        if (state.lap >= LAPS) {
          state.finished = true;
          state.finalTime = state.raceTime;
          return events | EVENT_FINISH;
        }
        state.lap += 1;
        state.lapStart = state.raceTime;
        state.nextSector = 1;
      } else {
        state.nextSector = (state.nextSector + 1) % SECTORS;
      }
    }
    const sectorProgress = state.nextSector === 0 ? SECTORS : state.nextSector;
    state.progress = Math.min(1, ((state.lap - 1) + (sectorProgress / SECTORS)) / LAPS);
    return events;
  }

  /**
   * A simple autopilot: aim at a lookahead point on the centreline, brake for sharp bends.
   * The lookahead shortens in a bend so the car follows the centreline instead of cutting
   * across the hairpin. `pace` scales the target speed (the play scene drives at 0.7 so the
   * ghost visibly pulls ahead). Used for the reference ghost, the screenshot scenes, and the
   * headless play-test.
   */
  function autopilot(pace = 1) {
    const { index } = nearestSample();
    const near = track.samples[(index + 8) % count];
    const bend = Math.abs(angleDiff(near.angle, track.samples[index].angle));
    const look = bend > 0.28 ? 12 : 26;
    const ahead = track.samples[(index + look) % count];
    const want = Math.atan2(ahead.y - car.y, ahead.x - car.x);
    const diff = angleDiff(want, car.angle);
    const steer = diff > 0.12 ? 1 : diff < -0.12 ? -1 : diff > 0.03 ? 0.5 : diff < -0.03 ? -0.5 : 0;
    const targetSpeed = (bend > 0.28 || Math.abs(diff) > 0.6 ? 330 : CAR.maxSpeed) * pace;
    return {
      steer,
      throttle: car.speed < targetSpeed,
      brake: car.speed > targetSpeed + 60,
    };
  }

  /**
   * Drive one reference lap with the autopilot and keep it as the ghost until the player beats
   * it, so the ghost car is on track from the very first lap. Returns the lap time in ms.
   */
  function buildReferenceGhost() {
    const saved = { ...car };
    const savedState = {
      lap: state.lap, raceTime: state.raceTime, lapStart: state.lapStart,
      lapTimes: state.lapTimes, finished: state.finished, nextSector: state.nextSector,
      nearest: state.nearest, bestLap: state.bestLap,
    };
    reset();
    const limit = 60 * 180;
    let ms = 0;
    for (let i = 0; i < limit; i += 1) {
      const events = step(STEP, autopilot());
      if (events & EVENT_LAP) {
        ms = state.lapTimes[0];
        break;
      }
    }
    const ghost = state.ghost;
    const ghostTime = state.ghostLapTime;
    // Restore the pre-ghost state: the reference lap must not count as played.
    car.x = saved.x;
    car.y = saved.y;
    car.angle = saved.angle;
    car.speed = saved.speed;
    car.offTrack = saved.offTrack;
    state.lap = savedState.lap;
    state.raceTime = savedState.raceTime;
    state.lapStart = savedState.lapStart;
    state.lapTimes = savedState.lapTimes;
    state.finished = savedState.finished;
    state.nextSector = savedState.nextSector;
    state.nearest = savedState.nearest;
    state.bestLap = savedState.bestLap;
    recording = [];
    if (ghost && ms > 0) {
      state.ghost = ghost;
      state.ghostLapTime = ghostTime;
      state.bestLap = ms;
      return ms;
    }
    // The autopilot never finished a lap: fall back to the centreline itself as the ghost path.
    const path = track.samples.map((s) => ({ x: s.x, y: s.y, angle: s.angle }));
    const lapSeconds = track.length / 480;
    state.ghost = path;
    state.ghostLapTime = lapSeconds;
    state.bestLap = Math.round(lapSeconds * 1000);
    return state.bestLap;
  }

  /** Ghost car pose at `lapTime` seconds into the current lap, or null when there is none. */
  function ghostAt(lapTime) {
    if (!state.ghost || state.ghostLapTime <= 0) return null;
    const t = Math.min(lapTime, state.ghostLapTime);
    const index = Math.min(state.ghost.length - 1, Math.floor((t / state.ghostLapTime) * state.ghost.length));
    return state.ghost[index];
  }

  reset();
  return { state, reset, step, autopilot, buildReferenceGhost, ghostAt, setBestLap, placeAtStart };
}
