import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';

import { Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { FloatingInput } from '@/components/ui/floating-input';
import { OtpInput } from '@/components/ui/otp-input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { toast } from '@/components/ui/toast';
import { sendOtp, stubMode, verifyOtp } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { setState, useStore, type Lang } from '@/lib/store';

export default function Login() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const [mobile, setMobile] = useState('');
  const [step, setStep] = useState<'mobile' | 'otp'>('mobile');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  const send = async () => {
    if (!/^[6-9]\d{9}$/.test(mobile)) return setErr(t.wrongMobile);
    setErr(undefined); setBusy(true);
    try { await sendOtp(mobile); setStep('otp'); toast.success(t.otpSent(mobile)); }
    catch (e) { toast.error(String((e as Error).message)); }
    finally { setBusy(false); }
  };
  const verify = async (code: string) => {
    setBusy(true);
    try { await verifyOtp(mobile, code); }
    catch (e) { setErr(String((e as Error).message)); }
    finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 22 }}>
          <SegmentedControl options={[{ value: 'hi', label: 'हिंदी' }, { value: 'en', label: 'English' }]} value={lang} onValueChange={(v) => setState({ lang: v as Lang })} />
          <T size="xxl" bold>{t.appName}</T>
          <T muted>{t.privacy}</T>
          {step === 'mobile' ? (
            <>
              <FloatingInput label={t.mobile} prefix="+91" keyboardType="number-pad" maxLength={10} value={mobile} onChangeText={setMobile} error={err} size="lg" autoFocus />
              <Button size="lg" block loading={busy} onPress={send}>{t.sendOtp}</Button>
            </>
          ) : (
            <>
              <T size="lg" bold>{t.enterOtp}</T>
              <OtpInput length={6} autoFocus onComplete={verify} error={!!err} errorText={err} helperText={stubMode ? t.devOtp : t.otpSent(mobile)} />
              <Button variant="ghost" onPress={() => setStep('mobile')} disabled={busy}>← {t.mobile}</Button>
            </>
          )}
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
