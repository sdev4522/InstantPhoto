import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

const AC = Animated.createAnimatedComponent(Circle);

/** Animated progress ring with a value in the middle (no ✓ swap like the kit Progress). */
export function Ring({ value, max, size = 64, stroke = 7, color, track, label }: { value: number; max: number; size?: number; stroke?: number; color: string; track: string; label?: string }) {
  const r = (size - stroke) / 2, C = 2 * Math.PI * r;
  const p = useSharedValue(0);
  useEffect(() => { p.set(withTiming(Math.max(0, Math.min(1, value / Math.max(max, 1))), { duration: 700 })); }, [value, max, p]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - p.value) }));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <AC cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${C} ${C}`} animatedProps={props} />
      </Svg>
      {label !== undefined && <Text style={{ color, fontWeight: '800', fontSize: size * 0.26 }}>{label}</Text>}
    </View>
  );
}
