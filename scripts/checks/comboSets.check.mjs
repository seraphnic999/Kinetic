/**
 * The Dec 10 session, as it is actually stored.
 *
 * Four supersets, every one of them named "Combo" — which is what made the
 * editor pool all twelve rounds and show Romanian Deadlift twelve sets at four
 * different weights. The shape below is copied from the real row.
 */
import { mkdtempSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'kin-'));
const load = async (src, name) => {
  copyFileSync(src, join(dir, name));
  return import('file://' + join(dir, name).replace(/\\/g, '/'));
};
const TE = await load('src/utils/timelineEdit.js', 'timelineEdit.mjs');

let pass = 0, fail = 0;
const ok = (label, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('PASS ', label); }
  else { fail++; console.log('FAIL ', label, '\n   got  ', g, '\n   want ', w); }
};

const combo = (setNumber, stations) => ({
  action: 'set_done', exerciseName: 'Combo', setNumber,
  subExercises: stations.map(([name, weight]) => ({ name, weight, reps: 10 })),
});

const timeline = [
  { action: 'set_done', exerciseName: 'Squat', setNumber: 1, weight: 32, reps: 10 },
  combo(1, [['Romanian Deadlift', 32], ['Plank', 0]]),
  combo(2, [['Romanian Deadlift', 32], ['Plank', 0]]),
  combo(3, [['Romanian Deadlift', 32], ['Plank', 0]]),
  { action: 'set_done', exerciseName: 'Lat Pulldown', setNumber: 1, weight: 50, reps: 10 },
  combo(1, [['Dumbbell Fly', 10], ['Bench Press', 20]]),
  combo(2, [['Dumbbell Fly', 10], ['Bench Press', 20]]),
  combo(3, [['Dumbbell Fly', 10], ['Bench Press', 20]]),
  combo(1, [['Lateral Raise', 6], ['Front Raise', 6]]),
  combo(2, [['Lateral Raise', 6], ['Front Raise', 6]]),
  combo(3, [['Lateral Raise', 6], ['Front Raise', 6]]),
  combo(1, [['Dumbbell Curl', 15], ['Tricep Pushdown', 59]]),
  combo(2, [['Dumbbell Curl', 15], ['Tricep Pushdown', 59]]),
  combo(3, [['Dumbbell Curl', 15], ['Tricep Pushdown', 59]]),
];

// ── THE BUG, as reported ──────────────────────────────────────────────────
const pooled = TE.listSets(timeline, { exerciseName: 'Combo' });
ok('the old route pools all four combos into one list',
   pooled.length, 12);
ok('...which is where "Romanian Deadlift, 12 sets" came from',
   pooled.map(x => x.subExercises?.[0]?.weight), [32,32,32,10,10,10,6,6,6,15,15,15]);

// ── THE FIX ───────────────────────────────────────────────────────────────
const rdl = TE.listStationSets(timeline, 'Romanian Deadlift');
ok('a station sees only its own combo', rdl.length, 3);
ok('...at its own weight', rdl.map(x => x.weight), [32, 32, 32]);
ok('...numbered from one', rdl.map(x => x.n), [1, 2, 3]);

ok('the second combo resolves too (it silently fell back to steppers before)',
   TE.listStationSets(timeline, 'Bench Press').map(x => x.weight), [20, 20, 20]);
ok('and the fourth', TE.listStationSets(timeline, 'Tricep Pushdown').map(x => x.weight),
   [59, 59, 59]);
ok('every station of all four combos now resolves',
   ['Romanian Deadlift','Plank','Dumbbell Fly','Bench Press','Lateral Raise',
    'Front Raise','Dumbbell Curl','Tricep Pushdown']
     .map(n => TE.listStationSets(timeline, n).length), [3,3,3,3,3,3,3,3]);

ok('each station carries its own position in the round',
   [TE.listStationSets(timeline, 'Romanian Deadlift')[0].subIndex,
    TE.listStationSets(timeline, 'Plank')[0].subIndex], [0, 1]);

