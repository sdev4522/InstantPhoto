import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PressScale } from '@/components/motion';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import { useRouter } from 'expo-router';
import Svg, { Defs, Ellipse, Mask, Rect } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useT } from '@/lib/i18n';
import { usePrepare } from '@/lib/use-pick';

export default function Camera() {
  const t = useT();
  const router = useRouter();
  const cam = useRef<CameraView>(null);
  const [perm, ask] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTip((i) => i + 1), 3500);
    return () => clearInterval(id);
  }, []);
  const { busy, run } = usePrepare();

  if (!perm) return null;
  if (!perm.granted)
    return (
      <Screen title={t.camPermission}>
        <T size="lg" bold>{t.camPermission}</T>
        <Button size="lg" onPress={ask}>{t.allow}</Button>
      </Screen>
    );

  const shoot = async () => {
    const p = await cam.current?.takePictureAsync({ quality: 0.95, skipProcessing: false });
    if (p?.uri) await run(p.uri, true);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView ref={cam} style={StyleSheet.absoluteFill} facing={facing} />
      {/* Face guide: oval sized for a 35×45 passport head (≈75% height). */}
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 160" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <Mask id="m"><Rect width="100" height="160" fill="#fff" /><Ellipse cx="50" cy="68" rx="24" ry="32" fill="#000" /></Mask>
        </Defs>
        <Rect width="100" height="160" fill="rgba(0,0,0,0.5)" mask="url(#m)" />
        <Ellipse cx="50" cy="68" rx="24" ry="32" stroke="#fff" strokeWidth="0.6" strokeDasharray="2 1.5" fill="none" />
      </Svg>
      <SafeAreaView style={{ flex: 1, justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 12 }}>
          <IconButton tone="glass" name="close" label="Close" onPress={() => router.back()} />
          <IconButton tone="glass" name="flip" label="Flip" onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))} />
        </View>
        <View style={{ alignItems: 'center', gap: 18, paddingBottom: 28 }}>
          <T style={{ color: '#fff', fontWeight: '700' }}>{t.faceHint}</T>
          <View style={{ backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, marginTop: -8 }}>
            <T size="sm" style={{ color: '#fff' }}>{t.camTips[tip % t.camTips.length]}</T>
          </View>
          <PressScale scaleTo={0.9} onPress={shoot} disabled={busy} accessibilityLabel={t.takePhoto} style={s.shutter}>
            {busy ? <Spinner color="#000" /> : <View style={s.inner} />}
          </PressScale>
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  shutter: { width: 84, height: 84, borderRadius: 42, borderWidth: 5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  inner: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#fff' },
});
