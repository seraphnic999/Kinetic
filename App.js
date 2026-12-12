import 'react-native-gesture-handler';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform, View, Text, ScrollView, StyleSheet, ActivityIndicator, AppState,
} from 'react-native';
import { NavigationContainer, useIsFocused } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
// Per-weight subpaths, not the package barrel. The barrel's index re-exports
// every weight and italic, so importing from it bundles all 18 faces of each
// family — 37 ttf assets for the six we actually use.
import { BarlowSemiCondensed_500Medium }   from '@expo-google-fonts/barlow-semi-condensed/500Medium';
import { BarlowSemiCondensed_600SemiBold } from '@expo-google-fonts/barlow-semi-condensed/600SemiBold';
import { BarlowSemiCondensed_700Bold }     from '@expo-google-fonts/barlow-semi-condensed/700Bold';
import { Inter_400Regular }  from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium }   from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';

import { Colors } from './src/theme';
import { useAuth } from './src/hooks/useAuth';
import { drainSyncQueue } from './src/utils/syncWorkout';
import { getExerciseHistory, refreshExerciseHistory } from './src/utils/exerciseHistory';
import { ensureNotificationChannels } from './src/utils/notifications';
import { loadActiveSession } from './src/utils/activeSession';
import LoginScreen         from './src/screens/LoginScreen';
import SessionListScreen   from './src/screens/SessionListScreen';
import SessionEditorScreen from './src/screens/SessionEditorScreen';
import TrainingScreen      from './src/screens/TrainingScreen';
import SummaryScreen       from './src/screens/SummaryScreen';
import DashboardScreen     from './src/screens/DashboardScreen';
import MetricsScreen       from './src/screens/MetricsScreen';
import SessionDetailScreen from './src/screens/SessionDetailScreen';
import DevIconsScreen      from './src/screens/DevIconsScreen';
import YouScreen           from './src/screens/YouScreen';
import ExerciseDetailScreen from './src/screens/ExerciseDetailScreen';
import { TabBar } from './src/components/TabBar';

// ── Error boundary ────────────────────────────────────────────────────────────
class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(e) { return { error: e }; }
  componentDidCatch(e) { global.__KINETIC_CRASH__ = { name: e.name, message: e.message, stack: (e.stack ?? '').slice(0, 1200) }; }
  render() {
    const crash = this.state.error ? {
      name: this.state.error.name,
      message: this.state.error.message,
      stack: (this.state.error.stack ?? '').slice(0, 1200),
    } : global.__KINETIC_CRASH__;
    if (crash) return <CrashScreen crash={crash} />;
    return this.props.children;
  }
}

function CrashScreen({ crash }) {
  return (
    <View style={cs.root}>
      <Text style={cs.title}>💥 {crash.name}</Text>
      <Text style={cs.msg}>{crash.message}</Text>
      <ScrollView style={cs.scroll}>
        <Text style={cs.stack}>{crash.stack}</Text>
      </ScrollView>
    </View>
  );
}
// Literal hex, not theme tokens, on purpose: the crash screen has to render
// even when the failure is in the theme module itself. Values track Colors.base
// and Colors.ember by hand.
const cs = StyleSheet.create({
  root:   { flex: 1, backgroundColor: '#0F0F11', padding: 20, paddingTop: 60 },
  title:  { color: '#FF6B2B', fontSize: 22, fontWeight: '700', marginBottom: 12 },
  msg:    { color: '#FFFFFF', fontSize: 15, marginBottom: 16, lineHeight: 22 },
  scroll: { flex: 1 },
  stack:  { color: '#888', fontSize: 11, fontFamily: 'monospace', lineHeight: 18 },
});

