/**
 * One logged session — and the first screen in the app that can change one.
 *
 * Until now a mis-logged weight was permanent. You could see 20 kg where you
 * had pressed 80, know it was wrong, and have no way to say so; the only fix
 * was SQL. Everything downstream — volume, density, records, the body split —
 * inherited that lie for ever, and the numbers the app exists to produce were
 * quietly worth less than they looked.
 *
 * What makes this cheaper than it sounds: **nothing stores a personal record.**
 * `computeRecords` walks the sessions in order and derives them at read time.
 * So correcting a weight silently recomputes every record, chart and total,
 * with no invalidation, no cache to sweep, and no stored PR that has to be
 * taken back. The edit IS the whole operation.
 *
 * Scope is deliberately narrow: the numbers you can mis-enter — weight, reps,
 * sets completed — plus deleting the session. Not the exercise list, because
 * adding an exercise you did not do is a different and more dangerous thing
 * than fixing one you did.
 *
 * ── Per-set editing, and the bug that made it necessary ────────────────────
 * This screen used to edit the SUMMARY row only, and said so: the timeline was
 * "measured rather than typed". Half of that is true — durations are measured
 * — but the weights and reps in it are exactly as typed as the ones here, and
 * `shapeSessions` prefers them wherever they account for the sets the row
 * claims. So correcting `weight_kg` on a row whose sets the timeline knows did
 * precisely nothing: the number on screen changed, every tonne and record
 * carried on being computed from the untouched per-set events.
 *
 * So a row whose sets the timeline knows is now edited set by set, and that is
 * the ONLY way it can be edited — the summary fields are written from the sets
 * (`summaryOf`), never beside them, because the moment the two disagree
 * analytics stops trusting the timeline and falls back to the flat average,
 * undoing every other correction made here. A row the timeline cannot account
 * for — anything logged before set events carried weights — keeps the old
 * whole-exercise steppers, which for that row are the honest control.
 */
import React, { useState, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import {
  Colors, Typography, Spacing, Radius, IconSize, Touch, Elevation, onAccent,
} from '../theme';
import { Icon } from '../components/Icon';
import { Stepper } from '../components/Stepper';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState, SkeletonList } from '../components/States';
import { supabase } from '../config/supabase';
import { lbLabel } from '../utils/units';
import { refreshExerciseHistory } from '../utils/exerciseHistory';
import { shapeSessions, deriveSession, dayLabel, fmtDur, fmtTonnes,
         loadLabel, LOAD_TYPES } from '../utils/analytics';
import { CompletedSets } from '../components/CompletedSets';
import { PickerModal } from '../components/PickerModal';
import { ExercisePickerModal } from '../components/ExercisePickerModal';
import { LoadTypeChoice } from '../components/LoadTypeChoice';
import { BODY_SECTIONS, EXERCISES_BY_SECTION, defaultLoadFor } from '../data/exercises';
import { listSets, listStationSets, patchSet, patchComboSub, removeSet, removeExercise,
         removeStation, renameExercise, renameStation, summaryOf } from '../utils/timelineEdit';

const SELECT = `
  id, name, started_at, duration_secs, timeline,
  workout_exercises (
    id, parent_id, exercise_type, exercise_name, body_section, status,
    weight_kg, sets_planned, sets_completed, reps, duration_secs,
    perf_order, cardio_type, speed_kmh, incline_pct, load_type, bar_kg
  )
`;

/** Only these columns are editable, and only on rows that carry real loads. */
const isEditable = (row) => row.exercise_type === 'regular';

/**
 * What removing this row actually costs, said plainly before it happens.
 *
 * The number of sets matters: "goes with its 3 sets" is a different decision
 * from "goes", and the row you are most likely to remove is the one whose sets
 * you have just deleted one by one.
 */
