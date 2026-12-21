import { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Toaster } from '@/components/ui/toast';
import { refreshConfig, refreshMe } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { AppTheme } from '@/lib/kit-theme';
import { useStore } from '@/lib/store';

SplashScreen.preventAutoHideAsync();

function Gate() {
  const token = useStore((s) => s.token);
  const seg = useSegments();
  const router = useRouter();
  const t = useT();

  useEffect(() => {
    SplashScreen.hideAsync();
    refreshConfig();
    refreshMe();
  }, []);

  useEffect(() => {
    const inLogin = seg[0] === 'login';
    if (!token && !inLogin) router.replace('/login');
    else if (token && inLogin) router.replace('/');
  }, [token, seg, router]);

  return (
    <Stack screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="index" options={{ title: t.appName }} />
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="camera" options={{ headerShown: false }} />
      <Stack.Screen name="edit" options={{ title: t.edit }} />
      <Stack.Screen name="sheet" options={{ title: t.howMany }} />
      <Stack.Screen name="print" options={{ title: t.print, headerBackVisible: false }} />
      <Stack.Screen name="settings" options={{ title: t.settings }} />
      <Stack.Screen name="pair" options={{ title: t.printerPairing }} />
      <Stack.Screen name="plans" options={{ title: t.plans, presentation: 'modal' }} />
      <Stack.Screen name="referral" options={{ title: t.referral }} />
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
