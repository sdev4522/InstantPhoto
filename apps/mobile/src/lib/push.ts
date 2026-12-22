// Push notifications (Console → Broadcast) via the Expo push service.
// Asked once after login, never at first launch; silently skipped on emulators and builds without an EAS project id.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { pushToken } from './api';
import { getState } from './store';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

let done = false;
export async function registerPush() {
  if (done || !getState().token || !Device.isDevice) return;
  done = true;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', { name: 'TurantPhoto', importance: AndroidImportance.DEFAULT, lightColor: '#E11D48' });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status === 'undetermined') status = (await Notifications.requestPermissionsAsync()).status;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (status !== 'granted' || !projectId) { await pushToken(null); return; }
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await pushToken(data);
  } catch { done = false; /* retry next launch */ }
}
