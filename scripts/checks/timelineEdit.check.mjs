/**
 * Harness for src/utils/timelineEdit.js.
 *
 * Run: node scripts/checks/timelineEdit.check.mjs
 *
 * The point of the last block is the one that matters: an edit is only real if
 * `shapeSessions` then TRUSTS it. That is the bug this module exists to fix --
 * exercise-level editing changed the row and left the timeline, and analytics
 * prefers the timeline, so the correction evaporated.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { tmpdir } from 'os';
import path from 'path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Both modules under test are plain ESM with no React Native imports, so they
// need no transform -- only a .mjs extension, because the repo is not
// type:module. Copy, import, delete.
const TMP = mkdtempSync(path.join(tmpdir(), 'kinetic-check-'));
const load = async (rel) => {
  const dst = path.join(TMP, path.basename(rel, '.js') + '.mjs');
  writeFileSync(dst, readFileSync(path.join(ROOT, rel), 'utf8'));
  return import(pathToFileURL(dst).href);
};

const T = await load('src/utils/timelineEdit.js');
const A = await load('src/utils/analytics.js');
process.on('exit', () => { try { rmSync(TMP, { recursive: true, force: true }); } catch {} });

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + JSON.stringify(extra) : '')); }
};

// ── Fixture: a session with two exercises, one sharing a name with nothing ──
const tl = () => ([
  { t: 0,   action: 'session_start' },
  { t: 10,  action: 'set_start', exerciseId: 'a', exerciseName: 'Bench Press', setNumber: 1 },
  { t: 50,  action: 'set_done',  exerciseId: 'a', exerciseName: 'Bench Press', setNumber: 1, weight: 60, reps: 10, durationSecs: 40 },
  { t: 60,  action: 'rest_start', durationSecs: 60 },
  { t: 120, action: 'rest_end' },
  { t: 125, action: 'set_done',  exerciseId: 'a', exerciseName: 'Bench Press', setNumber: 2, weight: 60, reps: 9,  durationSecs: 38 },
  { t: 200, action: 'set_done',  exerciseId: 'a', exerciseName: 'Bench Press', setNumber: 3, weight: 70, reps: 6,  durationSecs: 42 },
  { t: 300, action: 'set_done',  exerciseId: 'b', exerciseName: 'Lateral Raise', setNumber: 1, weight: 10, reps: 15, durationSecs: 30 },
  { t: 400, action: 'session_end' },
]);
const BENCH = { exerciseId: 'a', exerciseName: 'Bench Press' };
const RAISE = { exerciseId: 'b', exerciseName: 'Lateral Raise' };

// ── listSets ────────────────────────────────────────────────────────────────
const sets = T.listSets(tl(), BENCH);
ok('listSets finds exactly the three bench sets', sets.length === 3, sets.length);
ok('listSets is in performed order', sets.map(s => s.reps).join() === '10,9,6');
ok('listSets numbers them 1..n', sets.map(s => s.n).join() === '1,2,3');
ok('listSets leaves the other exercise alone', T.listSets(tl(), RAISE).length === 1);
ok('listSets on an unknown exercise is empty', T.listSets(tl(), { exerciseName: 'Nope' }).length === 0);

// ── matching ────────────────────────────────────────────────────────────────
ok('hasIds true when every event carries one', T.hasIds(tl(), BENCH) === true);
const noIds = tl().map(e => { const { exerciseId, ...rest } = e; return rest; });
ok('hasIds false for a pre-id session', T.hasIds(noIds, { exerciseName: 'Bench Press' }) === false);
ok('name matching still finds the sets without ids',
   T.listSets(noIds, { exerciseName: 'Bench Press' }).length === 3);
// Two exercises sharing a name: the id must win.
const dup = tl().map(e => e.exerciseName === 'Lateral Raise' ? { ...e, exerciseName: 'Bench Press' } : e);
ok('a shared name does not pull in the other exercise when ids are present',
   T.listSets(dup, BENCH).length === 3, T.listSets(dup, BENCH).length);

// ── patchSet ────────────────────────────────────────────────────────────────
const orig = tl();
const p1 = T.patchSet(orig, sets[0].at, { weight: 65 });
ok('patchSet changes the named set', T.listSets(p1, BENCH)[0].weight === 65);
ok('patchSet leaves the others alone', T.listSets(p1, BENCH).map(s => s.weight).join() === '65,60,70');
ok('patchSet is pure', T.listSets(orig, BENCH)[0].weight === 60);
ok('patchSet can change reps alone',
   T.listSets(T.patchSet(orig, sets[1].at, { reps: 11 }), BENCH)[1].reps === 11);
ok('patchSet never touches a measured duration',
   T.listSets(T.patchSet(orig, sets[0].at, { weight: 1, durationSecs: 999 }), BENCH)[0].durationSecs === 40);
ok('patchSet on a non-set event is a no-op', T.patchSet(orig, 0, { weight: 5 }) === orig);

// ── removeSet ───────────────────────────────────────────────────────────────
const r1 = T.removeSet(orig, sets[1].at);
ok('removeSet drops exactly one set', T.listSets(r1, BENCH).length === 2);
ok('removeSet drops the right one', T.listSets(r1, BENCH).map(s => s.reps).join() === '10,6');
ok('removeSet renumbers what is left', T.listSets(r1, BENCH).map(s => s.setNumber).join() === '1,2');
ok('removeSet leaves the other exercise untouched', T.listSets(r1, RAISE).length === 1);
ok('removeSet keeps the rest periods', r1.filter(e => e.action === 'rest_start').length === 1);
ok('removeSet is pure', T.listSets(orig, BENCH).length === 3);

// ── removeExercise ──────────────────────────────────────────────────────────
const rx = T.removeExercise(orig, BENCH);
ok('removeExercise takes every set_done', T.listSets(rx, BENCH).length === 0);
ok('removeExercise takes the set_start too', rx.filter(e => e.action === 'set_start').length === 0);
ok('removeExercise spares the other exercise', T.listSets(rx, RAISE).length === 1);
ok('removeExercise keeps rest -- you did rest', rx.filter(e => e.action === 'rest_start').length === 1);
ok('removeExercise keeps session_start/end',
   rx.some(e => e.action === 'session_start') && rx.some(e => e.action === 'session_end'));
ok('time under load drops by exactly the removed work',
   A.deriveTimeline(orig, 400).workSecs - A.deriveTimeline(rx, 400).workSecs === 40 + 38 + 42,
   { before: A.deriveTimeline(orig, 400).workSecs, after: A.deriveTimeline(rx, 400).workSecs });

// ── summaryOf ───────────────────────────────────────────────────────────────
ok('summaryOf counts the sets', T.summaryOf(sets).sets_completed === 3);
ok('summaryOf reports where you ended up', T.summaryOf(sets).weight_kg === 70 && T.summaryOf(sets).reps === 6);
ok('summaryOf of nothing is zero sets', T.summaryOf([]).sets_completed === 0);

// ── combos ──────────────────────────────────────────────────────────────────
const comboTl = [
  { t: 0, action: 'session_start' },
  { t: 50, action: 'set_done', exerciseId: 'c', exerciseName: 'Combo', setNumber: 1,
    subExercises: [{ name: 'Push-Ups', weight: 0, reps: 20 }, { name: 'Row', weight: 40, reps: 10 }] },
  { t: 150, action: 'set_done', exerciseId: 'c', exerciseName: 'Combo', setNumber: 2,
    subExercises: [{ name: 'Push-Ups', weight: 0, reps: 18 }, { name: 'Row', weight: 40, reps: 10 }] },
];
const cSets = T.listSets(comboTl, { exerciseId: 'c', exerciseName: 'Combo' });
ok('listSets exposes the combo stations', cSets[0].subExercises.length === 2);
const cp = T.patchComboSub(comboTl, cSets[1].at, 1, { weight: 45 });
ok('patchComboSub changes one station of one round',
   cp[2].subExercises[1].weight === 45 && cp[2].subExercises[0].weight === 0);
ok('patchComboSub leaves the other round alone', cp[1].subExercises[1].weight === 40);
ok('patchComboSub is pure', comboTl[2].subExercises[1].weight === 40);

// ── THE POINT: analytics must actually believe the edit ─────────────────────
const sessionRow = (timeline, setsCompleted, weight) => ({
  id: 's1', name: 'Test', started_at: '2026-12-01T10:00:00Z', duration_secs: 400, timeline,
  workout_exercises: [{
    id: 'row-a', parent_id: null, exercise_type: 'regular', exercise_name: 'Bench Press',
    body_section: 'Chest', status: 'complete', weight_kg: weight, sets_planned: 3,
    sets_completed: setsCompleted, reps: 6, perf_order: 0, load_type: 'barbell', bar_kg: 20,
  }],
});
const volOf = (s) => A.deriveSession(A.shapeSessions([s])[0]).volumeKg;

const before = volOf(sessionRow(tl(), 3, 70));
// A barbell weight is entered PER SIDE: effectiveKg = w*2 + bar (analytics.js).
// (60*2+20)*10 + (60*2+20)*9 + (70*2+20)*6 = 1400 + 1260 + 960 = 3620
ok('baseline per-set volume is the sum of the three real sets', before === 3620, before);

// The old half-edit: correct the ROW only, leave the timeline.
const halfEdit = volOf(sessionRow(tl(), 3, 100));
ok('THE BUG: editing the row alone changes nothing, because the timeline wins',
   halfEdit === before, { halfEdit, before });

// The whole edit: rewrite the set, keep the summary in step.
const fixedTl = T.patchSet(tl(), sets[0].at, { weight: 100 });
const fixedSets = T.listSets(fixedTl, BENCH);
const sum = T.summaryOf(fixedSets);
const fixed = volOf(sessionRow(fixedTl, sum.sets_completed, sum.weight_kg));
// (100*2+20)*10 + 1260 + 960 = 2200 + 2220 = 4420
ok('THE FIX: rewriting the set moves the volume', fixed === 4420, fixed);

// Deleting a set must stay trusted, not fall back to the flat average.
const delTl = T.removeSet(tl(), sets[2].at);
const delSum = T.summaryOf(T.listSets(delTl, BENCH));
const afterDel = volOf(sessionRow(delTl, delSum.sets_completed, delSum.weight_kg));
// (60*2+20)*10 + (60*2+20)*9 = 1400 + 1260 = 2660
ok('deleting a set leaves the remaining two still counted per-set', afterDel === 2660, afterDel);

// And the guard that makes all of this necessary: a stale sets_completed.
const stale = volOf(sessionRow(delTl, 3, 60));   // timeline has 2, row claims 3
ok('a stale sets_completed makes analytics distrust the timeline (why summaryOf exists)',
   stale !== 2660, stale);

// ── The history path: a combo station corrected through its parent ─────────
// SessionDetailScreen edits a combo CHILD row by reaching into the parent
// event's station array. The child row must stay trusted afterwards, which
// means its sets_completed and the parent's must both still match.
const comboSession = (timeline, childSets, childWeight) => ({
  id: 's2', name: 'Combo day', started_at: '2026-12-02T10:00:00Z', duration_secs: 300, timeline,
  workout_exercises: [
    { id: 'p', parent_id: null, exercise_type: 'combo', exercise_name: 'Combo',
      sets_planned: 2, sets_completed: 2, perf_order: 0 },
    { id: 'c0', parent_id: 'p', exercise_type: 'regular', exercise_name: 'Push-Ups',
      weight_kg: 0, reps: 18, sets_planned: 2, sets_completed: 2, perf_order: 1, load_type: 'single' },
    { id: 'c1', parent_id: 'p', exercise_type: 'regular', exercise_name: 'Row',
      weight_kg: childWeight, reps: 10, sets_planned: 2, sets_completed: childSets, perf_order: 2, load_type: 'single' },
  ],
});
const rowOf = (s, id) => {
  const shaped = A.shapeSessions([s])[0];
  for (const e of shaped.exercises ?? []) {
    if (e.id === id) return e;
    for (const c of e.children ?? []) if (c.id === id) return c;
  }
  return null;
};

ok('a combo child is trusted per-set to begin with',
   rowOf(comboSession(comboTl, 2, 40), 'c1')?.sets?.length === 2);

const comboFixed = T.patchComboSub(comboTl, cSets[1].at, 1, { weight: 45 });
const childSets = T.listSets(comboFixed, { exerciseName: 'Combo' })
  .map(set => ({ weight: set.subExercises[1].weight, reps: set.subExercises[1].reps }));
const childSummary = T.summaryOf(childSets);
ok('summaryOf a combo station reports its own last round', childSummary.weight_kg === 45);
const fixedRow = rowOf(comboSession(comboFixed, childSummary.sets_completed, childSummary.weight_kg), 'c1');
ok('the corrected combo station stays trusted per-set', fixedRow?.sets?.length === 2);
ok('the correction actually reaches the station volume',
   A.rowVolume(fixedRow) === 40 * 10 + 45 * 10, A.rowVolume(fixedRow));
ok('the sibling station is untouched',
   A.rowVolume(rowOf(comboSession(comboFixed, 2, 40), 'c0')) === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
