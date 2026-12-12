/**
 * Pick an exercise, but look at it first.
 *
 * The plain PickerModal commits on the tap that selects — fine for a body
 * section, wrong for eighty-six exercise names that are easy to confuse by
 * name alone. Incline Dumbbell Press and Incline Dumbbell Fly are one word
 * apart and are not the same lift; a Pendlay Row and a Bent-Over Row read
 * almost identically in a list. So a tap here opens the illustration, and a
 * second, deliberate press is what sets it.
 *
 * That second press is also the undo for a mis-tap in a long scrolling list:
 * BACK returns to exactly where you were, having changed nothing.
 */
import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, FlatList } from 'react-native';
import { Colors, Typography, Spacing, Radius, IconSize, Touch, onAccent } from '../theme';
import { Icon } from './Icon';
import { ExerciseArt } from './ExerciseArt';
import { artFor } from '../data/exerciseArt';

export function ExercisePickerModal({
  visible, title = 'Exercise', options = [], selected, onSelect, onClose,
}) {
  const [preview, setPreview] = useState(null);

  // A sheet that reopens on the last exercise you looked at, rather than the
  // list, would hide the other eighty-five behind a screen you did not ask for.
  useEffect(() => { if (visible) setPreview(null); }, [visible]);

  const commit = () => {
    if (preview) onSelect(preview);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={s.sheet}>
          <View style={s.header}>
            {preview ? (
              <TouchableOpacity onPress={() => setPreview(null)} hitSlop={10}
                style={s.headBtn} accessibilityRole="button" accessibilityLabel="Back to the list">
                <Icon name="back" size={IconSize.row} color={Colors.textMuted} />
                <Text style={s.headBtnTxt}>BACK</Text>
              </TouchableOpacity>
            ) : <View style={s.headBtn} />}
            <Text style={s.title} numberOfLines={1}>{preview ?? title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10}
              accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="close" size={IconSize.row} color={Colors.textMuted} />
            </TouchableOpacity>
          </View>

          {preview ? (
            <View style={s.previewWrap}>
              {artFor(preview)
                ? <ExerciseArt name={preview} height={190} expandable={false} />
                /* "Other" and anything typed by hand has no picture. Saying so
                   beats a gap where one is plainly meant to be. */
                : <Text style={s.noArt}>No illustration for this one.</Text>}
              <TouchableOpacity style={s.save} onPress={commit} activeOpacity={0.85}
                accessibilityRole="button" accessibilityLabel={`Use ${preview}`}>
                <Text style={s.saveTxt}>USE THIS EXERCISE</Text>
              </TouchableOpacity>
              {preview === selected ? (
                <Text style={s.already}>already the one selected</Text>
              ) : null}
            </View>
          ) : (
            <FlatList
              data={options}
              keyExtractor={item => String(item)}
              renderItem={({ item }) => {
                const on = item === selected;
                return (
                  <TouchableOpacity style={s.option} activeOpacity={0.7}
                    onPress={() => setPreview(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`${item}, see the illustration`}>
                    <Text style={[s.optionTxt, on && s.optionOn]} numberOfLines={1}>{item}</Text>
                    {on ? <Icon name="check" size={IconSize.meta} color={Colors.ember} /> : null}
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#000000AA', justifyContent: 'flex-end' },
  sheet: { backgroundColor: Colors.surface, borderTopLeftRadius: Radius.xl,
           borderTopRightRadius: Radius.xl, maxHeight: '80%', paddingBottom: Spacing.xl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.lg,
            borderBottomWidth: 1, borderBottomColor: Colors.line },
  headBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 64 },
  headBtnTxt: { ...Typography.label, color: Colors.textMuted },
  title: { ...Typography.h3, color: Colors.text, flex: 1, textAlign: 'center' },

  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            gap: Spacing.md, paddingHorizontal: Spacing.lg, minHeight: Touch.min,
            paddingVertical: Spacing.md, borderBottomWidth: 1, borderBottomColor: Colors.line },
  optionTxt: { ...Typography.body, color: Colors.text, flex: 1 },
  optionOn: { color: Colors.ember },

  previewWrap: { padding: Spacing.lg, gap: Spacing.lg },
  save: { backgroundColor: Colors.ember, borderRadius: Radius.full, minHeight: Touch.min,
          alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing.md },
  saveTxt: { ...Typography.label, color: onAccent(Colors.ember), letterSpacing: 1 },
  already: { ...Typography.bodySmall, color: Colors.textMuted, textAlign: 'center' },
  noArt:   { ...Typography.body, color: Colors.textMuted, textAlign: 'center',
             paddingVertical: Spacing.xl },
});
