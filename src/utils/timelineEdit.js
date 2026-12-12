/**
 * Editing what a session recorded, one set at a time.
 *
 * ── Why this has to exist ──────────────────────────────────────────────────
 * A session is stored twice over. `workout_exercises` holds one SUMMARY row
 * per exercise — a weight, a rep count, sets completed — and the session's
 * `timeline` holds the real thing: a `set_done` event per set, each with the
 * weight and reps as they stood at that moment.
 *
 * Those two are not equals. `shapeSessions` prefers the timeline wherever it
 * accounts for exactly the sets the row claims (see analytics.js), because the
 * summary row flattens 60/60/70 into "three sets of 70". So the per-set record
 * is what the volume maths actually reads.
 *
 * Which means the exercise-level editing in SessionDetailScreen was only ever
 * half an edit: correcting `weight_kg` on the row changed the number on screen
 * and left every tonne, record and chart computed from the untouched timeline.
 * Fixing a weight appeared to work and changed nothing. Correcting a set has
 * to rewrite the per-set events, and that is what this module is for.
 *
 * ── Matching ───────────────────────────────────────────────────────────────
 * Timeline events have always carried `exerciseName`, and two exercises in one
 * session may share a name — analytics already refuses to split per-set records
 * when that happens. Events written from now on also carry `exerciseId`, which
 * is exact. So: match on the id when BOTH sides have one, and fall back to the
 * name for everything logged before that. `hasIds` tells a caller which case it
 * is in, so a UI can decline to edit an ambiguous old session rather than
 * silently rewriting the wrong exercise's sets.
 *
 * Every function here is pure: timeline in, new timeline out, original
 * untouched. That is what makes the preview in SessionDetailScreen honest —
 * it derives the whole session from the edited copy before anything is saved.
 */

const isSetDone = (e) => e?.action === 'set_done';

/** Does this event belong to the exercise we mean? Id when we can, name otherwise. */
const matches = (e, { exerciseId, exerciseName }) => {
  if (!e) return false;
  if (exerciseId && e.exerciseId) return e.exerciseId === exerciseId;
  if (!exerciseName) return false;
  return e.exerciseName === exerciseName;
};

/** True when every set_done for this exercise carries an id — so matching is exact. */
export function hasIds(timeline, match) {
  const mine = (timeline ?? []).filter(e => isSetDone(e) && matches(e, match));
  return mine.length > 0 && mine.every(e => !!e.exerciseId);
}

/**
 * The completed sets of one exercise, oldest first.
 *
 * `at` is the event's position in the timeline array — the stable handle for
 * every other function here. `setNumber` is what the event claims, which after
 * an older delete may not equal its position; `n` is its true 1-based order,
 * and that is what a UI should show.
 */
export function listSets(timeline, match) {
  const out = [];
  (timeline ?? []).forEach((e, at) => {
    if (!isSetDone(e) || !matches(e, match)) return;
    out.push({
      at,
      n: out.length + 1,
      setNumber: e.setNumber ?? out.length + 1,
      weight: e.weight,
      reps: e.reps,
      durationSecs: e.durationSecs,
      subExercises: Array.isArray(e.subExercises) ? e.subExercises : null,
    });
  });
  return out;
}

/**
 * Correct one set's weight and/or reps. `at` comes from `listSets`.
 *
 * Only the two fields anyone mis-enters. Not `durationSecs` — it was measured,
 * not typed, and there is no honest value to replace it with.
 */
export function patchSet(timeline, at, patch) {
  const t = timeline ?? [];
  const e = t[at];
  if (!isSetDone(e)) return t;
  const next = { ...e };
  if (patch.weight != null) next.weight = patch.weight;
  if (patch.reps   != null) next.reps   = patch.reps;
  const copy = t.slice();
  copy[at] = next;
  return copy;
}

/** Correct one station of one round of a combo. `subIndex` is its position. */
export function patchComboSub(timeline, at, subIndex, patch) {
  const t = timeline ?? [];
  const e = t[at];
  if (!isSetDone(e) || !Array.isArray(e.subExercises)) return t;
  const subs = e.subExercises.map((s, i) => {
    if (i !== subIndex) return s;
    const n = { ...s };
    if (patch.weight != null) n.weight = patch.weight;
    if (patch.reps   != null) n.reps   = patch.reps;
    return n;
  });
  const copy = t.slice();
  copy[at] = { ...e, subExercises: subs };
  return copy;
}

/**
 * Remove one logged set entirely — the set you marked done by a stray thumb.
 *
 * The remaining sets of that exercise are renumbered, because `setNumber` is
 * displayed and a session that reads 1, 2, 4 invites the question of what
 * happened to 3. Other exercises are left exactly as they were.
 *
 * `setsLeft` on the surviving events is NOT rewritten. It was true when it was
 * written, nothing reads it, and inventing a new value would be a second,
 * quieter lie than the one being corrected.
 */
export function removeSet(timeline, at) {
  const t = timeline ?? [];
  const e = t[at];
  if (!isSetDone(e)) return t;
  const match = { exerciseId: e.exerciseId, exerciseName: e.exerciseName };
  let n = 0;
  return t.reduce((acc, ev, i) => {
    if (i === at) return acc;
    if (isSetDone(ev) && matches(ev, match)) {
      n += 1;
      acc.push({ ...ev, setNumber: n });
    } else {
      acc.push(ev);
    }
    return acc;
  }, []);
}

/**
 * Strip every event belonging to one exercise — for an exercise removed from a
 * running session.
 *
 * Dropping the exercise from the list alone would leave its events behind, and
 * `deriveTimeline` sums `durationSecs` across ALL `set_done` events for the
 * session's time-under-load. An exercise you removed because you never did it
 * would go on contributing work time for ever, with no row on the session to
 * explain where it came from.
 *
 * `set_start` goes too: it carries the same name and nothing else reads it.
 * Rest periods are deliberately kept — you did rest, and the clock ran.
 */
export function removeExercise(timeline, match) {
  const kill = new Set(['set_done', 'set_start', 'warmup_start', 'warmup_end',
                        'cardio_length_start', 'cardio_length_end']);
  return (timeline ?? []).filter(e => !(kill.has(e?.action) && matches(e, match)));
}

/**
 * The summary fields a `workout_exercises` row should carry for these sets.
 *
 * The row and the timeline have to agree or `shapeSessions` stops trusting the
 * per-set records and silently falls back to the flat average — so a correction
 * that fixed the timeline but left `sets_completed` stale would undo itself.
 * The weight and reps shown are the LAST set's, which is what the row always
 * meant: where you ended up.
 */
export function summaryOf(sets) {
  if (!sets?.length) return { sets_completed: 0 };
  const last = sets[sets.length - 1];
  const out = { sets_completed: sets.length };
  if (last.weight != null) out.weight_kg = Number(last.weight);
  if (last.reps   != null) out.reps      = Number(last.reps);
  return out;
}
