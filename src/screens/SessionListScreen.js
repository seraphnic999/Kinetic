/**
 * Train — the tab you land on, and the one that should cost one tap.
 *
 * §7.1. The old list was cards with three buttons each (edit, delete, start),
 * so the action you take 95% of the time was one third of a row, the same size
 * as the one that deletes your template. And nothing on the row said anything
 * about the session except its name and an exercise count — despite the app
 * holding every kilo you have ever lifted under that name.
 *
 * So: a hero card for what you are most likely to train next, rows for the
 * rest with their body glyphs and their last run on them, and the destructive
 * actions moved behind a swipe where they cannot be hit by accident.
 */
import React, { useState, useCallback, useRef, useMemo } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  RefreshControl, StatusBar, Animated, Modal, Pressable,
} from 'react-native';
import { Swipeable } from 'react-native-gesture-handler';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Colors, Typography, Spacing, Radius, IconSize, Touch, Elevation, onAccent, SCRIM,
} from '../theme';
import { Icon } from '../components/Icon';
import { EmptyState, SkeletonList } from '../components/States';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { loadSessions, deleteSession, syncSessions } from '../utils/storage';
import { peekPrefs, getPrefs, setPref } from '../utils/prefs';
import { supabase } from '../config/supabase';
import { EXERCISE_TYPES } from '../data/exercises';
import {
  shapeSessions, deriveAll, fmtTonnes, fmtDur, dayLabel, SESSION_LIMIT,
} from '../utils/analytics';

/** TabBar.js draws an 80px bar; the modal sits over it, so it must clear it. */
const TAB_BAR_H = 80;

const SECTION_ICON = {
  Chest: 'bodyChest', Back: 'bodyBack', Shoulders: 'bodyShoulders',
  'Front Arms': 'bodyArmsFront', 'Back Arms': 'bodyArmsBack',
  Legs: 'bodyLegs', Core: 'bodyCore', Other: 'bodyOther',
  Warmup: 'warmup', Intervals: 'intervals',
};

/** Distinct areas a template covers, in the order they are first trained. */
const getBodyAreas = (exercises) => {
  const areas = [];
  const add = (a) => { if (a && !areas.includes(a)) areas.push(a); };
  exercises?.forEach(ex => {
    if (ex.type === EXERCISE_TYPES.REGULAR)        add(ex.bodySection);
    else if (ex.type === EXERCISE_TYPES.COMBO)     ex.subExercises?.forEach(s => add(s.bodySection));
    else if (ex.type === EXERCISE_TYPES.WARMUP)    add('Warmup');
    else if (ex.type === EXERCISE_TYPES.INTERVALS) add('Intervals');
  });
  return areas;
};

/** Body glyphs for a template, capped so a full-body session stays one line. */
function AreaGlyphs({ areas, size = IconSize.meta, tint = Colors.textMuted, max = 5 }) {
  const shown = areas.slice(0, max);
  const rest  = areas.length - shown.length;
  return (
    <View style={s.glyphRow}>
      {shown.map((a, i) => (
        <Icon key={`${a}-${i}`} name={SECTION_ICON[a] ?? 'bodyOther'} size={size}
              color={a === 'Warmup' ? Colors.warn : a === 'Intervals' ? Colors.ice : tint} />
      ))}
      {rest > 0 ? <Text style={s.glyphMore}>+{rest}</Text> : null}
    </View>
  );
}

