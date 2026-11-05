/**
 * The in-progress training session, on disk.
 *
 * Android reclaims a backgrounded app whenever it wants the memory, and a
 * training session is exactly the app you leave for a few minutes — to answer
 * a message, to change the music, to read something between sets. Every bit of
 * the live session used to live in TrainingScreen's component state, so a
 * reclaimed process came back to the session list with the whole workout gone.
 *
 * This is the mirror that stops that: TrainingScreen writes a snapshot on
 * every change, App.js reads it at launch and reopens the screen on it.
 *
 * Two things make a snapshot enough to resume from rather than an
 * approximation. First, the screen was already written so that every timer is
 * anchored to an ABSOLUTE end timestamp instead of a tick count — those
 * anchors go in the snapshot, and the ticks recompute from real elapsed time
 * on the way back, exactly as they already do when returning from the
 * background. Second, the whole exercise-state map is stored verbatim, so sets
 * completed, live weights and reps, per-exercise load types and the
 * performance order all come back as they were.
 *
 * Writes are debounced, because a running timer touches state once a second
 * and none of those intermediate values matter — the anchors do. The one write
 * that is never debounced is the one on leaving the app, which is the last
 * moment anything of ours is guaranteed to run before the process can die.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = '@kinetic_active_session';

/** Bumped whenever the snapshot shape changes; an older shape is discarded. */
const SCHEMA = 1;

/**
 * How long a snapshot stays resumable.
 *
 * Long enough to cover any real session plus a phone that was killed and not
 * picked up again for hours, short enough that opening the app the next
 * morning does not drop you into yesterday's workout with a nine-hour clock
 * running. A session abandoned for longer than this is abandoned.
 */
export const RESUME_WINDOW_MS = 12 * 60 * 60 * 1000;

const DEBOUNCE_MS = 1200;

let pending = null;
let timer = null;

const write = async (snap) => {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(snap));
  } catch (e) {
    console.warn('[activeSession] save failed:', e?.message ?? e);
  }
};

const drain = () => {
  if (timer) { clearTimeout(timer); timer = null; }
  const snap = pending;
  pending = null;
  return snap;
};

/**
 * Record the live session. Coalesces with any write still waiting, so a timer
 * ticking once a second costs one write per `DEBOUNCE_MS`, not one per tick.
 *
 * `immediate` skips the wait — used when the app is going to the background,
 * where there may be no later moment to write in.
 */
export function saveActiveSession(snapshot, { immediate = false } = {}) {
  pending = { ...snapshot, v: SCHEMA, savedAt: Date.now() };
  if (immediate) return write(drain());
  if (!timer) timer = setTimeout(() => write(drain()), DEBOUNCE_MS);
  return Promise.resolve();
}

/** Push out a pending write now, if there is one. */
export function flushActiveSession() {
  const snap = drain();
  return snap ? write(snap) : Promise.resolve();
}

/**
 * The resumable session, or null.
 *
 * Anything unusable — a shape from an older build, a truncated record, one too
 * old to be the session you are still in — is deleted rather than returned, so
 * a bad snapshot cannot keep failing on every launch.
 */
export async function loadActiveSession() {
  let raw;
  try {
    raw = await AsyncStorage.getItem(KEY);
  } catch (e) {
    console.warn('[activeSession] read failed:', e?.message ?? e);
    return null;
  }
  if (!raw) return null;

  let snap;
  try {
    snap = JSON.parse(raw);
  } catch {
    await clearActiveSession();
    return null;
  }

  const usable = snap
    && snap.v === SCHEMA
    && typeof snap.startTime === 'number'
    && snap.exStates && typeof snap.exStates === 'object'
    && Date.now() - (snap.savedAt ?? 0) <= RESUME_WINDOW_MS;

  if (!usable) {
    await clearActiveSession();
    return null;
  }
  return snap;
}

/** The session is over (saved, abandoned, or signed out of) — forget it. */
export async function clearActiveSession() {
  drain();
  try {
    await AsyncStorage.removeItem(KEY);
  } catch (e) {
    console.warn('[activeSession] clear failed:', e?.message ?? e);
  }
}
