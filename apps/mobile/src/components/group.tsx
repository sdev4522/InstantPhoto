import { Children, Fragment, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { alpha, useKit } from '@/lib/kit';
import { Icon, type IconName } from './icons';
import { PressScale } from './motion';

/** iOS-style grouped list: rounded card, hairline separators inset past the icon. */
export function Group({ title, children, footer }: { title?: string; children: ReactNode; footer?: string }) {
  const { colors } = useKit();
  const items = Children.toArray(children).filter(Boolean);
  return (
    <View style={{ gap: 8 }}>
      {!!title && <Text style={[s.title, { color: colors.mutedForeground }]}>{title}</Text>}
      <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {items.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && <View style={[s.sep, { backgroundColor: colors.border }]} />}
            {c}
          </Fragment>
        ))}
      </View>
      {!!footer && <Text style={{ color: colors.mutedForeground, fontSize: 12.5, paddingHorizontal: 6 }}>{footer}</Text>}
    </View>
  );
}

export function Row({ icon, tint = '#E11D48', title, subtitle, value, right, chevron, danger, onPress }: {
  icon?: IconName; tint?: string; title: string; subtitle?: string; value?: string; right?: ReactNode; chevron?: boolean; danger?: boolean; onPress?: () => void;
}) {
  const { colors } = useKit();
  const body = (
    <View style={s.row}>
      {icon && <View style={[s.icon, { backgroundColor: alpha(tint, 0.15) }]}><Icon name={icon} size={18} color={tint} /></View>}
      <View style={{ flex: 1 }}>
        <Text maxFontSizeMultiplier={1.35} numberOfLines={2} style={{ color: danger ? colors.danger : colors.foreground, fontSize: 16, fontWeight: '600' }}>{title}</Text>
        {!!subtitle && <Text style={{ color: colors.mutedForeground, fontSize: 13, marginTop: 1 }}>{subtitle}</Text>}
      </View>
      {!!value && <Text style={{ color: colors.mutedForeground, fontSize: 15, flexShrink: 1, maxWidth: '55%', textAlign: 'right' }} numberOfLines={1}>{value}</Text>}
      {right}
      {chevron && <Icon name="chevron" size={18} color={colors.mutedForeground} />}
    </View>
  );
  return onPress ? <PressScale scaleTo={0.985} onPress={onPress}>{body}</PressScale> : body;
}

const s = StyleSheet.create({
  title: { fontSize: 12.5, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', paddingHorizontal: 6 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 58, paddingVertical: 10 },
  icon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: 60 },
});