export default function SessionListScreen({ navigation }) {
  const insets = useSafeAreaInsets();

  const [sessions, setSessions]   = useState(null);   // null = first load
  const [history, setHistory]     = useState(null);
  const [deleteTarget, setTarget] = useState(null);
  const [refreshing, setRefresh]  = useState(false);
  const [dialOpen, setDialOpen]   = useState(false);
  const [pinnedId, setPinnedId]   = useState(peekPrefs().pinnedSessionId ?? null);
  const [order, setOrder]         = useState(peekPrefs().sessionOrder ?? []);
  const [reordering, setReorder]  = useState(false);
  const swipeRefs = useRef({});

  /** The hero gets its own swipe handle; template ids can never collide with it. */
  const HERO_KEY = '__hero__';

  /** Last run per template NAME — the only link between a template and its history. */
  const loadHistory = async () => {
    try {
      const { data } = await supabase.from('workout_sessions').select(`
          id, name, started_at, duration_secs, timeline,
          workout_exercises (
            id, parent_id, exercise_type, exercise_name, body_section, status,
            weight_kg, sets_planned, sets_completed, reps, duration_secs, perf_order
          )
        `).order('started_at', { ascending: false }).limit(SESSION_LIMIT);
      if (!data) return {};
      const byName = {};
      // Rows arrive newest first, so the first sighting of a name is its last run.
      for (const d of deriveAll(shapeSessions(data))) {
        if (!byName[d.name]) byName[d.name] = d;
      }
      return byName;
    } catch (e) {
      console.warn('[Train] history lookup failed:', e?.message ?? e);
      return {};
    }
  };

  // Render the cache first so the list is up instantly and works with no
  // connectivity, then reconcile with Supabase in the background.
  useFocusEffect(useCallback(() => {
    let alive = true;
    loadSessions().then(v => { if (alive) setSessions(v); });
    syncSessions().then(v => { if (alive) setSessions(v); });
    loadHistory().then(v => { if (alive) setHistory(v); });
    getPrefs().then(pr => {
      if (!alive) return;
      setPinnedId(pr.pinnedSessionId ?? null);
      setOrder(pr.sessionOrder ?? []);
    });
    return () => { alive = false; };
  }, []));

  const onRefresh = async () => {
    setRefresh(true);
    const [list, hist] = await Promise.all([syncSessions(), loadHistory()]);
    setSessions(list); setHistory(hist);
    setRefresh(false);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    // Release the pin with the template it named. The hero copes with a stale
    // id on its own, but leaving one behind would silently claim the next
    // template to reuse that id -- ids are generated, so it is not impossible.
    if (pinnedId === deleteTarget.id) { setPinnedId(null); await setPref('pinnedSessionId', null); }
    await deleteSession(deleteTarget.id);
    setSessions(await loadSessions());
    setTarget(null);
  };

  const startSession  = (item) => navigation.navigate('Training', { session: item });
  const editSession   = (item) => navigation.navigate('SessionEditor', { session: item });

  /**
   * The templates in the order to show them.
   *
   * Ids named in `order` come first, in that order; anything else — made
   * since, or on another phone — keeps its default position after them rather
   * than disappearing, so an order that has gone stale is merely incomplete.
   */
  const ordered = useMemo(() => {
    const list = sessions ?? [];
    if (!order.length) return list;
    const rank = new Map(order.map((id, i) => [id, i]));
    const known = [], rest = [];
    for (const sx of list) (rank.has(sx.id) ? known : rest).push(sx);
    known.sort((a, b) => rank.get(a.id) - rank.get(b.id));
    return [...known, ...rest];
  }, [sessions, order]);

  /** Move one template one place up or down, and remember it. */
  const move = async (id, delta) => {
    const ids = ordered.map(x => x.id);
    const from = ids.indexOf(id);
    const to   = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setOrder(ids);
    await setPref('sessionOrder', ids);
  };

  /**
   * Pin a template to the hero, or release it back to the rotation.
   *
   * The rotation is a good default and a bad law: it names the session you
   * have not done for longest, which is wrong the week you are deloading legs,
   * or when a template exists for a gym you only visit on Thursdays. Pinning
   * is how you say "no, this one", and it survives until you say otherwise.
   */
  const pinSession = async (id) => {
    const next = pinnedId === id ? null : id;   // tapping the pinned one releases it
    setPinnedId(next);
    await setPref('pinnedSessionId', next);
  };

  const startQuick = () => {
    setDialOpen(false);
    navigation.navigate('Training', {
      adHoc: true,
      session: {
        id: null,
        name: `Quick Training — ${new Date().toLocaleDateString('en', { month: 'short', day: 'numeric' })}`,
        exercises: [],
        restTimerSecs: peekPrefs().restTimerSecs,
      },
    });
  };

  const newSession = () => { setDialOpen(false); navigation.navigate('SessionEditor', { session: null }); };

  /**
   * What to put in the hero: the session you have not trained for longest.
   *
   * That is the rotation answer — with Push/Pull/Legs it names the one that is
   * actually due — and for someone who runs a single template it names that
   * template. A session never run sorts as "longest ago", because one you just
   * built and have not tried is exactly the one you are about to.
   */
  const nextUp = useMemo(() => {
    if (!sessions?.length) return null;
    // A pin wins outright. A pin naming a template that no longer exists --
    // deleted here, or pinned on another device -- falls through to the
    // rotation rather than emptying the hero, so nothing has to tidy it up.
    const pinned = pinnedId ? sessions.find(x => x.id === pinnedId) : null;
    if (pinned) return pinned;
    const lastDay = (x) => history?.[x.name]?.dayKey ?? '';   // '' sorts first
    return [...sessions].sort((a, b) => lastDay(a).localeCompare(lastDay(b)))[0];
  }, [sessions, history, pinnedId]);

  /** True only when the hero is there because it was pinned, not by rotation. */
  const heroIsPinned = !!(pinnedId && nextUp?.id === pinnedId);

  const lastRunLine = (item) => {
    const h = history?.[item.name];
    if (!h) return 'Never run';
    const bits = [dayLabel(h.dayKey)];
    if (h.volumeKg > 0)   bits.push(fmtTonnes(h.volumeKg));
    if (h.durationSecs)   bits.push(fmtDur(h.durationSecs));
    return `Last run ${bits.join(' · ')}`;
  };

  // ─── Swipe actions ────────────────────────────────────────────────────────
  /**
   * Pin, edit and delete, behind a swipe so the row itself stays one big START.
   *
   * Built once and used by BOTH the rows and the hero. It used to belong to
   * the row alone, which left the hero -- the card you look at every single
   * time you open the app -- as a name and a START button with no way to edit
   * it, delete it, or say it was the wrong suggestion. The session you see most
   * was the one session you could not touch.
   */
  const swipeActions = (item, handle) => (progress) => {
    const slide = progress.interpolate({
      inputRange: [0, 1], outputRange: [240, 0], extrapolate: 'clamp',
    });
    const pinned = pinnedId === item.id;
    const close  = () => swipeRefs.current[handle]?.close();
    return (
      <Animated.View style={[s.actions, { transform: [{ translateX: slide }] }]}>
        <TouchableOpacity style={[s.action, s.actionPin]} activeOpacity={0.8}
          onPress={() => { close(); pinSession(item.id); }}
          accessibilityRole="button"
          accessibilityLabel={pinned ? `Unpin ${item.name}` : `Pin ${item.name} as next up`}>
          <Icon name={pinned ? 'refresh' : 'target'} size={IconSize.row}
                color={pinned ? Colors.textMuted : Colors.gold} />
          <Text style={[s.actionTxt, { color: pinned ? Colors.textMuted : Colors.gold }]}>
            {pinned ? 'Auto' : 'Pin'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.action, s.actionEdit]} activeOpacity={0.8}
          onPress={() => { close(); editSession(item); }}
          accessibilityRole="button" accessibilityLabel={`Edit ${item.name}`}>
          <Icon name="edit" size={IconSize.row} color={Colors.text} />
          <Text style={s.actionTxt}>Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.action, s.actionDelete]} activeOpacity={0.8}
          onPress={() => { close(); setTarget({ id: item.id, name: item.name }); }}
          accessibilityRole="button" accessibilityLabel={`Delete ${item.name}`}>
          <Icon name="trash" size={IconSize.row} color={Colors.danger} />
          <Text style={[s.actionTxt, { color: Colors.danger }]}>Delete</Text>
        </TouchableOpacity>
      </Animated.View>
    );
  };

  // ─── Rows ─────────────────────────────────────────────────────────────────
  const renderRow = ({ item, index }) => {
    const areas = getBodyAreas(item.exercises);
    const count = item.exercises?.length ?? 0;

    // While reordering, the row is not a START button and must not behave like
    // one. Swipe is off too: a drawer opening under a thumb that is aiming for
    // an arrow is how you delete a template by accident.
    if (reordering) {
      return (
        <View style={[s.row, s.rowReorder]}>
          <View style={{ flex: 1, minWidth: 0, gap: Spacing.xs }}>
            <Text style={s.rowName} numberOfLines={1}>{item.name}</Text>
            <AreaGlyphs areas={areas} size={IconSize.meta} />
          </View>
          <View style={s.moveCol}>
            <TouchableOpacity style={[s.moveBtn, index === 0 && s.moveBtnOff]}
              disabled={index === 0} onPress={() => move(item.id, -1)}
              accessibilityRole="button" accessibilityLabel={`Move ${item.name} up`}>
              <Icon name="chevronUp" size={IconSize.row}
                    color={index === 0 ? Colors.textMuted : Colors.text} />
            </TouchableOpacity>
            <TouchableOpacity style={[s.moveBtn, index === rest.length - 1 && s.moveBtnOff]}
              disabled={index === rest.length - 1} onPress={() => move(item.id, 1)}
              accessibilityRole="button" accessibilityLabel={`Move ${item.name} down`}>
              <Icon name="chevronDown" size={IconSize.row}
                    color={index === rest.length - 1 ? Colors.textMuted : Colors.text} />
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return (
      <Swipeable
        ref={r => { swipeRefs.current[item.id] = r; }}
        renderRightActions={swipeActions(item, item.id)}
        overshootRight={false}
        friction={1.6}
      >
        <TouchableOpacity style={s.row} onPress={() => startSession(item)}
                          activeOpacity={0.75} accessibilityRole="button"
                          accessibilityLabel={`Start ${item.name}`}>
          <View style={{ flex: 1, minWidth: 0, gap: Spacing.xs }}>
            <Text style={s.rowName} numberOfLines={1}>{item.name}</Text>
            <AreaGlyphs areas={areas} size={IconSize.meta} />
            <Text style={s.rowMeta} numberOfLines={1}>
              {count} exercise{count === 1 ? '' : 's'} · {lastRunLine(item)}
            </Text>
          </View>
          <Icon name="chevronRight" size={IconSize.row} color={Colors.textMuted} />
        </TouchableOpacity>
      </Swipeable>
    );
  };

  // ─── Hero ─────────────────────────────────────────────────────────────────
  // Returns ELEMENTS, and is called rather than mounted. Passed as a
  // component, a closure defined here is a new type each render, so the
  // hero would remount on every keystroke of the refresh.
  const renderHero = () => {
    if (!nextUp) return null;
    const areas = getBodyAreas(nextUp.exercises);
    return (
      <>
        <View style={s.heroLabelRow}>
          <Text style={s.section}>{heroIsPinned ? 'Pinned' : 'Next up'}</Text>
          {/* The hero is a suggestion until you say otherwise. One tap makes it
              a decision; tapping again hands it back to the rotation. */}
          <TouchableOpacity onPress={() => pinSession(nextUp.id)} hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={heroIsPinned
              ? `${nextUp.name} is pinned. Tap to return to the automatic rotation.`
              : `Pin ${nextUp.name} as next up`}>
            <View style={s.heroPinBtn}>
              <Icon name={heroIsPinned ? 'refresh' : 'target'} size={IconSize.meta}
                    color={heroIsPinned ? Colors.gold : Colors.textFaint} />
              <Text style={[s.heroPinTxt, heroIsPinned && { color: Colors.gold }]}>
                {heroIsPinned ? 'AUTO' : 'PIN'}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
        <Swipeable
          ref={r => { swipeRefs.current[HERO_KEY] = r; }}
          renderRightActions={swipeActions(nextUp, HERO_KEY)}
          overshootRight={false}
          friction={1.6}
          containerStyle={s.heroSwipe}
        >
          <View style={s.hero}>
            <Text style={s.heroName} numberOfLines={2}>{nextUp.name}</Text>
            <AreaGlyphs areas={areas} size={IconSize.section} tint={Colors.text} max={6} />
            <Text style={s.heroMeta}>{lastRunLine(nextUp)}</Text>
            <TouchableOpacity style={s.heroStart} onPress={() => startSession(nextUp)}
                              activeOpacity={0.85} accessibilityRole="button"
                              accessibilityLabel={`Start ${nextUp.name}`}>
              <Icon name="play" size={IconSize.tab} color={onAccent} />
              <Text style={s.heroStartTxt}>START</Text>
            </TouchableOpacity>
          </View>
        </Swipeable>
        {sessions.length > 1 ? (
          <View style={s.heroLabelRow}>
            <Text style={s.section}>Your sessions</Text>
            {/* Order is yours to set; the hero is chosen by the pin above. Two
                separate questions, so two separate controls. */}
            <TouchableOpacity onPress={() => setReorder(r => !r)} hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={reordering ? 'Finish reordering' : 'Reorder your sessions'}>
              <Text style={[s.reorderBtn, reordering && { color: Colors.ember }]}>
                {reordering ? 'DONE' : 'REORDER'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </>
    );
  };

  const loading = sessions == null;
  // The hero is shown above, so it is not repeated in the list -- except while
  // reordering, where leaving it out would make the list you are arranging a
  // different list from the one you see the rest of the time.
  const rest = reordering
    ? ordered
    : (nextUp ? ordered.filter(x => x.id !== nextUp.id) : ordered);

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.base} />

      {/* Header. The four-circle cluster that used to live here is gone: the
          dashboard and metrics are tabs now, and the account moved to You. */}
      <View style={[s.header, { paddingTop: insets.top + Spacing.md }]}>
        {/* Long-press the wordmark for the hidden icon proof sheet (Dev → Icons).
            Linked from nowhere else; see src/screens/DevIconsScreen.js. */}
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1}
                          onLongPress={() => navigation.navigate('DevIcons')}
                          delayLongPress={800}>
          <Text style={s.title}>Kinetic</Text>
          <Text style={s.subtitle} numberOfLines={1}>
            {loading ? 'Loading…'
              : sessions.length
                ? `${sessions.length} session${sessions.length === 1 ? '' : 's'}`
                : 'Your training sessions'}
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <SkeletonList count={4} />
      ) : sessions.length === 0 ? (
        <EmptyState
          icon="emptySessions"
          title="No sessions yet"
          message="Build a session once and it is two taps away for good."
          actionLabel="Create a session"
          onAction={newSession}
        />
      ) : (
        <FlatList
          data={rest}
          keyExtractor={item => item.id}
          renderItem={renderRow}
          ListHeaderComponent={renderHero()}
          contentContainerStyle={[s.list, { paddingBottom: 120 }]}
          style={{ flex: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.ember} />
          }
        />
      )}

      {/* ── Speed dial (decision 6) ──────────────────────────────────── */}
      {/* The resting button sits in the screen; the OPEN dial is a Modal.
          An absolutely-positioned in-screen scrim measured as painting nothing
          on device (background pixels byte-identical, peak 245 both ways),
          while a modal root with a flat background dims correctly. */}
      <View style={s.dial} pointerEvents="box-none">
        <TouchableOpacity style={[s.dialBtn, s.dialMain]} onPress={() => setDialOpen(true)}
                          activeOpacity={0.85} accessibilityRole="button"
                          accessibilityLabel="Create">
          <Icon name="add" size={IconSize.tab} color={onAccent} />
        </TouchableOpacity>
      </View>

      <Modal visible={dialOpen} transparent animationType="fade"
             onRequestClose={() => setDialOpen(false)} statusBarTranslucent>
        <Pressable style={s.dialScrim} onPress={() => setDialOpen(false)}
                   accessibilityRole="button" accessibilityLabel="Close menu">
          <View style={[s.dial, { bottom: insets.bottom + TAB_BAR_H + Spacing.lg }]}
                pointerEvents="box-none">
            <TouchableOpacity style={s.dialItem} onPress={startQuick} activeOpacity={0.85}
                              accessibilityRole="button">
              <Text style={s.dialLabel}>Quick session</Text>
              <View style={[s.dialBtn, s.dialQuick]}>
                <Icon name="bolt" size={IconSize.row} color={Colors.gold} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity style={s.dialItem} onPress={newSession} activeOpacity={0.85}
                              accessibilityRole="button">
              <Text style={s.dialLabel}>New session</Text>
              <View style={[s.dialBtn, s.dialQuick]}>
                <Icon name="edit" size={IconSize.row} color={Colors.ice} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity style={[s.dialBtn, s.dialMain]} onPress={() => setDialOpen(false)}
                              activeOpacity={0.85} accessibilityRole="button"
                              accessibilityLabel="Close menu">
              <Icon name="close" size={IconSize.tab} color={onAccent} />
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      <ConfirmDialog
        visible={!!deleteTarget}
        onDismiss={() => setTarget(null)}
        icon="trash"
        iconColor={Colors.danger}
        title="Delete session?"
        message={deleteTarget ? `“${deleteTarget.name}” goes for good. Sessions you have already trained stay in your stats.` : ''}
        dismissLabel="Keep it"
        actions={[{ label: 'Delete', tone: 'danger', onPress: confirmDelete }]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.base },

  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing.md, paddingBottom: Spacing.md,
    borderBottomWidth: 1, borderBottomColor: Colors.line,
  },
  title:    { ...Typography.h1, color: Colors.ember, letterSpacing: 1 },
  subtitle: { ...Typography.bodySmall, color: Colors.textMuted },

  list:    { padding: Spacing.md, gap: Spacing.sm },
  section: { ...Typography.label, color: Colors.textFaint, marginTop: Spacing.md,
             marginBottom: Spacing.xs },

  // ── Hero ────────────────────────────────────────────────────────────────
  hero: {
    backgroundColor: Colors.surface, borderRadius: Radius.xl,
    borderWidth: 1, borderColor: Colors.line,
    padding: Spacing.lg, gap: Spacing.md,
  },
  heroLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroPinBtn: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.xs,
    marginTop: Spacing.md, marginBottom: Spacing.xs,
  },
  heroPinTxt: { ...Typography.label, color: Colors.textFaint },
  // The hero's own corners are xl; the swipe tray behind it has to be clipped
  // to the same radius or the actions square off the card's right-hand edge.
  heroSwipe: { borderRadius: Radius.xl, overflow: 'hidden' },
  heroName:  { ...Typography.h1, color: Colors.text },
  heroMeta:  { ...Typography.bodySmall, color: Colors.textMuted },
  heroStart: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: Spacing.sm, height: 64, borderRadius: Radius.md,
    backgroundColor: Colors.ember, ...Elevation.glowEmber,
  },
  heroStartTxt: { ...Typography.h2, color: onAccent, letterSpacing: 1.5 },

  // ── Rows ────────────────────────────────────────────────────────────────
  row: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
    backgroundColor: Colors.surface, borderRadius: Radius.lg,
    borderWidth: 1, borderColor: Colors.line,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.md,
    minHeight: Touch.gym,
  },
  rowReorder: { borderColor: Colors.ember + '55' },
  moveCol:    { gap: Spacing.xs },
  moveBtn:    { width: Touch.min, height: 36, alignItems: 'center', justifyContent: 'center',
                borderRadius: Radius.sm, backgroundColor: Colors.raised },
  moveBtnOff: { opacity: 0.35 },
  reorderBtn: { ...Typography.label, color: Colors.textFaint, marginTop: Spacing.md,
                marginBottom: Spacing.xs },

  rowName: { ...Typography.h3, color: Colors.text },
  rowMeta: { ...Typography.caption, color: Colors.textMuted },

  glyphRow:  { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  glyphMore: { ...Typography.caption, color: Colors.textFaint },

  actions: { flexDirection: 'row', alignItems: 'stretch' },
  action:  { width: 80, alignItems: 'center', justifyContent: 'center', gap: Spacing.xs },
  actionPin:    { backgroundColor: Colors.raised, borderTopLeftRadius: Radius.lg,
                  borderBottomLeftRadius: Radius.lg },
  actionEdit:   { backgroundColor: Colors.raised },
  actionDelete: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.danger,
                  borderTopRightRadius: Radius.lg, borderBottomRightRadius: Radius.lg },
  actionTxt: { ...Typography.caption, color: Colors.text },

  // ── Speed dial ──────────────────────────────────────────────────────────
  dialScrim: { flex: 1, backgroundColor: SCRIM },
  // Bottom is measured from the screen area, which already stops above the
  // tab bar — and the tab bar owns the safe-area inset (TabBar.js).
  dial:      { position: 'absolute', right: Spacing.md, bottom: Spacing.lg,
               alignItems: 'flex-end', gap: Spacing.sm },
  dialItem:  { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  dialLabel: {
    ...Typography.bodyMedium, color: Colors.text,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.line,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs, borderRadius: Radius.full,
  },
  dialBtn: {
    width: Touch.gym, height: Touch.gym, borderRadius: Radius.full,
    alignItems: 'center', justifyContent: 'center',
  },
  dialQuick: { backgroundColor: Colors.raised, borderWidth: 1, borderColor: Colors.line },
  dialMain:  { backgroundColor: Colors.ember, ...Elevation.glowEmber },
});