// ── Correcting one ────────────────────────────────────────────────────────
const one = TE.listStationSets(timeline, 'Bench Press')[1];
const patched = TE.patchComboSub(timeline, one.at, one.subIndex, { weight: 22.5 });
ok('correcting round 2 of Bench Press moves only that round',
   TE.listStationSets(patched, 'Bench Press').map(x => x.weight), [20, 22.5, 20]);
ok('...and leaves the station beside it alone',
   TE.listStationSets(patched, 'Dumbbell Fly').map(x => x.weight), [10, 10, 10]);
ok('...and the identically-named rounds of other combos alone',
   TE.listStationSets(patched, 'Lateral Raise').map(x => x.weight), [6, 6, 6]);
ok('the summary follows the last set, not the one edited',
   TE.summaryOf(TE.listStationSets(patched, 'Bench Press')), { sets_completed: 3, weight_kg: 20, reps: 10 });

// ── Renaming ──────────────────────────────────────────────────────────────
const renamed = TE.renameStation(timeline, 'Front Raise', 'Face Pull', 'Shoulders');
ok('renaming a station moves its sets with it',
   TE.listStationSets(renamed, 'Face Pull').map(x => x.weight), [6, 6, 6]);
ok('...and nothing answers to the old name',
   TE.listStationSets(renamed, 'Front Raise').length, 0);
ok('...and its partner station is untouched',
   TE.listStationSets(renamed, 'Lateral Raise').map(x => x.weight), [6, 6, 6]);

const r2 = TE.renameExercise(timeline, { exerciseName: 'Lat Pulldown' }, 'Pull-Ups', 'Back');
ok('renaming a regular exercise moves its sets',
   TE.listSets(r2, { exerciseName: 'Pull-Ups' }).map(x => x.weight), [50]);
ok('...and leaves the combos alone',
   TE.listStationSets(r2, 'Dumbbell Fly').length, 3);

// ── An ambiguous combo is refused, not guessed ────────────────────────────
const twice = [combo(1, [['Dumbbell Curl', 15], ['Dumbbell Curl', 12]])];
ok('a combo running one exercise twice is left to the steppers',
   TE.listStationSets(twice, 'Dumbbell Curl').length, 0);


// ── Removing a whole exercise, and a single station ───────────────────────
const noStation = TE.removeStation(timeline, 'Plank');
ok('removing a station leaves its combo running',
   TE.listStationSets(noStation, 'Romanian Deadlift').map(x => x.weight), [32, 32, 32]);
ok('...and nothing answers for the station', TE.listStationSets(noStation, 'Plank').length, 0);
ok('...and the other combos are untouched',
   TE.listStationSets(noStation, 'Tricep Pushdown').length, 3);

const lonely = [combo(1, [['Plank', 0]]), combo(2, [['Plank', 0]]),
                { action: 'set_done', exerciseName: 'Squat', setNumber: 1, weight: 40, reps: 5 }];
ok('a round left with no stations is dropped whole, not kept empty',
   TE.removeStation(lonely, 'Plank').length, 1);
ok('...and the exercise beside it survives',
   TE.listSets(TE.removeStation(lonely, 'Plank'), { exerciseName: 'Squat' }).length, 1);

const noSquat = TE.removeExercise(timeline, { exerciseName: 'Squat' });
ok('removing a regular exercise takes its events', 
   TE.listSets(noSquat, { exerciseName: 'Squat' }).length, 0);
ok('...and leaves every combo station intact',
   ['Romanian Deadlift','Bench Press','Front Raise','Dumbbell Curl']
     .map(n => TE.listStationSets(noSquat, n).length), [3, 3, 3, 3]);
ok('...and leaves the other plain exercise alone',
   TE.listSets(noSquat, { exerciseName: 'Lat Pulldown' }).map(x => x.weight), [50]);

writeFileSync(join(dir, 'done'), '');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
