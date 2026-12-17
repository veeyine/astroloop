// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between four screens: title, play, paused and results.
//
// ?seed=N fixes the reference ghost. ?shot=start|play|end (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_FINISH, EVENT_LAP } from './world.js';
import { ACTION_CONFIRM, ACTION_PAUSE, ACTION_RESTART, createInput } from './input.js';
import { createRenderer, formatTime, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

/** The reference ghost: one autopilot lap, kept as the best lap until the player beats it. */
const referenceMs = world.buildReferenceGhost();
world.reset();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '', 10) || null;
  } catch {
    return null;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best lap then lasts this visit only.
  }
}

// A stored best lap from an earlier visit replaces the reference ghost's time on the HUD
// (the ghost itself stays the reference lap until a faster lap is driven in this visit).
const storedBest = readBest();
const bestForHud = storedBest !== null && storedBest < referenceMs ? storedBest : referenceMs;

function runShot(name) {
  const scene = stageShot(name, world);
  const lapTime = world.state.raceTime - world.state.lapStart;
  const ghostPose = world.ghostAt(lapTime);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, ghostPose, world.state.bestLap ?? bestForHud);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = bestForHud;
  let accumulator = 0;
  let last = performance.now();

  // Two tiny WebAudio tones: a 440 Hz beep at the start, a 523 -> 659 Hz chime at the finish.
  // The context is created on the first user gesture; there is no music and no samples.
  let audio = null;
  function beep(freq, when, seconds) {
    if (!audio) return;
    try {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = freq;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.0001, audio.currentTime + when);
      gain.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + when + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + when + seconds);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(audio.currentTime + when);
      osc.stop(audio.currentTime + when + seconds + 0.05);
    } catch {
      // Sound is decoration: a failure here must never stop the race.
    }
  }
  function ensureAudio() {
    if (audio) return;
    try {
      const Ctor = window.AudioContext ?? window.webkitAudioContext;
      if (Ctor) audio = new Ctor();
    } catch {
      audio = null;
    }
  }

  // Screen readers (and anyone watching the page's text) hear the screen changes and each lap.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    ensureAudio();
    world.reset();
    accumulator = 0;
    screen = SCREEN_PLAY;
    beep(440, 0, 0.18);
    announce('Racing. 3 laps. Beat your best lap ghost.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.state.bestLap !== null && world.state.bestLap < best) {
      best = world.state.bestLap;
      saveBest(best);
    }
    beep(523, 0, 0.22);
    beep(659, 0.22, 0.35);
    announce(`Race complete. Final time ${formatTime(Math.round(world.state.finalTime * 1000))}. Best lap ${formatTime(world.state.bestLap)}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startGame();
    else if (actions & ACTION_RESTART && screen === SCREEN_OVER) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Racing.');
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) return;
    const controls = testAutopilot ? world.autopilot() : input.controls();
    const events = world.step(STEP, controls);
    if (events & EVENT_LAP) {
      const lapMs = world.state.lapTimes[world.state.lapTimes.length - 1];
      announce(`Lap ${world.state.lapTimes.length} done in ${formatTime(lapMs)}.`);
    }
    if (events & EVENT_FINISH) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    const lapTime = world.state.raceTime - world.state.lapStart;
    renderer.draw(world.state, screen, world.ghostAt(lapTime), best);
  }

  // Leaving the tab pauses a running game rather than letting the clock run unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  // A small handle for the headless play-test: read the live state, and let the test switch the
  // car to the autopilot (the same driver the screenshot scenes use) to run laps unattended.
  let testAutopilot = false;
  window.__astro = {
    world,
    get testAutopilot() {
      return testAutopilot;
    },
    set testAutopilot(value) {
      testAutopilot = Boolean(value);
    },
    get screen() {
      return screen;
    },
  };

  announce('AstroLoop Circuit. Press Enter to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
