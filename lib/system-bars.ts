import { Capacitor, registerPlugin } from '@capacitor/core';

const SystemBars = registerPlugin<{ set(options: { color: string; dark: boolean }): Promise<void> }>('SystemBars');

/** Match Android's status and navigation bars to the page. Call after the theme class has changed. */
export function matchSystemBars(dark: boolean): void {
  if (!Capacitor.isNativePlatform()) return;
  const color = getComputedStyle(document.documentElement).getPropertyValue('--paper-raised').trim();
  SystemBars.set({ color, dark }).catch((err) => console.warn('[system-bars]', err));
}
