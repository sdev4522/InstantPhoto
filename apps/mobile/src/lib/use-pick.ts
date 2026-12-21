import { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';

import { toast } from '@/components/ui/toast';
import { useT } from './i18n';
import { preparePhoto, type PhotoHint } from './photo';

/** Shared by Home (gallery) and Camera (capture): run the on-device pipeline, surface hints, go to Edit. */
export function usePrepare() {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const hintText: Record<Exclude<PhotoHint, 'ok'>, string> = { noFace: t.noFace, tooClose: t.tooClose, tooFar: t.tooFar, lowLight: t.lowLight, manyFaces: t.manyFaces, shine: t.shine, blurry: t.blurry, smallPhoto: t.smallPhoto };

  const run = async (uri: string, replace = false) => {
    setBusy(true);
    try {
      const { hints, bgOk } = await preparePhoto(uri);
      hints.forEach((h) => h !== 'ok' && toast.warning(hintText[h]));
      if (!bgOk) toast.info(t.bgUnavailable);
      if (replace) router.replace('/edit');
      else router.push('/edit');
    } catch (e) {
      toast.error(String((e as Error).message));
    } finally { setBusy(false); }
  };

  const pickGallery = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (!r.canceled && r.assets[0]) await run(r.assets[0].uri);
  };
  return { busy, run, pickGallery };
}
