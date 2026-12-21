import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';

import { Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { FloatingInput } from '@/components/ui/floating-input';
import { toast } from '@/components/ui/toast';
import { HELPER_PORT, helperStatus, parsePairQr } from '@/lib/helper';
import { useT } from '@/lib/i18n';
import { setState, type Pairing } from '@/lib/store';

export default function Pair() {
  const t = useT();
  const router = useRouter();
  const [perm, ask] = useCameraPermissions();
  const [host, setHost] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const tryPair = async (p: Pairing) => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    const st = await helperStatus(p, 4000);
    setBusy(false);
    if (st?.ok) {
      setState({ pairing: { ...p, printer: st.printer } });
      toast.success(t.paired, { description: st.printer });
      router.back();
    } else {
      toast.error(t.pairFail);
      setTimeout(() => (lock.current = false), 1500);
    }
  };

  return (
    <Screen title={t.printerPairing}>
      <T bold>{t.scanQr}</T>
      <View style={{ height: 280, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
        {perm?.granted ? (
          <CameraView style={StyleSheet.absoluteFill} barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => { const p = parsePairQr(data); if (p) tryPair(p); }} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Button onPress={ask}>{t.allow}</Button></View>
        )}
      </View>
      <T bold>{t.manual}</T>
      <FloatingInput label={t.host} placeholder="192.168.1.10" keyboardType="decimal-pad" value={host} onChangeText={setHost} />
      <FloatingInput label={t.token} autoCapitalize="none" value={token} onChangeText={setToken} />
      <Button size="lg" block loading={busy} disabled={!host || !token}
        onPress={() => { lock.current = false; tryPair({ host: host.trim(), port: HELPER_PORT, token: token.trim() }); }}>
        {t.save}
      </Button>
    </Screen>
  );
}
