import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';

import { useKit } from '@/lib/kit';
import { Icon } from './icons';
import { PressScale } from './motion';

/** Big tappable option cards with an animated selection ring (BG colour, paper, count). */
export function OptionRow<V extends string>({ options, value, onChange }: {
  options: { value: V; label: string; fill?: string; caption?: string }[]; value: V; onChange: (v: V) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {options.map((o) => <Option key={o.value} {...o} active={o.value === value} onPress={() => onChange(o.value)} />)}
    </View>
  );
}

function Option({ label, fill, caption, active, onPress }: { label: string; fill?: string; caption?: string; active: boolean; onPress: () => void }) {
  const { colors } = useKit();
  const ring = useAnimatedStyle(() => ({ borderColor: active ? colors.primary : colors.border, transform: [{ scale: withSpring(active ? 1 : 0.97) }] }));
  return (
    <PressScale onPress={onPress} style={{ flex: 1 }} accessibilityState={{ selected: active }}>
      <Animated.View style={[s.opt, { backgroundColor: colors.card }, ring]}>
        {fill !== undefined && (
          <View style={[s.dot, { backgroundColor: fill, borderColor: colors.border }]}>
            {fill === 'transparent' && <Text style={{ fontSize: 16 }}>🧑</Text>}
          </View>
        )}
        <Text style={{ color: colors.foreground, fontWeight: '800', fontSize: fill !== undefined ? 14 : 22 }}>{label}</Text>
        {!!caption && <Text style={{ color: colors.mutedForeground, fontSize: 11.5 }}>{caption}</Text>}
        {active && <View style={[s.check, { backgroundColor: colors.primary }]}><Icon name="check" size={11} stroke={3.5} /></View>}
      </Animated.View>
    </PressScale>
  );
}

const s = StyleSheet.create({
  opt: { borderRadius: 18, borderWidth: 2, paddingVertical: 14, alignItems: 'center', gap: 6 },
  dot: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  check: { position: 'absolute', top: 6, right: 6, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
