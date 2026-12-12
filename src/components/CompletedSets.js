/**
 * The sets you have already done, and the way to fix one.
 *
 * Until now a set was final the instant you pressed SET DONE. Press it on the
 * wrong exercise, leave the weight at the template's 60 when you actually
 * loaded 80, fat-finger 15 reps instead of 5 — and that was the record, for
 * ever, in every tonnage and record the Stats tab computes from it.
 *
 * Correcting a set is not the same as changing the exercise's weight. The
 * weight field is "what I am lifting NOW, for the next set"; this is "what I
 * actually lifted on set two". Conflating them is exactly the bug that made a
 * session of 60/60/70 record as three sets of 70 — see utils/timelineEdit.js,
 * which does the rewriting this component drives.
 *
 * Closed, it is a list you can read at a glance between sets. One row opens at
 * a time, because the point is a correction, not data entry.
 */
import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors, Typography, Spacing, Radius, IconSize, Touch } from '../theme';
import { Icon } from './Icon';
import { Stepper } from './Stepper';
import { peekPrefs } from '../utils/prefs';
import { lbLabel } from '../utils/units';

/** 80, not 80.0 — but 82.5 stays 82.5. */
const fmt = (n) => {
  const r = Math.round((Number(n) || 0) * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

export function CompletedSets({ sets, onPatch, onRemove, tone = Colors.gold, allowRemove = true }) {
  const [open, setOpen] = useState(null);     // `at` of the row being corrected
  if (!sets?.length) return null;

  const step = peekPrefs().weightStepKg ?? 1;

  return (
    <View style={s.wrap}>
      <Text style={s.head}>SETS DONE · TAP TO FIX</Text>

      {sets.map(set => {
        const isOpen = open === set.at;
        const combo  = Array.isArray(set.subExercises);
        return (
          <View key={set.at} style={[s.card, isOpen && s.cardOpen]}>
            <TouchableOpacity
              style={s.row}
              onPress={() => setOpen(isOpen ? null : set.at)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Set ${set.n}, ${combo ? 'combo round' : `${fmt(set.weight)} kilos for ${set.reps} reps`}. Tap to correct.`}
            >
              <Text style={[s.n, { color: tone }]}>{set.n}</Text>
              {combo ? (
                <Text style={s.val} numberOfLines={1}>
                  {set.subExercises.map(x => `${fmt(x.weight)}×${x.reps}`).join('  ·  ')}
                </Text>
              ) : (
                <>
                  <Text style={s.val}>{fmt(set.weight)} kg</Text>
                  <Text style={s.mul}>×</Text>
                  <Text style={s.val}>{set.reps}</Text>
                  <Text style={s.shadow}>{lbLabel(set.weight)}</Text>
                </>
              )}
              <Icon name={isOpen ? 'chevronUp' : 'edit'} size={IconSize.meta}
                    color={Colors.textFaint} />
            </TouchableOpacity>

            {isOpen && (
              <View style={s.editor}>
                {combo ? (
                  // A combo round is several stations; each gets its own pair.
                  set.subExercises.map((sub, i) => (
                    <View key={i} style={s.subBlock}>
                      <Text style={s.subName} numberOfLines={1}>{sub.name}</Text>
                      <View style={s.stepperRow}>
                        <Stepper label="Weight" value={Number(sub.weight) || 0} step={step}
                                 min={0} max={500}
                                 onChange={v => onPatch(set.at, { weight: v }, i)} />
                        <Stepper label="Reps" value={Number(sub.reps) || 0}
                                 min={0} max={999}
                                 onChange={v => onPatch(set.at, { reps: v }, i)} />
                      </View>
                    </View>
                  ))
                ) : (
                  <View style={s.stepperRow}>
                    <Stepper label="Weight" value={Number(set.weight) || 0} step={step}
                             min={0} max={500}
                             onChange={v => onPatch(set.at, { weight: v })} />
                    <Stepper label="Reps" value={Number(set.reps) || 0}
                             min={0} max={999}
                             onChange={v => onPatch(set.at, { reps: v })} />
                  </View>
                )}

                {/* The set you logged by a stray thumb. Separated from the
                    numbers above by its own row, because it is the one action
                    here that cannot be walked back by nudging a stepper.
                    Withheld for a combo station, where a set is a ROUND: you
                    cannot have done three stations of a four-station round,
                    and deleting one would leave its siblings claiming a set
                    the timeline no longer holds. */}
                {allowRemove && (
                <TouchableOpacity style={s.remove} activeOpacity={0.8}
                  onPress={() => { setOpen(null); onRemove(set.at); }}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete set ${set.n}`}>
                  <Icon name="trash" size={IconSize.meta} color={Colors.danger} />
                  <Text style={s.removeTxt}>This set never happened</Text>
                </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  head: { ...Typography.label, color: Colors.textFaint },

  card:     { backgroundColor: Colors.raised, borderRadius: Radius.md,
              borderWidth: 1, borderColor: 'transparent' },
  cardOpen: { borderColor: Colors.line },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    paddingHorizontal: Spacing.md, minHeight: Touch.min,
  },
  n:      { ...Typography.label, width: 18, fontVariant: ['tabular-nums'] },
  val:    { ...Typography.bodyMedium, color: Colors.text, fontVariant: ['tabular-nums'] },
  mul:    { ...Typography.bodySmall, color: Colors.textFaint },
  shadow: { ...Typography.caption, color: Colors.textFaint, flex: 1 },

  editor:     { padding: Spacing.md, paddingTop: 0, gap: Spacing.sm },
  stepperRow: { flexDirection: 'row', gap: Spacing.sm },
  subBlock:   { gap: Spacing.xs },
  subName:    { ...Typography.caption, color: Colors.textMuted },

  remove: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: Spacing.xs, height: Touch.min, borderRadius: Radius.md,
    borderWidth: 1, borderColor: Colors.danger + '55',
  },
  removeTxt: { ...Typography.bodySmall, color: Colors.danger },
});
