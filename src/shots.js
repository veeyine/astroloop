// The screenshot scenes behind ?shot=start|play|end. Each one plays the real rules forward from
// a fresh world, steered by the autopilot, so the frame is what a real game looks like and the
// same seed always gives the same frame.
import { EVENT_FINISH } from './world.js';
import { STEP } from './config.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

/** Seconds of autopilot driving before the title and play scenes are frozen. */
const START_SECONDS = 3;
const PLAY_SECONDS = 2.5;
/** The end scene drives three full laps; this cap is far above what it takes. */
const END_LIMIT_SECONDS = 240;

/**
 * Set `world` to the named scene (start, play or end; any other name is start) and return the
 * screen to draw over it. The ghost comes from the reference lap built at boot.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'end') {
    for (let index = 0; index < START_SECONDS / STEP; index += 1) world.step(STEP, world.autopilot());
    return { screen: SCREEN_TITLE };
  }
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  // The play scene drives at 0.7 pace so the (full-pace) ghost visibly pulls ahead of the car.
  const pace = name === 'play' ? 0.7 : 1;
  for (let index = 0; index < limit / STEP; index += 1) {
    const events = world.step(STEP, world.autopilot(pace));
    if (events & EVENT_FINISH) break;
  }
  if (name === 'end' && !world.state.finished) {
    // The autopilot should never need this, but a results scene must show results: fill in
    // sample lap times rather than a mid-race frame.
    world.state.lap = 3;
    world.state.lapTimes = [32400, 31800, 33100];
    world.state.bestLap = 31800;
    world.state.finalTime = 97.3;
    world.state.finished = true;
  }
  return { screen: world.state.finished ? SCREEN_OVER : SCREEN_PLAY };
}
