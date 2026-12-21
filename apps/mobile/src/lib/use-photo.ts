import { useEffect, useMemo, useState } from 'react';
import type { SkImage } from '@shopify/react-native-skia';

import { loadImage, type Photo } from './render';
import { cropForFace } from './sheet';
import { useSession } from './store';

let cache: { key: string; src: SkImage; fg: SkImage | null } | null = null;

/** Decoded images are cached per customer; edit params are applied live. */
export function usePhoto(): Photo | null {
  const s = useSession((x) => x);
  const key = `${s.srcUri}|${s.fgUri}`;
  const [loaded, setLoaded] = useState(cache);
  const imgs = loaded?.key === key ? loaded : cache?.key === key ? cache : null;

  useEffect(() => {
    if (!s.srcUri || cache?.key === key) return;
    let live = true;
    (async () => {
      const src = await loadImage(s.srcUri!);
      const fg = s.fgUri ? await loadImage(s.fgUri).catch(() => null) : null;
      cache = { key, src, fg };
      if (live) setLoaded(cache);
    })();
    return () => { live = false; };
  }, [key, s.srcUri, s.fgUri]);

  return useMemo(() => {
    if (!imgs) return null;
    return {
      src: imgs.src, fg: imgs.fg,
      crop: cropForFace(imgs.src.width(), imgs.src.height(), s.face, 'passport_in', s.zoom),
      bg: s.bg, brightness: s.brightness, contrast: s.contrast, tone: s.tone, face: s.face, look: s.look, smooth: s.smooth,
    };
  }, [imgs, s.face, s.zoom, s.bg, s.brightness, s.contrast, s.tone, s.look, s.smooth]);
}

export function clearPhotoCache() { cache = null; }
