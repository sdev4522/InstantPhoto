import { useEffect } from 'react';
import { Linking, Platform, View } from 'react-native';
import Constants from 'expo-constants';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Toaster } from '@/components/ui/toast';
import { cmpVersion, refreshConfig, refreshMe } from '@/lib/api';
import { T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { AppTheme } from '@/lib/kit-theme';
import { restorePurchases } from '@/lib/billing';
import { registerPush } from '@/lib/push';
import { useStore } from '@/lib/store';

SplashScreen.preventAutoHideAsync();

// iOS: set expo.extra.iosAppStoreId in app.json once the App Store listing exists.
const IOS_ID = Constants.expoConfig?.extra?.iosAppStoreId as string | undefined;
const STORE_URL = Platform.OS === 'ios'
  ? (IOS_ID ? `itms-apps://apps.apple.com/app/id${IOS_ID}` : 'itms-apps://apps.apple.com/')
  : 'market://details?id=in.turantphoto.app';

/** Console → Config → "Min app version": older builds stop here (e.g. after a breaking API or billing change). */
function UpdateRequired() {
  const t = useT();
  const { colors } = useKit();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14, backgroundColor: colors.background }}>
      <T size="xxl">⬆️</T>
      <T size="xl" bold style={{ textAlign: 'center' }}>{t.updateTitle}</T>
      <T muted style={{ textAlign: 'center' }}>{t.updateSub}</T>
      <Button size="lg" block onPress={() => Linking.openURL(STORE_URL).catch(() => Linking.openURL('https://play.google.com/store/apps/details?id=in.turantphoto.app'))}>{t.updateNow}</Button>
    </View>
  );
}

function Gate() {
  const minVersion = useStore((s) => s.config.min_app_version);
  const token = useStore((s) => s.token);
  const seg = useSegments();
  const router = useRouter();

  useEffect(() => {
    SplashScreen.hideAsync();
    refreshConfig();
    refreshMe();
  }, []);

  useEffect(() => { if (token) { registerPush(); restorePurchases(); } }, [token]);

  useEffect(() => {
    const inLogin = seg[0] === 'login';
    if (!token && !inLogin) router.replace('/login');
    else if (token && inLogin) router.replace('/');
  }, [token, seg, router]);

  if (minVersion && cmpVersion(Constants.expoConfig?.version, minVersion) < 0) return <UpdateRequired />;

  return (
    <Stack screenOptions={{ headerShown: false, animation: 'ios_from_right', fullScreenGestureEnabled: false }}>
      {/* Swipe-back is edge-only (fullScreenGestureEnabled false), so sliders/crop in the middle never trigger it. */}
      <Stack.Screen name="plans" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: true }} />
      <Stack.Screen name="camera" options={{ animation: 'fade' }} />
      <Stack.Screen name="login" options={{ animation: 'fade' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppTheme>
        <Gate />
        <Toaster position="top" safeArea />
      </AppTheme>
    </GestureHandlerRootView>
  );
}
