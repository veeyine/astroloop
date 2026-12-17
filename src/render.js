// Drawing only: the world's state and the current screen in, pixels out. The 1280x720 playfield
// is scaled to fit the window and centred, the margin filled with the backdrop colour. Flat
// vector shapes and canvas text for the HUD and the panels. Text that holds a number is rebuilt
// only when the number changes, so a frame allocates nothing.
import { FIELD, FONT, LAPS, PALETTE, PX_PER_KMH, TRACK_HALF_WIDTH } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

/** The panel's width; its height grows with its lines: room for the title, the lines and the prompt. */
const PANEL = { width: 640, top: 150, line: 34, bottom: 76 };

/** Format milliseconds as m:ss.t (0:07.5); null becomes --:--.- . */
export function formatTime(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '--:--.-';
  const total = Math.max(0, Math.round(ms / 100));
  const minutes = Math.floor(total / 600);
  const seconds = Math.floor((total % 600) / 10);
  const tenths = total % 10;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  let lastScreen = '';

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align) {
    if (!fonts.has(size)) fonts.set(size, `${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function tracePath(samples, close) {
    context.beginPath();
    context.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < samples.length; i += 1) context.lineTo(samples[i].x, samples[i].y);
    if (close) context.closePath();
  }

  function drawTrack(state) {
    const samples = state.track.samples;
    // Grass, with a darker mown band to break up the flat green.
    context.fillStyle = PALETTE.grass;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.grassDark;
    context.fillRect(0, 0, FIELD.width, 36);
    context.fillRect(0, FIELD.height - 36, FIELD.width, 36);

    // White kerb edge, then the asphalt, then a dashed centre line.
    context.lineJoin = 'round';
    context.lineCap = 'round';
    tracePath(samples, true);
    context.strokeStyle = PALETTE.trackEdge;
    context.lineWidth = TRACK_HALF_WIDTH * 2 + 12;
    context.stroke();
    tracePath(samples, true);
    context.strokeStyle = PALETTE.track;
    context.lineWidth = TRACK_HALF_WIDTH * 2;
    context.stroke();
    // Red kerb dashes over the white edge, on both sides of the track.
    context.setLineDash([16, 16]);
    for (const side of [-1, 1]) {
      context.beginPath();
      for (let i = 0; i < samples.length; i += 1) {
        const s = samples[i];
        const nx = Math.cos(s.angle + Math.PI / 2) * (TRACK_HALF_WIDTH + 3) * side;
        const ny = Math.sin(s.angle + Math.PI / 2) * (TRACK_HALF_WIDTH + 3) * side;
        if (i === 0) context.moveTo(s.x + nx, s.y + ny);
        else context.lineTo(s.x + nx, s.y + ny);
      }
      context.closePath();
      context.strokeStyle = PALETTE.kerbRed;
      context.lineWidth = 6;
      context.stroke();
    }
    context.setLineDash([]);
    tracePath(samples, true);
    context.setLineDash([26, 30]);
    context.strokeStyle = PALETTE.centreLine;
    context.lineWidth = 3;
    context.stroke();
    context.setLineDash([]);

    drawFinishLine(samples);
    drawBridge(state);
    drawChevrons(samples);
  }

  function drawFinishLine(samples) {
    const s = samples[0];
    const nx = Math.cos(s.angle + Math.PI / 2);
    const ny = Math.sin(s.angle + Math.PI / 2);
    const cols = 8;
    const rows = 2;
    const cell = (TRACK_HALF_WIDTH * 2) / cols;
    const along = 7;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const across = -TRACK_HALF_WIDTH + c * cell;
        const fwd = (r - 0.5) * along;
        context.fillStyle = (r + c) % 2 === 0 ? PALETTE.finishWhite : PALETTE.finishBlack;
        context.save();
        context.translate(s.x + nx * across + Math.cos(s.angle) * fwd, s.y + ny * across + Math.sin(s.angle) * fwd);
        context.rotate(s.angle);
        context.fillRect(-along / 2, -cell / 2, along, cell);
        context.restore();
      }
    }
    // The glowing red start/finish arch over the line.
    context.save();
    context.translate(s.x, s.y);
    context.rotate(s.angle);
    context.strokeStyle = PALETTE.arch;
    context.lineWidth = 6;
    context.shadowColor = PALETTE.arch;
    context.shadowBlur = 18;
    context.beginPath();
    context.moveTo(-TRACK_HALF_WIDTH - 8, -8);
    context.lineTo(-TRACK_HALF_WIDTH - 8, -52);
    context.lineTo(TRACK_HALF_WIDTH + 8, -52);
    context.lineTo(TRACK_HALF_WIDTH + 8, -8);
    context.stroke();
    context.restore();
  }

  /** The overpass: the second crossing pass is drawn as a bridge deck over the first. */
  function drawBridge(state) {
    const samples = state.track.samples;
    // The two passes through (640, 360) sit one in each half of the loop; the second one
    // (the later sample) is the bridge deck.
    let cross = -1;
    let bestD = Infinity;
    for (let i = Math.floor(samples.length / 2); i < samples.length; i += 1) {
      const dx = samples[i].x - 640;
      const dy = samples[i].y - 360;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        cross = i;
      }
    }
    const half = 14;
    const a = samples[(cross - half + samples.length) % samples.length];
    const b = samples[(cross + half) % samples.length];
    context.save();
    context.strokeStyle = PALETTE.bridge;
    context.lineWidth = TRACK_HALF_WIDTH * 2 + 6;
    context.lineCap = 'butt';
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.stroke();
    context.strokeStyle = PALETTE.bridgeRail;
    context.lineWidth = 3;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * (TRACK_HALF_WIDTH + 2);
    const ny = (dx / len) * (TRACK_HALF_WIDTH + 2);
    context.beginPath();
    context.moveTo(a.x + nx, a.y + ny);
    context.lineTo(b.x + nx, b.y + ny);
    context.moveTo(a.x - nx, a.y - ny);
    context.lineTo(b.x - nx, b.y - ny);
    context.stroke();
    context.restore();
  }

  /** Yellow chevrons on the outside of the Omega Bend (the left hairpin). */
  function drawChevrons(samples) {
    // The hairpin is the leftmost stretch of the loop, about a third of the way round.
    const start = Math.floor(samples.length * 0.31);
    for (let k = 0; k < 5; k += 1) {
      const s = samples[(start + k * 6) % samples.length];
      const nx = Math.cos(s.angle + Math.PI / 2);
      const ny = Math.sin(s.angle + Math.PI / 2);
      context.save();
      context.translate(s.x + nx * (TRACK_HALF_WIDTH + 14), s.y + ny * (TRACK_HALF_WIDTH + 14));
      context.rotate(s.angle);
      context.fillStyle = PALETTE.car;
      context.beginPath();
      context.moveTo(10, 0);
      context.lineTo(-8, -9);
      context.lineTo(-8, 9);
      context.closePath();
      context.fill();
      context.restore();
    }
  }

  function drawCar(x, y, angle, color, alpha) {
    context.save();
    context.globalAlpha = alpha;
    context.translate(x, y);
    context.rotate(angle);
    // Body.
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(-17, -9, 34, 18, 5);
    context.fill();
    // Windshield and spoiler, black.
    context.fillStyle = PALETTE.carDark;
    context.fillRect(-2, -7, 8, 14);
    context.fillRect(-17, -11, 4, 22);
    // Nose stripe.
    context.fillStyle = PALETTE.carDark;
    context.fillRect(13, -3, 4, 6);
    context.restore();
  }

  function drawMinimap(state) {
    const x0 = 24;
    const y0 = FIELD.height - 92;
    const w = 190;
    const h = 68;
    const scale = Math.min(w / FIELD.width, h / FIELD.height);
    const ox = x0 + (w - FIELD.width * scale) / 2;
    const oy = y0 + (h - FIELD.height * scale) / 2;
    context.fillStyle = 'rgba(16, 24, 32, 0.72)';
    context.fillRect(x0 - 8, y0 - 8, w + 16, h + 16);
    const samples = state.track.samples;
    context.beginPath();
    for (let i = 0; i < samples.length; i += 1) {
      const px = ox + samples[i].x * scale;
      const py = oy + samples[i].y * scale;
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.strokeStyle = PALETTE.trackEdge;
    context.lineWidth = 2;
    context.stroke();
    const car = state.car;
    context.fillStyle = PALETTE.car;
    context.beginPath();
    context.arc(ox + car.x * scale, oy + car.y * scale, 4, 0, Math.PI * 2);
    context.fill();
    // Progress bar under the map.
    context.fillStyle = 'rgba(238, 241, 245, 0.25)';
    context.fillRect(x0 - 8, y0 + h + 4, w + 16, 6);
    context.fillStyle = PALETTE.accent;
    context.fillRect(x0 - 8, y0 + h + 4, (w + 16) * state.progress, 6);
  }

  function drawHud(state, ghostPose) {
    const car = state.car;
    const lapMs = Math.round((state.raceTime - state.lapStart) * 1000);
    context.textBaseline = 'top';
    text(`LAP ${Math.min(state.lap, LAPS)}/${LAPS}`, 24, 18, 30, PALETTE.text, 'left');
    text(formatTime(Math.round(state.raceTime * 1000)), FIELD.width / 2, 18, 30, PALETTE.text, 'center');
    text(`LAP TIME ${formatTime(lapMs)}`, FIELD.width - 24, 18, 26, PALETTE.text, 'right');
    text(`BEST ${formatTime(state.bestLap)}`, FIELD.width - 24, 50, 26, PALETTE.accent, 'right');
    const kmh = Math.round(Math.abs(car.speed) / PX_PER_KMH);
    text(`${kmh}`, FIELD.width - 24, FIELD.height - 78, 52, PALETTE.text, 'right');
    text('km/h', FIELD.width - 24, FIELD.height - 30, 20, PALETTE.muted, 'right');
    if (car.offTrack) text('OFF TRACK', 24, 56, 22, PALETTE.kerbRed, 'left');
    drawMinimap(state);
    void ghostPose;
  }

  function drawPanel(title, lines, prompt) {
    const height = PANEL.top + lines.length * PANEL.line + PANEL.bottom;
    const x = (FIELD.width - PANEL.width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = 'rgba(16, 24, 32, 0.88)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.panel;
    context.fillRect(x, y, PANEL.width, height);
    context.strokeStyle = PALETTE.accent;
    context.lineWidth = 3;
    context.strokeRect(x, y, PANEL.width, height);
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 78, 48, PALETTE.text, 'center');
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], FIELD.width / 2, y + PANEL.top + index * PANEL.line, 22, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 38, 24, PALETTE.accent, 'center');
  }

  /** Paint one frame: the track, the cars, then the HUD or a panel for the screen the game is on. */
  function draw(state, screen, ghostPose, best) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawTrack(state);
    if (ghostPose) drawCar(ghostPose.x, ghostPose.y, ghostPose.angle, PALETTE.ghost, 0.45);
    const car = state.car;
    drawCar(car.x, car.y, car.angle, PALETTE.car, 1);
    if (screen === SCREEN_TITLE) {
      drawPanel('ASTROLOOP CIRCUIT', [
        'Top-down circuit racer. 3 laps against your best-lap ghost.',
        'Steer with Arrow keys or WASD. Up accelerates, Down brakes.',
        `Best lap: ${formatTime(best)}`,
        '',
      ], 'PRESS ENTER TO START');
      lastScreen = screen;
      return;
    }
    drawHud(state, ghostPose);
    if (screen === SCREEN_PAUSED) {
      drawPanel('PAUSED', ['The clock is stopped. The ghost waits for you.'], 'PRESS P TO RESUME');
    } else if (screen === SCREEN_OVER) {
      const lines = [
        `Final time: ${formatTime(Math.round(state.finalTime * 1000))}`,
        `Best lap: ${formatTime(state.bestLap)}`,
        ...state.lapTimes.map((ms, i) => `Lap ${i + 1}: ${formatTime(ms)}`),
        '',
      ];
      drawPanel('RACE COMPLETE', lines, 'PRESS R TO RESTART');
    }
    lastScreen = screen;
    void lastScreen;
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
