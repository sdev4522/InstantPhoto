import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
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

/** 7-day bars; today highlighted. Bars grow in on mount. */
export function Bars({ data, color, muted, text }: { data: { label: string; customers: number }[]; color: string; muted: string; text: string }) {
  const max = Math.max(1, ...data.map((d) => d.customers));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 64 }}>
      {data.map((d, i) => <Bar key={i} h={(d.customers / max) * 46 + 4} color={i === data.length - 1 ? color : muted} label={d.label} text={text} />)}
    </View>
  );
}
function Bar({ h, color, label, text }: { h: number; color: string; label: string; text: string }) {
  const v = useSharedValue(4);
  useEffect(() => { v.set(withTiming(h, { duration: 600 })); }, [h, v]);
  const st = useAnimatedStyle(() => ({ height: v.value }));
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 4 }}>
      <Animated.View style={[{ width: '100%', maxWidth: 14, borderRadius: 5, backgroundColor: color }, st]} />
      <Text style={{ color: text, fontSize: 10, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}
