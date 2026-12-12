/**
 * App preferences — the handful of settings the You tab owns.
 *
 * Local only, on purpose: these are device behaviours (how loud, how long you
 * rest, whether a notification fires), not account data, and syncing them would
 * mean a phone changing how a tablet behaves.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = '@kinetic_prefs';

export const DEFAULTS = {
  /** Seconds of rest started automatically after a set is marked done. */
  restTimerSecs: 60,
  /** Beep on rest end and interval phase changes. */
  sounds: true,
  /** Fire a system notification when a timer finishes while backgrounded. */
  notifications: true,
  /**
   * How much the ± buttons move a weight, in kg.
   *
   * 2.5 was the original and the only option — one pair of the smallest plates
   * on a barbell. That is right for a barbell and wrong for most of a session:
   * dumbbells go up in 1s or 2s, cable stacks in 2.5s or 5s, and a machine with
   * a 1 kg add-on wants 0.5. Locked to 2.5, every other machine forced either
   * typing or accepting a weight you did not lift.
   */
  weightStepKg: 1,
  /**
   * Template id pinned to the "Next up" hero, or null for the automatic
   * rotation (the session untrained for longest).
   *
   * Device-local like everything else here: which session is next is a fact
   * about the gym you are walking into this evening, not about the account.
   * A stale id -- the template was deleted, or belongs to another device --
   * is simply ignored by the hero, so nothing has to clean it up.
   */
  pinnedSessionId: null,
  /**
   * Template ids in the order you want to see them, or [] for the default
   * (oldest first, the order they were created).
   *
   * Device-local for the same reason the pin is: the list order is a
   * convenience about the phone in your hand, and syncing it would mean
   * rearranging the list on one device silently rearranged it on another.
   * Ids missing from this list -- a template made since, or on another phone
   * -- sort after the ones named here rather than vanishing, so a stale order
   * degrades to "the ones I arranged, then the rest".
   */
  sessionOrder: [],
};

/** The increments the weight field offers. 1 first — it is the common case. */
export const WEIGHT_STEPS = [0.5, 1, 2.5];

let cache = null;

export async function getPrefs() {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    cache = raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

export async function setPref(key, value) {
  const next = { ...(await getPrefs()), [key]: value };
  cache = next;
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // A failed write is not worth interrupting anyone over; the in-memory
    // value still applies for this run.
  }
  return next;
}

/**
 * Synchronous read for call sites that cannot await — returns the last loaded
 * value, or the defaults if nothing has been read yet. Always call `getPrefs()`
 * once at startup so this is warm.
 */
export const peekPrefs = () => cache ?? DEFAULTS;
