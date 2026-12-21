import { requireOptionalNativeModule } from 'expo-modules-core';

export interface Face { x: number; y: number; w: number; h: number }
interface Native {
  detectFaces(uri: string): Promise<{ width: number; height: number; faces: Face[] }>;
  /** Writes a PNG with transparent background (subject only) to cache, returns its file:// uri. */
  removeBackground(uri: string): Promise<string>;
}
/** null in Expo Go / web / iOS (Phase 2): callers fall back to centre crop + original background. */
export default requireOptionalNativeModule<Native>('TurantVision');
