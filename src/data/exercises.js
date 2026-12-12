// Prepopulated body sections and exercises for Kinetic
// "Other" is always the last option in each list

export const BODY_SECTIONS = [
  'Chest',
  'Back',
  'Shoulders',
  'Front Arms',
  'Back Arms',
  'Legs',
  'Core',
  'Other',
];

export const EXERCISES_BY_SECTION = {
  Chest: [
    'Bench Press',
    'Incline Bench Press',
    'Decline Bench Press',
    'Dumbbell Fly',
    'Incline Dumbbell Fly',
    'Cable Fly',
    'Push-Ups',
    'Chest Dips',
    'Dumbbell Bench Press',
    'Incline Dumbbell Press',
    'Machine Chest Press',
    'Pec Deck',
    'Cable Crossover',
    'Other',
  ],
  Back: [
    'Deadlift',
    'Pull-Ups',
    'Lat Pulldown',
    'Seated Cable Row',
    'Bent-Over Row',
    'T-Bar Row',
    'Single-Arm Dumbbell Row',
    'Face Pull',
    'Dumbbell Pullover',
    'Chin-Ups',
    'Machine Row',
    'Straight-Arm Pulldown',
    'Inverted Row',
    'Rack Pull',
    'Other',
  ],
  Shoulders: [
    'Overhead Press',
    'Dumbbell Shoulder Press',
    'Lateral Raise',
    'Front Raise',
    'Rear Delt Fly',
    'Arnold Press',
    'Shrugs',
    'Cable Lateral Raise',
    'Machine Shoulder Press',
    'Upright Row',
    'Barbell Shrug',
    'Reverse Pec Deck',
    'Other',
  ],
  'Front Arms': [
    'Barbell Curl',
    'Dumbbell Curl',
    'Hammer Curl',
    'Concentration Curl',
    'Cable Curl',
    'Preacher Curl',
    'Incline Dumbbell Curl',
    'EZ-Bar Curl',
    'Spider Curl',
    'Reverse Curl',
    'Machine Curl',
    'Other',
  ],
  'Back Arms': [
    'Tricep Pushdown',
    'Skull Crusher',
    'Overhead Tricep Extension',
    'Close-Grip Bench Press',
    'Tricep Dips',
    'Kickback',
    'Rope Pushdown',
    'Cable Overhead Extension',
    'Bench Dips',
    'Diamond Push-Ups',
    'Machine Tricep Extension',
    'Other',
  ],
  Legs: [
    'Squat',
    'Leg Press',
    'Romanian Deadlift',
    'Leg Curl',
    'Leg Extension',
    'Lunges',
    'Calf Raise',
    'Hack Squat',
    'Front Squat',
    'Bulgarian Split Squat',
    'Seated Calf Raise',
    'Goblet Squat',
    'Hip Thrust',
    'Other',
  ],
  Core: [
    'Plank',
    'Crunches',
    'Hanging Leg Raise',
    'Cable Crunch',
    'Russian Twist',
    'Ab Wheel',
    'Sit-Ups',
    'Side Plank',
    'Mountain Climbers',
    'Bicycle Crunch',
    'Dead Bug',
    'Lying Leg Raise',
    'Other',
  ],
  Other: ['Other'],
};

export const WARMUP_TYPES = ['Treadmill', 'Steps'];

/**
 * What an exercise's weight MEANS, by default.
 *
 * LoadTypeChoice asks once per exercise whether the number you type is a total,
 * a per-hand dumbbell, or plates per side. The answer is nearly always implied
 * by the name -- a Dumbbell Curl is a pair, a Bench Press is a bar -- so having
 * to say it every time was asking a question the app already knew the answer
 * to, and leaving it unanswered logged half the weight.
 *
 * Picked per exercise rather than by keyword, because the keyword is wrong
 * often enough to matter: a Single-Arm Dumbbell Row, a Concentration Curl and
 * a Dumbbell Pullover all say "dumbbell" and all move exactly one bell, so
 * doubling them would be a silent 2x error in the tonnage.
 *
 * Bodyweight lifts are SINGLE: what you type is what moved, which is 0 for a
 * plain pull-up and the real number once you hang a plate from a belt.
 *
 * Absent from this map means null, which reads as SINGLE but is NOT the same:
 * null is "never asked", and that is what every exercise saved before load
 * types existed carries. See LOAD_TYPES in utils/analytics.js.
 */
const BARBELL = { loadType: 'barbell', barKg: 20 };
// An EZ / curl bar is nearer 10 kg than 20, and guessing 20 for one puts the
// whole lift out by half a plate a side.
const EZ_BAR  = { loadType: 'barbell', barKg: 10 };
const PAIR    = { loadType: 'dumbbell_pair', barKg: null };
const SINGLE  = { loadType: 'single', barKg: null };

