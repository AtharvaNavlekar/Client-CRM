import { useSyncExternalStore, useCallback } from 'react';

export const SLASH_SHORTCUT_STORAGE_KEY = 'dialpulse_slash_shortcut_enabled';
const SLASH_SHORTCUT_SYNC_EVENT = 'dialpulse:slash-shortcut-changed';

export function readSlashShortcutEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(SLASH_SHORTCUT_STORAGE_KEY);
    return saved === null ? true : saved !== 'false';
  } catch {
    return true;
  }
}

function subscribeSlashShortcut(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback();
  window.addEventListener(SLASH_SHORTCUT_SYNC_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SLASH_SHORTCUT_SYNC_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

export function useSlashShortcutPreference() {
  const slashShortcutEnabled = useSyncExternalStore(
    subscribeSlashShortcut,
    readSlashShortcutEnabled,
    () => true
  );

  const toggleSlashShortcut = useCallback(() => {
    const next = !readSlashShortcutEnabled();
    try {
      window.localStorage.setItem(SLASH_SHORTCUT_STORAGE_KEY, next ? 'true' : 'false');
    } catch {
      // Ignore storage restrictions
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<boolean>(SLASH_SHORTCUT_SYNC_EVENT, { detail: next }));
    }
  }, []);

  return { slashShortcutEnabled, toggleSlashShortcut };
}
