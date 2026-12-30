import { Capacitor, registerPlugin } from '@capacitor/core';
import { isAppleTouch } from './pwa/install-prompt';

const SaveFile = registerPlugin<{ save(o: { name: string; data: string }): Promise<{ folder: string }> }>('SaveFile');

/** Characters that some phones and computers don't allow in file names. */
const safeName = (name: string) => name.replace(/[\\/:*?"<>|\n]+/g, ' ').replace(/\s+/g, ' ').trim();

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Save a file for the reader. In the Android app, returns the folder it went to, since nothing else shows it. */
export async function saveFile(name: string, blob: Blob): Promise<string | null> {
  if (Capacitor.isNativePlatform()) return (await SaveFile.save({ name: safeName(name), data: await toBase64(blob) })).folder;
  // A home screen app on an iPhone has nowhere to download to, but its share menu can save, send or open a file.
  if (isAppleTouch() && navigator.canShare) {
    const file = new File([blob], safeName(name), { type: blob.type || 'application/octet-stream' });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return null;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return null; // closed without choosing
        // Took too long to prepare, so the tap no longer counts: download instead.
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName(name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return null;
}
