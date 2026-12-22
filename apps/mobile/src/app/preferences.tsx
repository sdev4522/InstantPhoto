import { View } from 'react-native';

import { Group, Row } from '@/components/group';
import { Enter } from '@/components/motion';
import { Screen, T } from '@/components/screen';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Switch } from '@/components/ui/switch';
import { useT } from '@/lib/i18n';
import { COUNTS, PAPERS, type PaperId } from '@/lib/sheet';
import { setState, useStore, type Bg, type Persisted } from '@/lib/store';

/** Preferences one tap below Settings: print defaults, editing, app look & privacy. */
export default function Preferences() {
  const t = useT();
  const prefs = useStore((s) => s.prefs);
  const defaults = useStore((s) => s.defaults);
  const pref = <K extends keyof Persisted['prefs']>(k: K, v: Persisted['prefs'][K]) => setState((s) => ({ prefs: { ...s.prefs, [k]: v } }));
  const def = (patch: Partial<Persisted['defaults']>) => setState((s) => ({ defaults: { ...s.defaults, ...patch } }));

  const field = (label: string, control: React.ReactNode) => (
    <View style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 8 }}>
      <T size="sm" muted>{label}</T>
      {control}
    </View>
  );

  return (
    <Screen title={t.preferences}>
      <Enter i={0}>
        <Group title={t.printDefaults} footer={t.printDefaultsHint}>
          {field(t.defaultPaper, <SegmentedControl value={defaults.paper} onValueChange={(v) => def({ paper: v as PaperId })}
            options={(Object.keys(PAPERS) as PaperId[]).map((p) => ({ value: p, label: PAPERS[p].label }))} />)}
          {field(t.defaultCount, <SegmentedControl value={String(defaults.count)} onValueChange={(v) => def({ count: Number(v) })}
            options={COUNTS.map((c) => ({ value: String(c), label: String(c) }))} />)}
        </Group>
      </Enter>

      <Enter i={1}>
        <Group title={t.photoSection}>
          {field(t.defaultLook, <SegmentedControl value={prefs.look} onValueChange={(v) => pref('look', v as Persisted['prefs']['look'])}
            options={[{ value: 'normal', label: t.lookNormal }, { value: 'studio', label: t.lookStudio }, { value: 'bright', label: t.lookBright }]} />)}
          {field(t.defaultBg, <SegmentedControl value={defaults.bg} onValueChange={(v) => def({ bg: v as Bg })}
            options={[{ value: 'white', label: t.white }, { value: 'blue', label: t.blue }, { value: 'normal', label: t.normal }]} />)}
          <Row icon="sparkles" tint="#F59E0B" title={t.autoFixPref} subtitle={t.autoFixPrefSub} right={<Switch value={prefs.autoFix} onValueChange={(v) => pref('autoFix', v)} />} />
        </Group>
      </Enter>

      <Enter i={2}>
        <Group title={t.appSection}>
          {field(t.theme, <SegmentedControl value={prefs.theme} onValueChange={(v) => pref('theme', v as Persisted['prefs']['theme'])}
            options={[{ value: 'system', label: t.themeSystem }, { value: 'light', label: t.themeLight }, { value: 'dark', label: t.themeDark }]} />)}
          <Row icon="bolt" tint="#0EA5E9" title={t.haptics} right={<Switch value={prefs.haptics} onValueChange={(v) => pref('haptics', v)} />} />
        </Group>
      </Enter>

      <Enter i={3}>
        <Group title={t.privacyTitle} footer={t.privacy}>
          <Row icon="shield" tint="#10B981" title={t.autoDelete} right={<Switch value={prefs.autoDelete} onValueChange={(v) => pref('autoDelete', v)} />} />
        </Group>
      </Enter>
    </Screen>
  );
}
