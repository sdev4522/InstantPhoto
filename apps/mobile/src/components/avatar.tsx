import { Text, View } from 'react-native';

import { GradientFill } from './gradient';

export function initials(name: string, fallback = '?') {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return p.length ? (p[0][0] + (p[1]?.[0] ?? '')).toUpperCase() : fallback;
}

export function Avatar({ name, size = 56 }: { name: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <GradientFill glow={false} />
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.38 }}>{initials(name, '👤')}</Text>
    </View>
  );
}
