import { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Toaster } from '@/components/ui/toast';
import { refreshConfig, refreshMe } from '@/lib/api';
import { AppTheme } from '@/lib/kit-theme';
import { useStore } from '@/lib/store';

SplashScreen.preventAutoHideAsync();

function Gate() {
  const token = useStore((s) => s.token);
  const seg = useSegments();
  const router = useRouter();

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
    <Stack screenOptions={{ headerShown: false, animation: 'ios_from_right', fullScreenGestureEnabled: false }}>
      {/* Sliders live here: horizontal drags must never trigger swipe-back. Back button still works. */}
      <Stack.Screen name="edit" options={{ gestureEnabled: false }} />
      <Stack.Screen name="calibration" options={{ gestureEnabled: false }} />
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
