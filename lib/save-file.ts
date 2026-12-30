import { Capacitor, registerPlugin } from '@capacitor/core';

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
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName(name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return null;
}
