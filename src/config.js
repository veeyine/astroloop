// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical area;
// the renderer scales it to the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Race length, in laps. */
export const LAPS = 3;

/** Car physics (spec section 2). Max speed 720 px/s reads as 240 km/h on the HUD. */
export const CAR = {
  length: 34,
  width: 18,
  accel: 900,
  brake: 1800,
  maxSpeed: 720,
  maxReverse: 180,
  /** Degrees per second at full speed; steering scales linearly with speed below this. */
  turnRate: 210,
  /** Below this speed the steering fades linearly to nothing. */
  fullSteerSpeed: 300,
  /** Coasting drag when neither pedal is pressed, px/s^2. */
  drag: 420,
  /** Off-track: max speed and steering are cut by these factors. */
  offTrackSpeed: 0.5,
  offTrackGrip: 0.7,
};

/** Pixels per second that read as one km/h on the HUD (720 px/s = 240 km/h). */
export const PX_PER_KMH = 3;

/**
 * The circuit centreline, as control points in driving order for a closed Catmull-Rom spline.
 * A figure-eight: the two lobes meet at the central overpass (640, 360), the left hairpin is the
 * Omega Bend, and the start/finish sits on the wide bottom straight of the right lobe.
 */
export const TRACK_POINTS = [
  [880, 620], // start / finish, bottom straight
  [790, 600],
  [640, 360], // overpass crossing, first pass
  [460, 170],
  [260, 150],
  [140, 330], // Omega Bend (left hairpin)
  [160, 500],
  [300, 615],
  [490, 600],
  [640, 360], // overpass crossing, second pass
  [820, 170],
  [1020, 150],
  [1140, 330], // right hairpin
  [1120, 500],
  [980, 615],
];

/** Samples per spline segment when the centreline is flattened; sets the checkpoint resolution. */
export const TRACK_SUBDIVISIONS = 24;

/** Half the drivable track width, in pixels. */
export const TRACK_HALF_WIDTH = 55;

/** Sectors around the lap: a lap only counts when every sector is visited in order. */
export const SECTORS = 8;

export const PALETTE = {
  backdrop: '#101820',
  grass: '#27ae60',
  grassDark: '#229954',
  track: '#2c3e50',
  trackEdge: '#ecf0f1',
  kerbRed: '#e74c3c',
  kerbWhite: '#ecf0f1',
  centreLine: '#bdc3c7',
  car: '#f1c40f',
  carDark: '#1a1a1a',
  ghost: '#00e5ff',
  finishBlack: '#111111',
  finishWhite: '#f8f8f8',
  arch: '#e74c3c',
  bridge: '#34495e',
  bridgeRail: '#f1c40f',
  panel: '#1c2833',
  text: '#eef1f5',
  muted: '#aab4be',
  accent: '#f1c40f',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best lap (milliseconds) is kept between visits (this browser only). */
export const BEST_KEY = 'astroloop-circuit.best-lap-ms';
