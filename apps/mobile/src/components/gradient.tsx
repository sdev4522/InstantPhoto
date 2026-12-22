import { StyleSheet } from 'react-native';
import { Canvas, Circle, LinearGradient, RadialGradient, Rect, vec } from '@shopify/react-native-skia';
import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

export const BRAND = { from: '#FF3D6E', mid: '#E11D48', to: '#FF8A3D' };

/** Rich hero fill: diagonal brand gradient + soft glow orbs (Dribbble-style depth). Sized to its parent. */
export function GradientFill({ colors = [BRAND.from, BRAND.mid, BRAND.to], glow = true, style }: { colors?: string[]; glow?: boolean; style?: StyleProp<ViewStyle> }) {
  const [s, setS] = useState({ w: 0, h: 0 });
  return (
    <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none" onLayout={(e) => setS({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {s.w > 0 && (
        <Canvas style={{ width: s.w, height: s.h }}>
          <Rect x={0} y={0} width={s.w} height={s.h}>
            <LinearGradient start={vec(0, 0)} end={vec(s.w, s.h)} colors={colors} />
          </Rect>
          {glow && (
            <>
              <Circle cx={s.w * 0.85} cy={s.h * 0.1} r={s.h * 0.9}>
                <RadialGradient c={vec(s.w * 0.85, s.h * 0.1)} r={s.h * 0.9} colors={['rgba(255,255,255,0.35)', 'rgba(255,255,255,0)']} />
              </Circle>
              <Circle cx={s.w * 0.05} cy={s.h * 1.05} r={s.h * 0.7}>
                <RadialGradient c={vec(s.w * 0.05, s.h * 1.05)} r={s.h * 0.7} colors={['rgba(80,0,40,0.45)', 'rgba(80,0,40,0)']} />
              </Circle>
            </>
          )}
        </Canvas>
      )}
    </View>
  );
}
