import type { ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeIn, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useKit } from '@/lib/kit';
import { Icon } from './icons';
import { PressScale } from './motion';

export const MAX_W = 560;

/** Round icon button used in headers and toolbars. */
export function IconButton({ name, onPress, tone = 'card', label }: { name: Parameters<typeof Icon>[0]['name']; onPress: () => void; tone?: 'card' | 'glass'; label: string }) {
  const { colors } = useKit();
  const glass = tone === 'glass';
  return (
    <PressScale onPress={onPress} accessibilityLabel={label} hitSlop={8}
      style={[s.iconBtn, { backgroundColor: glass ? 'rgba(0,0,0,0.35)' : colors.card, borderColor: glass ? 'rgba(255,255,255,0.18)' : colors.border }]}>
      <Icon name={name} size={20} color={glass ? '#fff' : colors.foreground} />
    </PressScale>
  );
}

function StepBar({ n, of }: { n: number; of: number }) {
  const { colors } = useKit();
  return (
    <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 20, paddingBottom: 10 }}>
      {Array.from({ length: of }, (_, i) => <Seg key={i} on={i < n} color={colors.primary} off={colors.muted} />)}
    </View>
  );
}
function Seg({ on, color, off }: { on: boolean; color: string; off: string }) {
  const a = useAnimatedStyle(() => ({ width: withTiming(on ? '100%' : '0%', { duration: 450 }) }));
  return (
    <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: off, overflow: 'hidden' }}>
      <Animated.View style={[{ height: 4, backgroundColor: color, borderRadius: 2 }, a]} />
    </View>
  );
}

/**
 * Every screen: our own header (native iOS 26 header is translucent and overlapped content),
 * safe areas on both edges, centred max-width column for tablets, sticky footer for the primary action.
 */
export function Screen({ children, title, subtitle, back = true, right, step, footer, scroll = true, header = true }: {
  children: ReactNode; title?: string; subtitle?: string; back?: boolean; right?: ReactNode;
  step?: { n: number; of: number }; footer?: ReactNode; scroll?: boolean; header?: boolean;
}) {
  const { colors } = useKit();
  const router = useRouter();
  const ins = useSafeAreaInsets();
  const col = { width: '100%' as const, maxWidth: MAX_W, alignSelf: 'center' as const };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {header && (
        <View style={{ paddingTop: ins.top + 6, backgroundColor: colors.background }}>
          <View style={[s.head, col]}>
            {/* Always a way back: pop if there is history, else go Home (e.g. after a router.replace). */}
            {back ? <IconButton name="back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /> : null}
            <View style={{ flex: 1 }}>
              {!!title && <Animated.Text entering={FadeIn.duration(250)} numberOfLines={1} style={[s.title, { color: colors.foreground }]}>{title}</Animated.Text>}
              {!!subtitle && <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 13 }}>{subtitle}</Text>}
            </View>
            {right}
          </View>
          {step && <View style={col}><StepBar {...step} /></View>}
        </View>
      )}
      {/* Keyboard: content + footer move above it; drag or tap on empty space hides it. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {scroll ? (
        <ScrollView contentContainerStyle={[s.pad, col, { paddingTop: header ? 8 : ins.top + 12 }]} keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'} showsVerticalScrollIndicator={false}>
          <Pressable onPress={Keyboard.dismiss} accessible={false} style={{ gap: 14 }}>{children}</Pressable>
        </ScrollView>
      ) : (
        <Pressable onPress={Keyboard.dismiss} accessible={false} style={[s.pad, col, { flex: 1, paddingTop: header ? 8 : ins.top + 12 }]}>{children}</Pressable>
      )}
      {footer ? (
        <View style={[s.footer, { paddingBottom: ins.bottom + 12, borderColor: colors.border, backgroundColor: colors.background }]}>
          <View style={[col, { gap: 10 }]}>{footer}</View>
        </View>
      ) : <View style={{ height: ins.bottom }} />}
      </KeyboardAvoidingView>
    </View>
  );
}

export function T({ children, size = 'md', muted, bold, style, color }: { children: ReactNode; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl'; muted?: boolean; bold?: boolean; style?: TextStyle; color?: string }) {
  const { colors, text } = useKit();
  return (
    // Respect large system fonts (common on budget phones) but cap so fixed layouts never break.
    <Text maxFontSizeMultiplier={1.35} style={[text[size], { color: color ?? (muted ? colors.mutedForeground : colors.foreground) }, bold && { fontWeight: '700' }, style]}>
      {children}
    </Text>
  );
}

/** Small uppercase section label. */
export function Label({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const { colors } = useKit();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
      <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 12.5, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' }}>{children}</Text>
      {right}
    </View>
  );
}

/** Surface card with consistent radius/border — the bento building block. */
export function Tile({ children, style, onPress }: { children: ReactNode; style?: object; onPress?: () => void }) {
  const { colors } = useKit();
  const base = [s.tile, { backgroundColor: colors.card, borderColor: colors.border }, style];
  return onPress ? <PressScale onPress={onPress} style={base}>{children}</PressScale> : <View style={base}>{children}</View>;
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 10, minHeight: 52 },
  title: { fontSize: 24, fontWeight: '800', letterSpacing: -0.5 },
  iconBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  pad: { paddingHorizontal: 20, paddingBottom: 24, gap: 14 },
  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  tile: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, padding: 18, overflow: 'hidden' },
});
