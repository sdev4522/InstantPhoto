import { useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { Canvas, Picture } from '@shopify/react-native-skia';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';

import { cropPicture, type Photo } from '@/lib/render';
import type { ManualCrop } from '@/lib/sheet';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** iPhone-style crop: the frame stays put, the photo moves under it (drag) and scales (pinch). */
export function CropEditor({ photo, value, onChange, frameW, frameH, margin = 28 }: {
  photo: Photo; value: ManualCrop; onChange: (v: ManualCrop) => void; frameW: number; frameH: number; margin?: number;
}) {
  const pic = useMemo(() => cropPicture(photo, frameW, frameH, margin), [photo, frameW, frameH, margin]);
  const start = useRef(value);
  const live = useRef(value);
  useEffect(() => { live.current = value; }, [value]);

  const pan = usePanGesture({
    runOnJS: true,
    maxPointers: 1,
    onBegin: () => { start.current = live.current; },
    onUpdate: (e) => {
      const s = start.current;
      // One finger-px = (crop width / frameW) source px = 1/(frameW·zoom) of the auto crop width.
      onChange({ ...live.current, dx: clamp(s.dx - e.translationX / (frameW * s.zoom), -1, 1), dy: clamp(s.dy - e.translationY / (frameH * s.zoom), -1, 1) });
    },
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onBegin: () => { start.current = live.current; },
    onUpdate: (e) => { onChange({ ...live.current, zoom: clamp(start.current.zoom * e.scale, 0.6, 2.5) }); },
  });
  const both = useSimultaneousGestures(pan, pinch);

  return (
    <GestureDetector gesture={both}>
      <View style={{ width: frameW + 2 * margin, height: frameH + 2 * margin, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' }}>
        <Canvas style={{ width: frameW + 2 * margin, height: frameH + 2 * margin }}><Picture picture={pic} /></Canvas>
      </View>
    </GestureDetector>
  );
}
