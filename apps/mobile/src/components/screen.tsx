import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useKit } from '@/lib/kit';

/** One screen = one job: safe area, scroll, roomy padding for big counter taps. */
export function Screen({ children, scroll = true, footer }: { children: ReactNode; scroll?: boolean; footer?: ReactNode }) {
  const { colors } = useKit();
  const body = scroll ? (
    <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">{children}</ScrollView>
  ) : (
    <View style={[s.pad, { flex: 1 }]}>{children}</View>
  );
  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
      {body}
      {footer ? <View style={[s.footer, { borderColor: colors.border, backgroundColor: colors.background }]}>{footer}</View> : null}
    </SafeAreaView>
  );
}

export function T({ children, size = 'md', muted, bold, style }: { children: ReactNode; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl'; muted?: boolean; bold?: boolean; style?: TextStyle }) {
  const { colors, text } = useKit();
  return (
    <Text style={[text[size], { color: muted ? colors.mutedForeground : colors.foreground }, bold && { fontWeight: '700' }, style]}>
      {children}
    </Text>
  );
}

const s = StyleSheet.create({
  pad: { padding: 18, gap: 16 },
  footer: { padding: 16, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