export const EXERCISE_LOAD = {
  // Chest
  'Bench Press': BARBELL, 'Incline Bench Press': BARBELL,
  'Decline Bench Press': BARBELL, 'Close-Grip Bench Press': BARBELL,
  'Dumbbell Bench Press': PAIR, 'Incline Dumbbell Press': PAIR,
  'Dumbbell Fly': PAIR,
  'Incline Dumbbell Fly': PAIR,
  'Cable Fly': SINGLE, 'Cable Crossover': SINGLE, 'Pec Deck': SINGLE,
  'Machine Chest Press': SINGLE, 'Push-Ups': SINGLE, 'Chest Dips': SINGLE,

  // Back
  'Deadlift': BARBELL, 'Bent-Over Row': BARBELL, 'Rack Pull': BARBELL,
  // One bell, both versions -- not a pair.
  'Single-Arm Dumbbell Row': SINGLE, 'Dumbbell Pullover': SINGLE,
  'Pull-Ups': SINGLE, 'Chin-Ups': SINGLE, 'Inverted Row': SINGLE,
  'Lat Pulldown': SINGLE, 'Seated Cable Row': SINGLE, 'T-Bar Row': SINGLE,
  'Face Pull': SINGLE, 'Machine Row': SINGLE, 'Straight-Arm Pulldown': SINGLE,

  // Shoulders
  'Overhead Press': BARBELL, 'Upright Row': BARBELL, 'Barbell Shrug': BARBELL,
  'Dumbbell Shoulder Press': PAIR, 'Lateral Raise': PAIR, 'Front Raise': PAIR,
  'Rear Delt Fly': PAIR, 'Arnold Press': PAIR, 'Shrugs': PAIR,
  'Cable Lateral Raise': SINGLE, 'Machine Shoulder Press': SINGLE,
  'Reverse Pec Deck': SINGLE,

  // Front arms
  'Barbell Curl': BARBELL,
  'EZ-Bar Curl': EZ_BAR, 'Preacher Curl': EZ_BAR, 'Reverse Curl': EZ_BAR,
  'Dumbbell Curl': PAIR, 'Hammer Curl': PAIR, 'Incline Dumbbell Curl': PAIR,
  'Spider Curl': PAIR,
  'Concentration Curl': SINGLE, 'Cable Curl': SINGLE, 'Machine Curl': SINGLE,

  // Back arms
  'Skull Crusher': EZ_BAR,
  'Tricep Pushdown': SINGLE, 'Rope Pushdown': SINGLE,
  'Overhead Tricep Extension': SINGLE, 'Cable Overhead Extension': SINGLE,
  'Tricep Dips': SINGLE, 'Bench Dips': SINGLE, 'Diamond Push-Ups': SINGLE,
  'Kickback': SINGLE, 'Machine Tricep Extension': SINGLE,

  // Legs
  'Squat': BARBELL, 'Front Squat': BARBELL, 'Romanian Deadlift': BARBELL,
  'Hip Thrust': BARBELL,
  'Lunges': PAIR, 'Bulgarian Split Squat': PAIR, 'Calf Raise': PAIR,
  'Leg Press': SINGLE, 'Leg Curl': SINGLE, 'Leg Extension': SINGLE,
  'Hack Squat': SINGLE, 'Goblet Squat': SINGLE, 'Seated Calf Raise': SINGLE,

  // Core -- bodyweight throughout, plus the two that hold something.
  'Plank': SINGLE, 'Side Plank': SINGLE, 'Crunches': SINGLE, 'Sit-Ups': SINGLE,
  'Hanging Leg Raise': SINGLE, 'Lying Leg Raise': SINGLE,
  'Cable Crunch': SINGLE, 'Russian Twist': SINGLE, 'Ab Wheel': SINGLE,
  'Mountain Climbers': SINGLE, 'Bicycle Crunch': SINGLE, 'Dead Bug': SINGLE,
};

/**
 * The load type to start an exercise on, given its name.
 *
 * Catalogue names come from the map above. A name typed by hand falls back to
 * keywords, which is a guess -- but a guess that is right most of the time and
 * visibly wrong when it is not, which beats silently logging half a lift. The
 * single-bell exception is checked first, for the same reason it is in the map.
 *
 * Returns `{ loadType, barKg }`, or `{}` when there is nothing worth guessing,
 * so it can be spread straight onto an exercise without clobbering anything.
 */
export function defaultLoadFor(name) {
  if (!name || name === 'Other') return {};
  const known = EXERCISE_LOAD[name];
  if (known) return { ...known };

  const n = String(name).toLowerCase();
  if (/\b(single[- ]arm|one[- ]arm|concentration|goblet|pullover)\b/.test(n)) return { ...SINGLE };
  if (/\b(cable|machine|rope|pulldown|pushdown|press machine|bodyweight)\b/.test(n)) return { ...SINGLE };
  if (/\bdumbbells?\b/.test(n)) return { ...PAIR };
  if (/\b(ez[- ]bar|curl bar)\b/.test(n)) return { ...EZ_BAR };
  if (/\b(barbell|bench press|deadlift|squat|shrug)\b/.test(n)) return { ...BARBELL };
  return {};
}

// Exercise type constants
export const EXERCISE_TYPES = {
  REGULAR:   'regular',
  COMBO:     'combo',
  WARMUP:    'warmup',
  INTERVALS: 'intervals', // generalized to "Cardio" — see CARDIO_TYPES below
};

// Cardio subtypes — all stored under EXERCISE_TYPES.INTERVALS, discriminated
// by the exercise's `cardioType` field. Absent/undefined `cardioType` is
// treated as 'intervals' everywhere, so pre-existing saved sessions and
// synced history (which predate this field) keep working unchanged.
export const CARDIO_TYPES = {
  INTERVALS: 'intervals',
  TREADMILL: 'treadmill',
  STAIRS:    'stairs',
};

export const CARDIO_TYPE_LABELS = {
  [CARDIO_TYPES.INTERVALS]: 'Intervals',
  [CARDIO_TYPES.TREADMILL]: 'Treadmill',
  [CARDIO_TYPES.STAIRS]:    'Stairs',
};
