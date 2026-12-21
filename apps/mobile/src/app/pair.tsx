import { useEffect, useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';

import { Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { FloatingInput } from '@/components/ui/floating-input';
import { toast } from '@/components/ui/toast';
import { HELPER_PORT, helperPairCode, helperStatus, parsePairQr, PrinterError, TransportError } from '@/lib/helper';
import { useT } from '@/lib/i18n';
import { setState, type Pairing } from '@/lib/store';

const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

export default function Pair() {
  const t = useT();
  const router = useRouter();
  const [perm, ask] = useCameraPermissions();
  const [host, setHost] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [kb, setKb] = useState(false);
  const lock = useRef(false);
  const codeRef = useRef<{ focus: () => void } | null>(null);

  // While typing, the camera collapses so the fields + button sit right above the keyboard.
  useEffect(() => {
    const a = Keyboard.addListener('keyboardWillShow', () => setKb(true));
    const b = Keyboard.addListener('keyboardDidShow', () => setKb(true));
    const c = Keyboard.addListener('keyboardWillHide', () => setKb(false));
    const d = Keyboard.addListener('keyboardDidHide', () => setKb(false));
    return () => { a.remove(); b.remove(); c.remove(); d.remove(); };
  }, []);

  const fail = (e: unknown) => {
    const msg = String((e as Error)?.message ?? e);
    if (e instanceof PrinterError && msg === 'BAD_CODE') return toast.error(t.pairBadCode);
    if (msg === 'TIMEOUT') return toast.error(t.pairFail, { description: t.pairTimeout });
    toast.error(t.pairFail, { description: msg });
  };

  const tryPair = async (input: Pairing) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); Keyboard.dismiss();
    try {
      // Manual pairing: the 6-digit code shown on the PC is exchanged for the long-lived token.
      const p = /^\d{6}$/.test(input.token) ? await helperPairCode(input.host, input.token, input.port) : input;
      const st = await helperStatus(p, 4000);
      if (!st?.ok) throw new TransportError('UNAUTHORIZED');
      setState({ pairing: { ...p, printer: st.printer, helper_id: st.helper_id ?? p.helper_id } });
      toast.success(t.paired, { description: st.printer });
      router.replace('/printers'); // next: choose which Windows printer is the photo printer
    } catch (e) {
      fail(e);
      setTimeout(() => (lock.current = false), 1500);
    } finally { setBusy(false); }
  };

  const ready = IP_RE.test(host.trim()) && token.trim().length >= 6;
  const submit = () => { lock.current = false; tryPair({ host: host.trim(), port: HELPER_PORT, token: token.trim() }); };

  return (
    <Screen title={t.printerPairing}
      footer={<Button size="lg" block loading={busy} disabled={!ready} onPress={submit}>{t.connect}</Button>}>
      {!kb && <>
        <T bold>{t.scanQr}</T>
        <View style={{ height: 260, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
          {perm?.granted ? (
            <CameraView style={StyleSheet.absoluteFill} barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => { const p = parsePairQr(data); if (p) tryPair(p); }} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Button onPress={ask}>{t.allow}</Button></View>
          )}
        </View>
      </>}
      <T bold>{t.manual}</T>
      <T muted size="sm">{t.pairCodeHint}</T>
      <FloatingInput label={t.host} placeholder="192.168.1.10" keyboardType="numbers-and-punctuation" autoCorrect={false} autoCapitalize="none"
        returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => codeRef.current?.focus()}
        value={host} onChangeText={(v) => setHost(v.replace(/[^0-9.]/g, ''))} />
      <FloatingInput ref={codeRef as never} label={t.token} placeholder="123456" keyboardType="number-pad" autoCapitalize="none" autoCorrect={false}
        maxLength={64} returnKeyType="done" onSubmitEditing={() => ready && submit()}
        value={token} onChangeText={(v) => { setToken(v); if (/^\d{6}$/.test(v)) Keyboard.dismiss(); }} />
    </Screen>
  );
}
