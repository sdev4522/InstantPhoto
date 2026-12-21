import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';

import { getState } from '@/lib/store';
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';

const APressable = Animated.createAnimatedComponent(Pressable);

/** Tactile press: spring scale-down + light haptic. Every tappable surface uses this. */
export function PressScale({ children, style, scaleTo = 0.965, haptic = true, onPressIn, onPressOut, onPress, ...rest }: PressableProps & { children: ReactNode; style?: StyleProp<ViewStyle>; scaleTo?: number; haptic?: boolean }) {
  const s = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <APressable
      {...rest}
      style={[style, a]}
      onPressIn={(e) => { s.set(withSpring(scaleTo, { damping: 18, stiffness: 420 })); onPressIn?.(e); }}
      onPressOut={(e) => { s.set(withSpring(1, { damping: 12, stiffness: 260 })); onPressOut?.(e); }}
      onPress={(e) => { if (haptic && getState().prefs.haptics) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress?.(e); }}
    >
      {children}
    </APressable>
  );
}

/** Staggered entrance: pass index for the cascade. */
export function Enter({ i = 0, children, style }: { i?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Animated.View entering={FadeInDown.delay(60 + i * 55).springify().damping(18).stiffness(180)} style={style}>
      {children}
    </Animated.View>
  );
}

/** Breathing status dot (printer online). */
export function PulseDot({ color, live }: { color: string; live: boolean }) {
  const o = useSharedValue(1);
  useEffect(() => {
    o.set(live ? withRepeat(withSequence(withTiming(0.35, { duration: 900 }), withTiming(1, { duration: 900 })), -1) : withTiming(1));
  }, [live, o]);
  const ring = useAnimatedStyle(() => ({ opacity: 1 - o.value, transform: [{ scale: 1 + (1 - o.value) * 1.6 }] }));
  return (
    <Animated.View style={{ width: 10, height: 10 }}>
      <Animated.View style={[{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: color }, ring]} />
      <Animated.View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
    </Animated.View>
  );
}

/** Count-up number (stats). */
export function useCountUp(target: number, ms = 600) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const from = 0;
    const id = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / ms);
      setV(Math.round(from + (target - from) * (1 - Math.pow(1 - p, 3))));
      if (p === 1) clearInterval(id);
    }, 16);
    return () => clearInterval(id);
  }, [target, ms]);
  return v;
}
