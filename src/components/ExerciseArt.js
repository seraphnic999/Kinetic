/**
 * ExerciseArt — the two-panel anatomy render for one exercise.
 *
 * Start pose on the left, end pose on the right, prime mover in strong red and
 * at most two assisting muscles in a paler pink. It answers "which lift is this
 * actually" without leaving the screen you are on.
 *
 * ── Why the background colour is not negotiable ────────────────────────────
 * The renders come back as transparent WebP at ~490 KB each: 40 MB across the
 * catalogue, against a 90 MB APK. They ship instead as JPEG flattened onto
 * `Colors.surface` — 3.5 MB for all 85, a 12x saving — which means the alpha is
 * gone and each one is correct ONLY on #17171A. So this component paints that
 * colour itself rather than trusting whatever it is dropped into; a card one
 * shade lighter would draw a visible box around every figure.
 *
 * `contain` is deliberate and free here: letterboxing is invisible when the
 * bars are the same colour as the baked-in background, so a row can choose any
 * height it likes without cropping the figure or distorting it.
 */
import React, { useState } from 'react';
import { View, Image, Modal, Pressable, StyleSheet } from 'react-native';
import { Colors, Radius } from '../theme';
import { artFor, ART_BG } from '../data/exerciseArt';

// The renders are 1344x752.
const ART_RATIO = 1344 / 752;

export function ExerciseArt({ name, height = 132, style, expandable = true }) {
  const [open, setOpen] = useState(false);
  const src = artFor(name);
  if (!src) return null;   // custom "Other" exercises simply have no picture

  const art = (
    <Image
      source={src}
      style={{ width: '100%', height: '100%' }}
      resizeMode="contain"
      accessible
      accessibilityLabel={`${name} illustration: start position left, end position right`}
    />
  );

  return (
    <>
      <Pressable
        onPress={expandable ? () => setOpen(true) : undefined}
        style={[s.frame, { height }, style]}
        accessibilityRole={expandable ? 'button' : 'image'}
      >
        {art}
      </Pressable>

      {expandable && (
        <Modal visible={open} transparent animationType="fade"
               onRequestClose={() => setOpen(false)}>
          {/* Tap anywhere to dismiss — there is nothing to do here but look. */}
          <Pressable style={s.overlay} onPress={() => setOpen(false)}>
            <View style={[s.frame, s.big, { aspectRatio: ART_RATIO }]}>{art}</View>
          </Pressable>
        </Modal>
      )}
    </>
  );
}

const s = StyleSheet.create({
  frame: {
    width: '100%',
    backgroundColor: ART_BG,     // === Colors.surface; see the header comment
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  overlay: {
    flex: 1, backgroundColor: Colors.void + 'EE',
    alignItems: 'center', justifyContent: 'center', padding: 12,
  },
  big: { height: undefined },
});
