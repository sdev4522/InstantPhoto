import { useRouter } from 'expo-router';

import { Group, Row } from '@/components/group';
import { Enter } from '@/components/motion';
import { Screen, T } from '@/components/screen';
import { useT } from '@/lib/i18n';
import { PAPERS } from '@/lib/sheet';
import { useStore } from '@/lib/store';

const TINT = { done: '#10B981', failed: '#EF4444', printing: '#F59E0B', queued: '#F59E0B', rendering: '#F59E0B', sending: '#F59E0B', held: '#F97316', unknown: '#F97316' } as const;

export default function History() {
  const t = useT();
  const router = useRouter();
  const jobs = useStore((s) => s.jobs);
  return (
    <Screen title={t.history}>
      {!jobs.length && <T muted>—</T>}
      {!!jobs.length && (
        <Enter i={0}>
          <Group>
            {jobs.slice(0, 60).map((j) => (
              <Row key={j.id} icon={j.status === 'failed' ? 'close' : j.status === 'done' ? 'check' : 'refresh'} tint={TINT[j.status]}
                title={`${j.count} × 35×45 · ${PAPERS[j.paper].label}`}
                subtitle={`${new Date(j.at).toLocaleString()}${j.error ? ' · ' + (t.perr[j.error] ?? j.error) : ''}`}
                value={`${j.sheets} ${t.sheetsWord}`}
                onPress={j.pdf && j.kind !== 'test' ? () => router.push({ pathname: '/print', params: { job: j.id } }) : undefined} />
            ))}
          </Group>
        </Enter>
      )}
    </Screen>
  );
}