// Inject web-only CSS.
//
// The DSEG7 @font-face rule that used to live here (pointing at jsdelivr) is
// gone: the face is now bundled in assets/fonts and registered by `useFonts`
// below on every platform, web included. Two registrations of the same family
// name would race, and the whole point of vendoring it is that a countdown
// must not depend on the network.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = `
    html, body, #root { height: 100%; margin: 0; padding: 0; overflow: hidden; }
  `;
  document.head.appendChild(style);
}

const Stack = createStackNavigator();
const Tab = createBottomTabNavigator();

/**
 * Only the focused tab may paint.
 *
 * BottomTabView stacks every tab as an `absoluteFill` sibling and relies on
 * react-native-screens to hide the inactive ones — falling back, when screens
 * are not doing their job, to `zIndex: -1`, which Android does not reliably
 * honour. When that falls through, paint order decides instead, so every tab
 * LATER in the list covers the ones before it. Train is first, which is why
 * the symptom was "I can get out of Train but never back into it": Stats, Body
 * and You each sat on top of it, and the tab bar correctly showed TRAIN active
 * the whole time, because navigation state had switched and only the pixels
 * had not.
 *
 * `display: 'none'` is the one instruction that cannot be ignored or reordered
 * on either platform. It is layout-only — the screen stays mounted and keeps
 * its state and scroll position, exactly as a tab should.
 */
const tabScene = (Screen) => function TabScene(props) {
  const isFocused = useIsFocused();
  return (
    <View style={[tabSceneStyles.scene, !isFocused && tabSceneStyles.hidden]}
          pointerEvents={isFocused ? 'auto' : 'none'}>
      <Screen {...props} />
    </View>
  );
};

const tabSceneStyles = StyleSheet.create({
  scene:  { flex: 1, backgroundColor: Colors.base },
  hidden: { display: 'none' },
});

// Wrapped once at module scope: a component type created during render is a
// NEW type every render, which would remount the whole tab on each keystroke.
const TrainTab = tabScene(SessionListScreen);
const StatsTab = tabScene(DashboardScreen);
const BodyTab  = tabScene(MetricsScreen);
const YouTab   = tabScene(YouScreen);

// The four tabs. Everything reachable from here keeps the bar visible; the
// screens that are MODES — training, the summary you land on after it, the
// editor — are pushed over the top by the stack below, without it.
function Tabs() {
  return (
    <Tab.Navigator
      tabBar={props => <TabBar {...props} />}
      // Both of these hand tab visibility BACK to React, and both are needed.
      //
      // `detachInactiveScreens` defaults to true on Android, which puts the
      // scenes under react-native-screens' native management. On this
      // RN/screens pairing that management is broken: the Train scene came out
      // laid out and accessible -- uiautomator listed every control on it --
      // and simply not painted. Before, it was Stats drawing over the top of
      // it. Two faces of the same thing: the tab the bar says is focused is
      // not the tab on the glass.
      //
      // `freezeOnBlur` suspends a blurred tab's React subtree, and the
      // focus-aware wrapper below lives INSIDE that subtree -- a suspended
      // scene cannot re-render itself into view when focus comes back.
      detachInactiveScreens={false}
      screenOptions={{
        headerShown: false,
        freezeOnBlur: false,
        sceneStyle: { backgroundColor: Colors.base },
      }}
    >
      <Tab.Screen name="Train" component={TrainTab} />
      <Tab.Screen name="Stats" component={StatsTab} />
      <Tab.Screen name="Body"  component={BodyTab} />
      <Tab.Screen name="You"   component={YouTab} />
    </Tab.Navigator>
  );
}

function AppNavigator() {
  const { session, loading } = useAuth();

  // ── Pick up an interrupted training session ──────────────────────────────────────
  //
  // Android kills a backgrounded app whenever it wants the memory, and the one
  // screen that cannot afford to lose its state is the one you background for
  // five minutes between sets. TrainingScreen mirrors itself to disk; this is
  // the other half — the navigator opens with Training already on top of the
  // tabs, carrying the snapshot, so a killed process comes back to the set it
  // was on rather than to the session list.
  //
  // `undefined` means "not looked yet", `null` means "nothing to resume" —
  // the two have to be distinguishable, or the first frame would build the
  // navigator without the session and then be unable to add it.
  const [resume, setResume] = useState(undefined);
  useEffect(() => {
    let alive = true;
    loadActiveSession()
      .then(s => { if (alive) setResume(s ?? null); })
      .catch(() => { if (alive) setResume(null); });
    return () => { alive = false; };
  }, []);

  // Signing out clears the snapshot on disk; this drops the copy already in
  // hand, so signing back in does not reopen the previous account's session.
  // Gated on `loading`, because session is null while auth is still resolving.
  useEffect(() => { if (!loading && !session) setResume(null); }, [loading, session]);

  if (loading || resume === undefined) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.base, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={Colors.ember} size="large" />
      </View>
    );
  }

  if (!session) return <LoginScreen />;

  // Training sits ON the stack above Tabs rather than replacing it, so END and
  // the back gesture land on the session list exactly as they always have.
  const initialState = resume
    ? { index: 1, routes: [{ name: 'Tabs' }, { name: 'Training', params: { resume } }] }
    : undefined;

  return (
    <NavigationContainer initialState={initialState}>
      <Stack.Navigator
        initialRouteName="Tabs"
        screenOptions={{
          headerShown: false,
          cardStyle: { backgroundColor: Colors.base, flex: 1 },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="Tabs" component={Tabs} />
        {/* Modes — pushed over the tab bar, not inside it. Training keeps the
            screen awake and owns the back button; wandering into the dashboard
            mid-set should not be one tap away. */}
        <Stack.Screen name="Training"      component={TrainingScreen} />
        <Stack.Screen name="Summary"       component={SummaryScreen} />
        <Stack.Screen name="SessionEditor" component={SessionEditorScreen} />
        <Stack.Screen name="ExerciseDetail" component={ExerciseDetailScreen} />
        <Stack.Screen name="SessionDetail"  component={SessionDetailScreen} />
        {/* Linked from nowhere — long-press the "Kinetic" wordmark to reach it. */}
        <Stack.Screen name="DevIcons"      component={DevIconsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  // Every face is bundled. The old build fetched DSEG7 from a CDN at runtime,
  // so a cold start with no signal rendered the system fallback in every timer
  // — in the one environment this app is designed for.
  const [fontsLoaded, fontError] = useFonts({
    DSEG7Classic: require('./assets/fonts/DSEG7Classic-Regular.ttf'),
    BarlowSemiCondensed_500Medium,
    BarlowSemiCondensed_600SemiBold,
    BarlowSemiCondensed_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });

  // ── Drain the session outbox ────────────────────────────────────────────
  //
  // A finished session is persisted locally before it is sent (syncQueue.js),
  // so anything that failed at the end of a workout is still here. Launch and
  // returning to the foreground are the two moments worth retrying on: you
  // finish in a basement gym with no signal, walk out, and open the app — that
  // is when it goes up.
  //
  // Deliberately NOT a connectivity listener. @react-native-community/netinfo
  // would drain a few seconds earlier at the cost of a native dependency and a
  // prebuild; a finished session is not urgent, it only has to survive.
  const appState = useRef(AppState.currentState);
  useEffect(() => {
    // Warm the last-performance cache from disk first so the training screen
    // can read it synchronously, then refresh it from the server. The refresh
    // runs after the drain, so a session that just went up is reflected in
    // what "last time" says.
    const catchUp = async () => {
      // Channels are frozen once created and are what carry the beep sound on
      // Android, so they must exist before any timer is scheduled.
      ensureNotificationChannels();
      await getExerciseHistory();
      await drainSyncQueue();
      await refreshExerciseHistory();
    };
    catchUp();

    const sub = AppState.addEventListener('change', next => {
      if (appState.current.match(/inactive|background/) && next === 'active') catchUp();
      appState.current = next;
    });
    return () => sub.remove();
  }, []);

  // A font that fails to load must not brick the app: render anyway and let the
  // system faces stand in. Waiting forever on a face is worse than an ugly one.
  if (!fontsLoaded && !fontError) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.base, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={Colors.ember} size="large" />
      </View>
    );
  }

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider style={{ flex: 1 }}>
          {/* The NavigationContainer lives in AppNavigator, which is where
              the resumed-session state it has to be built with is known. */}
          <StatusBar style="light" backgroundColor={Colors.base} />
          <AppNavigator />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}