const dropMessage = (row, rows) => {
  if (!row) return '';
  if (row.exercise_type === 'combo') {
    const kids = (rows ?? []).filter(r => r.depth > 0 && r.parentId === row.id);
    return `The whole combo goes, and the ${kids.length} exercise${kids.length === 1 ? '' : 's'} inside it`
         + `${kids.length ? ` — ${kids.map(k => k.exercise_name).join(', ')}` : ''}.`;
  }
  const n = row.sets_completed ?? 0;
  const base = row.depth > 0
    ? 'This station comes out of every round of its combo'
    : 'This exercise comes out of the session';
  return n
    ? `${base}, along with ${n} logged set${n === 1 ? '' : 's'}. Your totals recompute without it.`
    : `${base}. Your totals recompute without it.`;
};

/** Marks a row that exists only on this screen until Save writes it. */
const NEW_PREFIX = 'new:';

/** Columns whose value is a word. The rest are coerced to numbers on save. */
const TEXT_COLS = new Set(['exercise_name', 'body_section', 'load_type']);
/** Columns where null is a real value — a cleared bar weight, not a no-op. */
const NULLABLE_NUM_COLS = new Set(['bar_kg']);

export default function SessionDetailScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { sessionId } = route.params ?? {};

  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits]     = useState({});   // rowId -> { weight_kg, reps, sets_completed }
  const [picking, setPicking] = useState(null);  // { rowId, kind: 'section'|'exercise' }
  const [removed, setRemoved] = useState(() => new Set());  // row ids to delete on save
  const [added, setAdded]     = useState([]);               // drafts, not yet in the DB
  const [dropping, setDrop]   = useState(null);             // row awaiting confirmation
  const [tl, setTl]           = useState(null); // the edited timeline, or null if untouched
  const [saving, setSaving]   = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('workout_sessions').select(SELECT).eq('id', sessionId).single();
      if (error) throw error;
      setSession(shapeSessions([data])[0]);
      setTl(null);
    } catch (e) {
      console.warn('[SessionDetail] load failed:', e?.message ?? e);
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useFocusEffect(useCallback(() => { setLoading(true); load(); }, [load]));

  /** The timeline as it stands, edits included. */
  const workingTl = tl ?? session?.timeline ?? null;

  /**
   * The session re-derived from the edits, and the single source for both the
   * rows below and the totals at the top.
   *
   * It has to go back through `shapeSessions` rather than being patched in
   * place, because that is the function that decides whether the timeline is
   * trusted for a given row. Running it on the edited copy is what makes the
   * preview honest: if a correction would break that trust, you see the
   * fallback number before you save it, not afterwards.
   */
  const shaped = useMemo(() => {
    if (!session) return null;
    return shapeSessions([{
      ...session,
      timeline: workingTl,
      // Removals and additions are folded in BEFORE shaping, so the tonnage at
      // the top is what the session will weigh once saved -- not what it
      // weighed before you took an exercise out of it.
      workout_exercises: [
        ...(session.workout_exercises ?? []).filter(e => !removed.has(e.id)),
        ...added,
      ].map(e => (edits[e.id] ? { ...e, ...edits[e.id] } : e)),
    }])[0];
  }, [session, edits, workingTl, removed, added]);

  /** Every lifting row, parents and combo children alike, in performed order. */
  // Added rows go after everything performed, in the order you add them.
  const nextPerfOrder = useMemo(
    () => 1 + Math.max(0, ...(session?.workout_exercises ?? []).map(e => e.perf_order ?? 0)),
    [session]);

  const rows = useMemo(() => {
    if (!shaped) return [];
    const out = [];
    for (const e of shaped.exercises ?? []) {
      out.push({ ...e, depth: 0 });
      for (const c of e.children ?? []) out.push({ ...c, depth: 1, parentName: e.exercise_name, parentId: e.id });
    }
    return out;
  }, [shaped]);

  const valueOf = (row, field) =>
    edits[row.id]?.[field] ?? (row[field] == null ? null : Number(row[field]));

  /** The same, for the fields that are words rather than numbers. */
  const textOf = (row, field) =>
    (row.id in edits && field in edits[row.id]) ? edits[row.id][field] : row[field];

  const setValue = (row, field, v) =>
    setEdits(prev => ({ ...prev, [row.id]: { ...prev[row.id], [field]: v } }));

  const dirty = Object.keys(edits).length > 0 || tl != null
    || removed.size > 0 || added.length > 0;

  // Derived live from the edited values, so the tonnage at the top moves as you
  // correct a weight — which is the confirmation that you fixed the right row.
  const preview = useMemo(() => shaped ? deriveSession(shaped) : null, [shaped]);

  // ─── Per-set correction ───────────────────────────────────────────────────

  /**
   * The sets this row can be edited through, or null to fall back to the
   * whole-exercise steppers.
   *
   * `row.sets` is attached by `shapeSessions` ONLY where the timeline accounts
   * for exactly the sets the row claims — which is the same condition under
   * which the volume maths reads it. So its presence is precisely the question
   * "is the timeline what counts for this row", and the answer decides which
   * editor is the honest one.
   */
  const setsFor = (row) => {
    if (!row.sets?.length || !workingTl) return null;
    // A station is found by its OWN name, not through its parent -- every
    // combo in the app is named "Combo", so the parent is not a handle that
    // distinguishes one superset from the next.
    const mine = row.depth > 0
      ? listStationSets(workingTl, row.exercise_name)
      : listSets(workingTl, { exerciseName: row.exercise_name });
    return mine.length ? mine : null;
  };

  // ─── Adding and removing whole exercises ─────────────────────────────────

  /**
   * Take an exercise out of the session entirely.
   *
   * Deleting its last set left a row claiming zero sets of something — which
   * still counts as an exercise you did, still shows in the split, and could
   * not be got rid of. So the row goes, and its events go with it: the time
   * under load is summed across every `set_done` in the session, and an
   * exercise removed because it never happened would otherwise go on
   * contributing minutes with no row left to explain them.
   *
   * A combo station takes only its own column out of each round — you did do
   * the rounds. The last station standing takes the empty combo with it.
   */
  const dropRow = (row) => {
    setDrop(null);
    const kids = row.exercise_type === 'combo'
      ? rows.filter(r => r.depth > 0 && r.parentId === row.id)
      : [];

    if (workingTl) {
      let next = workingTl;
      if (row.depth > 0)            next = removeStation(next, row.exercise_name);
      else if (kids.length)         for (const k of kids) next = removeStation(next, k.exercise_name);
      else                          next = removeExercise(next, { exerciseName: row.exercise_name });
      setTl(next);
    }

    setRemoved(prev => {
      const n = new Set(prev);
      n.add(row.id);
      // The database cascades parent to children, but the screen has to agree
      // with it or the preview would keep counting stations of a combo that
      // is on its way out.
      for (const k of kids) n.add(k.id);
      return n;
    });

    // A draft never reached the database; there is nothing to delete, only to
    // forget. Edits to a removed row would be an update to a deleted id.
    if (String(row.id).startsWith(NEW_PREFIX)) setAdded(prev => prev.filter(x => x.id !== row.id));
    setEdits(prev => {
      const n = { ...prev };
      delete n[row.id];
      for (const k of kids) delete n[k.id];
      return n;
    });
  };

  /**
   * A draft exercise, not yet in the database.
   *
   * It carries no timeline events, and that is correct rather than a gap: the
   * volume maths falls back to weight x sets x reps for any row the timeline
   * does not account for, which is exactly what a row added after the fact
   * honestly is. Inventing `set_done` events would be claiming a per-set
   * record of sets nobody logged.
   */
  const addDraft = (section) => {
    const id = `${NEW_PREFIX}${Date.now()}-${added.length}`;
    setAdded(prev => [...prev, {
      id,
      exercise_type: 'regular',
      exercise_name: '',
      body_section:  section ?? null,
      status:        'complete',
      perf_order:    nextPerfOrder + prev.length,
      weight_kg:     null,
      reps:          10,
      sets_planned:  3,
      sets_completed: 3,
      load_type:     null,
      bar_kg:        null,
    }]);
    setPicking({ rowId: id, kind: section ? 'exercise' : 'section' });
  };

  // ─── Changing WHICH exercise a row is ─────────────────────────────────────

  /**
   * Rename a logged row, and the events under it, in one move.
   *
   * The row and its sets are matched by name — by the station's name for a
   * combo, by the exercise's for anything else — and the volume maths reads
   * the events, not the row. So renaming the row alone would leave its sets
   * stranded under the old name: the totals would stop finding them and
   * quietly fall back to the flat average. Both or neither.
   */
  const changeExercise = (row, name) => {
    if (!name || name === row.exercise_name) return;
    const section = textOf(row, 'body_section') ?? row.body_section ?? null;
    const isDraft = String(row.id).startsWith(NEW_PREFIX);
    if (workingTl && !isDraft && row.exercise_name) {
      setTl(row.depth > 0
        ? renameStation(workingTl, row.exercise_name, name, section)
        : renameExercise(workingTl, { exerciseName: row.exercise_name }, name, section));
    }
    // What the weight MEANS usually changes with the exercise, and getting it
    // wrong is the one mistake that silently doubles or halves a session. A
    // suggestion only, and overridable right below — see LoadTypeChoice.
    const load = defaultLoadFor(name);
    setEdits(prev => ({
      ...prev,
      [row.id]: {
        ...prev[row.id],
        exercise_name: name,
        ...(load.loadType ? { load_type: load.loadType, bar_kg: load.barKg ?? null } : {}),
      },
    }));
  };

  const changeSection = (row, section) => {
    if (!section || section === (textOf(row, 'body_section') ?? row.body_section)) return;
    // The name no longer belongs to the section it is under, so it has to be
    // chosen again; the picker opens straight onto the new section's list.
    setEdits(prev => ({ ...prev, [row.id]: { ...prev[row.id], body_section: section } }));
    setPicking({ rowId: row.id, kind: 'exercise' });
  };

  /**
   * Apply a timeline change and bring the row's summary columns with it.
   *
   * Never one without the other: `sets_completed` disagreeing with the events
   * is exactly what makes `shapeSessions` stop believing them, so an edit that
   * forgot this would silently revert every per-set correction on the row.
   */
  const applyTl = (row, nextTl) => {
    setTl(nextTl);
    const summarySets = row.depth > 0
      ? listStationSets(nextTl, row.exercise_name)
      : listSets(nextTl, { exerciseName: row.exercise_name });
    setEdits(prev => ({ ...prev, [row.id]: { ...prev[row.id], ...summaryOf(summarySets) } }));
  };

  /**
   * Put everything back as it was found.
   *
   * Every piece of pending state, in one place, because this started life as
   * "clear the edits and the timeline" and silently stopped covering removals
   * and additions the moment those existed -- leaving Discard looking like it
   * had worked while an exercise was still queued for deletion, ready to be
   * written by the next Save.
   */
  const discard = () => {
    setEdits({});
    setTl(null);
    setRemoved(new Set());
    setAdded([]);
  };

  const save = async () => {
    setSaving(true);
    try {
      // The timeline first. If this fails, the summary rows are left alone and
      // the session stays internally consistent rather than half-corrected.
      if (tl) {
        const { error } = await supabase
          .from('workout_sessions').update({ timeline: tl }).eq('id', sessionId);
        if (error) throw error;
      }
      // Deletions before anything else: an update to a row that is on its way
      // out is work thrown away, and a combo parent takes its stations with it
      // through the cascade, so touching those afterwards would 404.
      const toDelete = [...removed].filter(id => !String(id).startsWith(NEW_PREFIX));
      if (toDelete.length) {
        const { error } = await supabase
          .from('workout_exercises').delete().in('id', toDelete);
        if (error) throw error;
      }

      if (added.length) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user?.id) throw new Error('Signed out — sign in again to save.');
        const rowsToInsert = added
          .map(d => ({ ...d, ...(edits[d.id] ?? {}) }))
          // A draft you opened and never named is not an exercise. Dropping it
          // silently beats refusing to save the corrections beside it.
          .filter(d => (d.exercise_name ?? '').trim())
          .map(({ id, ...d }) => ({
            ...d,
            exercise_name: String(d.exercise_name).trim(),
            session_id: sessionId,
            user_id: user.id,
          }));
        if (rowsToInsert.length) {
          const { error } = await supabase.from('workout_exercises').insert(rowsToInsert);
          if (error) throw error;
        }
      }

      for (const [rowId, patch] of Object.entries(edits)) {
        // Drafts were just inserted with their edits already folded in, and
        // removed rows no longer exist.
        if (String(rowId).startsWith(NEW_PREFIX) || removed.has(rowId)) continue;
        const clean = {};
        for (const [k, v] of Object.entries(patch)) {
          if (TEXT_COLS.has(k)) {
            // `load_type` and `bar_kg` are a pair: Single and Dumbbells clear
            // the bar, so null here is a value to write, not a field to skip.
            if (typeof v === 'string' && v.trim()) clean[k] = v.trim();
            continue;
          }
          if (NULLABLE_NUM_COLS.has(k) && v == null) { clean[k] = null; continue; }
          if (v != null && Number.isFinite(Number(v))) clean[k] = Number(v);
        }
        if (!Object.keys(clean).length) continue;
        const { error } = await supabase
          .from('workout_exercises').update(clean).eq('id', rowId);
        if (error) throw error;
      }
      discard();   // everything pending is now persisted; clear it all
      // The cached "last time" is now wrong for anything touched here.
      await refreshExerciseHistory();
      await load();
    } catch (e) {
      Alert.alert('Could not save', e?.message ?? String(e));
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    setConfirmDelete(false);
    setSaving(true);
    try {
      // The exercise rows and their combo children go with it: both foreign
      // keys are ON DELETE CASCADE, so this cannot leave orphans behind.
      const { error } = await supabase
        .from('workout_sessions').delete().eq('id', sessionId);
      if (error) throw error;
      await refreshExerciseHistory();
      navigation.goBack();
    } catch (e) {
      Alert.alert('Could not delete', e?.message ?? String(e));
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.base }}>
        <SkeletonList count={5} lines={2} />
      </View>
    );
  }

  if (!session) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.base, justifyContent: 'center' }}>
        <EmptyState
          icon="emptyHistory"
          title="Session not found"
          message="It may have been deleted on another device."
          actionLabel="Back"
          onAction={() => navigation.goBack()}
        />
      </View>
    );
  }

  const d = preview;

  return (
    <View style={{ flex: 1, backgroundColor: Colors.base }}>
      <View style={[s.header, { paddingTop: insets.top + Spacing.sm }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={s.back}
                          accessibilityRole="button" accessibilityLabel="Back">
          <Icon name="back" size={IconSize.row} color={Colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={1}>{session.name}</Text>
          <Text style={s.sub}>
            {dayLabel(d.dayKey)} · {fmtDur(d.durationSecs)}
            {d.volumeKg > 0 ? ` · ${fmtTonnes(d.volumeKg)}` : ''}
          </Text>
        </View>
        <TouchableOpacity onPress={() => setConfirmDelete(true)} style={s.trash}
                          accessibilityRole="button" accessibilityLabel="Delete session">
          <Icon name="trash" size={IconSize.row} color={Colors.danger} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 120 }]}
                  keyboardShouldPersistTaps="handled">
        <Text style={s.section}>Exercises</Text>

        {rows.map(row => {
          const editable = isEditable(row);
          const w = valueOf(row, 'weight_kg');
          const sets = editable ? setsFor(row) : null;
          const name     = textOf(row, 'exercise_name') ?? row.exercise_name;
          const section  = textOf(row, 'body_section');
          const loadType = textOf(row, 'load_type');
          return (
            <View key={row.id} style={[s.card, row.depth > 0 && s.childCard]}>
              <View style={s.cardHead}>
                <View style={s.headRow}>
                  <View style={s.headMain}>
                {editable ? (
                  <TouchableOpacity onPress={() => setPicking({ rowId: row.id, kind: 'exercise' })}
                    accessibilityRole="button"
                    accessibilityLabel={`Change exercise, currently ${name}`}>
                    <View style={s.nameRow}>
                      <Text style={[s.exName, !name && s.exNameEmpty]} numberOfLines={1}>
                        {name || 'choose an exercise'}
                      </Text>
                      <Icon name="chevronDown" size={IconSize.meta} color={Colors.textMuted} />
                    </View>
                  </TouchableOpacity>
                ) : (
                  <Text style={s.exName} numberOfLines={1}>{name}</Text>
                )}
                <View style={s.exSubRow}>
                  {editable ? (
                    <TouchableOpacity onPress={() => setPicking({ rowId: row.id, kind: 'section' })}
                      hitSlop={8} accessibilityRole="button"
                      accessibilityLabel={`Change body section, currently ${section ?? 'none'}`}>
                      <Text style={[s.exSub, s.exSubBtn]}>{section ?? 'set a section'}</Text>
                    </TouchableOpacity>
                  ) : section ? <Text style={s.exSub}>{section}</Text> : null}
                  {/* Without this the weights below are a trap: 25 on a
                      dumbbell row means 25 per hand, and correcting it to
                      "what I actually lifted" would double the real load. */}
                  {loadLabel(loadType)
                    ? <Text style={s.exLoad}>
                        {loadType === LOAD_TYPES.DUMBBELL_PAIR
                          ? 'per hand · ×2'
                          : `per side · +${valueOf(row, 'bar_kg') ?? 20} kg bar`}
                      </Text>
                    : null}
                </View>
                  </View>
                  <TouchableOpacity onPress={() => setDrop(row)} hitSlop={10} style={s.drop}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${name || 'this exercise'} from this session`}>
                    <Icon name="trash" size={IconSize.meta} color={Colors.danger} />
                  </TouchableOpacity>
                </View>
              </View>

              {editable && sets ? (
                /* The timeline is what counts for this row, so the sets ARE
                   the row. Weight and reps are written from them on save
                   (`summaryOf`) rather than offered as separate controls that
                   could disagree with what is shown here. */
                <CompletedSets
                  sets={sets}
                  onPatch={(at, patch) => {
                    // Each round carries its own station index: where an
                    // exercise sits in a combo is a fact about that round.
                    const hit = sets.find(x => x.at === at);
                    applyTl(row, hit?.subIndex != null
                      ? patchComboSub(workingTl, at, hit.subIndex, patch)
                      : patchSet(workingTl, at, patch));
                  }}
                  onRemove={(at) => applyTl(row, removeSet(workingTl, at))}
                  allowRemove={row.depth === 0}
                  tone={row.depth > 0 ? Colors.ice : Colors.gold}
                />
              ) : editable ? (
                <>
                  <View style={s.fieldRow}>
                    <View style={s.field}>
                      <Stepper size="large" label="WEIGHT (KG)" step={2.5}
                               value={w ?? 0} min={0} max={500}
                               onChange={v => setValue(row, 'weight_kg', v)} />
                      <Text style={s.shadow}>{w > 0 ? lbLabel(w) : ' '}</Text>
                    </View>
                    <View style={s.field}>
                      <Stepper size="large" label="REPS"
                               value={valueOf(row, 'reps') ?? 0} min={0} max={999}
                               onChange={v => setValue(row, 'reps', v)} />
                    </View>
                  </View>

                  <View style={s.setsRow}>
                    <Text style={s.setsLabel}>
                      SETS DONE{row.sets_planned ? ` · ${row.sets_planned} planned` : ''}
                    </Text>
                    <Stepper value={valueOf(row, 'sets_completed') ?? 0}
                             min={0} max={99} fillRow={false}
                             onChange={v => setValue(row, 'sets_completed', v)} />
                  </View>
                </>
              ) : (
                // Warmups, cardio and combo parents carry no load of their own.
                // Showing a disabled control would imply they could be fixed here.
                <Text style={s.readonly}>
                  {row.exercise_type === 'combo'
                    ? `${row.sets_completed ?? 0} of ${row.sets_planned ?? 0} rounds · edit the stations below`
                    : 'nothing to correct here'}
                </Text>
              )}

              {/* Last, because it reinterprets every number above it rather
                  than being one of them: the same 20 is 20, 40, or 60 with a
                  bar, and this is the control that says which. */}
              {editable ? (
                <LoadTypeChoice
                  value={loadType}
                  barKg={valueOf(row, 'bar_kg')}
                  onChange={(lt, bar) => setEdits(prev => ({
                    ...prev,
                    [row.id]: { ...prev[row.id], load_type: lt, bar_kg: bar },
                  }))}
                />
              ) : null}
            </View>
          );
        })}

        <TouchableOpacity style={s.addBtn} onPress={() => addDraft(null)} activeOpacity={0.8}
          accessibilityRole="button" accessibilityLabel="Add an exercise to this session">
          <Icon name="add" size={IconSize.row} color={Colors.ember} />
          <Text style={s.addTxt}>ADD AN EXERCISE</Text>
        </TouchableOpacity>

        <ConfirmDialog
          visible={!!dropping}
          onDismiss={() => setDrop(null)}
          icon="trash"
          iconColor={Colors.danger}
          title={`Remove ${dropping?.exercise_name || 'this exercise'}?`}
          message={dropMessage(dropping, rows)}
          dismissLabel="Keep it"
          actions={[{ label: 'Remove', tone: 'danger', onPress: () => dropRow(dropping) }]}
        />

        {/* One picker for the whole screen rather than two per row: eighty-odd
            exercises mounted once each under every row of a long session is a
            lot of list to carry for a sheet that is open one at a time. */}
        {(() => {
          const row = picking ? rows.find(r => r.id === picking.rowId) : null;
          if (!row) return null;
          const sec = textOf(row, 'body_section') ?? row.body_section;
          return (
            <>
              <PickerModal
                visible={picking.kind === 'section'}
                title="Body section"
                options={BODY_SECTIONS}
                selected={sec}
                onSelect={v => changeSection(row, v)}
                onClose={() => setPicking(null)}
              />
              <ExercisePickerModal
                visible={picking.kind === 'exercise'}
                title={sec ? `${sec} exercises` : 'Exercise'}
                options={(EXERCISES_BY_SECTION[sec] ?? []).filter(n => n !== 'Other')}
                selected={textOf(row, 'exercise_name') ?? row.exercise_name}
                onSelect={v => changeExercise(row, v)}
                onClose={() => setPicking(null)}
              />
            </>
          );
        })()}

        <Text style={s.note}>
          Correcting a weight recomputes every total and record that used it —
          there is no separate copy to fix. Where the sets are listed, each one
          is corrected on its own: a session of 60, 60, 70 stays three different
          sets rather than becoming three of whatever you last typed.
        </Text>
      </ScrollView>

      {dirty ? (
        <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
          <TouchableOpacity style={s.discard} onPress={discard}
                            activeOpacity={0.8} accessibilityRole="button">
            <Text style={s.discardTxt}>Discard</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.save} onPress={save} disabled={saving}
                            activeOpacity={0.85} accessibilityRole="button">
            {saving ? <ActivityIndicator color={onAccent} />
                    : <Text style={s.saveTxt}>Save changes</Text>}
          </TouchableOpacity>
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmDelete}
        onDismiss={() => setConfirmDelete(false)}
        icon="trash"
        iconColor={Colors.danger}
        title="Delete this session?"
        message={`${session.name} on ${dayLabel(d.dayKey)} goes for good, along with every set in it. Your totals and records will recompute without it.`}
        dismissLabel="Keep it"
        actions={[{ label: 'Delete', tone: 'danger', onPress: doDelete }]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.line,
  },
  back:  { paddingRight: Spacing.xs },
  trash: { paddingLeft: Spacing.sm, minWidth: Touch.min, alignItems: 'flex-end' },
  title: { ...Typography.h1, color: Colors.text },
  sub:   { ...Typography.bodySmall, color: Colors.textMuted },

  content: { padding: Spacing.md, gap: Spacing.sm },
  section: { ...Typography.label, color: Colors.textFaint, marginTop: Spacing.sm },
  note:    { ...Typography.caption, color: Colors.textFaint, marginTop: Spacing.md,
             textAlign: 'center' },

  card: {
    backgroundColor: Colors.surface, borderRadius: Radius.lg,
    borderWidth: 1, borderColor: Colors.line,
    padding: Spacing.md, gap: Spacing.md,
  },
  childCard: { marginInlineStart: Spacing.lg, backgroundColor: Colors.base },
  cardHead:  { gap: 2 },
  exName:    { ...Typography.h3, color: Colors.text },
  nameRow:   { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
               minHeight: Touch.min },
  // Underlined rather than tinted: the section is a control, but it must not
  // compete with the ember of the save bar or the gold of a set you are fixing.
  exSubBtn:  { textDecorationLine: 'underline', color: Colors.text },
  exNameEmpty: { color: Colors.textMuted, fontStyle: 'italic' },
  headRow:   { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  headMain:  { flex: 1, minWidth: 0, gap: 2 },
  drop:      { padding: Spacing.sm, marginTop: -Spacing.xs },
  addBtn:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
               gap: Spacing.sm, minHeight: Touch.min, borderRadius: Radius.md,
               borderWidth: 1, borderColor: Colors.ember + '66', borderStyle: 'dashed',
               marginTop: Spacing.md },
  addTxt:    { ...Typography.label, color: Colors.ember, letterSpacing: 1 },
  exSubRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  exLoad: { ...Typography.caption, color: Colors.ice },
  exSub:     { ...Typography.bodySmall, color: Colors.textMuted },

  fieldRow: { flexDirection: 'row', gap: Spacing.sm },
  field:    { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  shadow:   { ...Typography.caption, color: Colors.textFaint, textAlign: 'center', marginTop: 2 },

  setsRow:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
               borderTopWidth: 1, borderTopColor: Colors.line, paddingTop: Spacing.md },
  setsLabel: { ...Typography.label, color: Colors.textFaint, flex: 1 },

  readonly: { ...Typography.bodySmall, color: Colors.textFaint },

  footer: {
    flexDirection: 'row', gap: Spacing.sm,
    borderTopWidth: 1, borderTopColor: Colors.line, backgroundColor: Colors.base,
    padding: Spacing.md,
  },
  discard: {
    flexGrow: 1, flexShrink: 1, flexBasis: 0, height: Touch.gym,
    borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.line,
    alignItems: 'center', justifyContent: 'center',
  },
  discardTxt: { ...Typography.h3, color: Colors.text },
  save: {
    flexGrow: 2, flexShrink: 1, flexBasis: 0, height: Touch.gym,
    borderRadius: Radius.md, backgroundColor: Colors.ember,
    alignItems: 'center', justifyContent: 'center',
  },
  saveTxt: { ...Typography.h3, color: onAccent },
});
