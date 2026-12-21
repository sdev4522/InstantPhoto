import { useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Canvas, Picture } from '@shopify/react-native-skia';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';

import { useKit } from '@/lib/kit';
import { photoPicture, type Photo } from '@/lib/render';
import { LOOKS, type LookId } from '@/lib/retouch';
import { PressScale } from './motion';

const TW = 70, TH = 90;
const ACCENT = '#E11D48';

/** iPhone-Photos-style filter strip: every look rendered live on the customer's own photo. */
export function LookPicker({ photo, value, labels, onChange }: { photo: Photo | null; value: LookId; labels: Record<LookId, string>; onChange: (v: LookId) => void }) {
  const ids: LookId[] = ['off', 'natural', 'bright', 'studio'];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 4 }}>
      {ids.map((id) => <Thumb key={id} id={id} photo={photo} label={labels[id]} active={id === value} onPress={() => onChange(id)} />)}
    </ScrollView>
  );
}

function Thumb({ id, photo, label, active, onPress }: { id: LookId; photo: Photo | null; label: string; active: boolean; onPress: () => void }) {
  const { colors } = useKit();
  const pic = useMemo(() => (photo ? photoPicture({ ...photo, look: id, smooth: LOOKS[id].smooth }, TW, TH) : null), [photo, id]);
  const ring = useAnimatedStyle(() => ({ borderColor: active ? ACCENT : 'transparent', transform: [{ scale: withSpring(active ? 1 : 0.94) }] }));
  return (
    <PressScale onPress={onPress} accessibilityState={{ selected: active }} accessibilityLabel={label} style={{ alignItems: 'center', gap: 6 }}>
      <Animated.View style={[{ borderWidth: 2.5, borderRadius: 14, padding: 2 }, ring]}>
        <View style={{ width: TW, height: TH, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.muted }}>
          {pic && <Canvas style={{ width: TW, height: TH }}><Picture picture={pic} /></Canvas>}
        </View>
      </Animated.View>
      <Text style={{ color: active ? colors.foreground : colors.mutedForeground, fontWeight: active ? '800' : '600', fontSize: 13 }}>{label}</Text>
    </PressScale>
  );
}
