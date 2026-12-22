import { grafana } from '@grafana/pages';

export const CUR_KEY = 'fi-planner-current';

/**
 * Read one user-storage key and say how the read went:
 * ok = a stored value, absent = storage answered and holds nothing, error = storage could not be read.
 * Callers must not write the key after an error, so defaults never replace a value that failed to load.
 */
export type Read = { status: 'ok' | 'absent' | 'error'; text: string | null };
const local = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function readStored(key: string, tries = 3): Promise<Read> {
  for (let i = 0; i < tries; i++) {
    try {
      const v = await grafana.userStorage.getItem(key);
      if (v != null) return { status: 'ok', text: String(v) };
      const l = local(key);
      return l != null ? { status: 'ok', text: l } : { status: 'absent', text: null };
    } catch { if (i < tries - 1) await sleep(1500); }
  }
  const l = local(key);
  return l != null ? { status: 'ok', text: l } : { status: 'error', text: null };
}

/** Parse a read; a value that does not parse counts as an error (keep it, do not overwrite). */
export function parseRead<T>(r: Read): { status: Read['status']; value: T | null } {
  if (r.status !== 'ok') return { status: r.status, value: null };
  try { return { status: 'ok', value: JSON.parse(r.text!) as T }; } catch { return { status: 'error', value: null }; }
}

export async function writeStored(key: string, text: string): Promise<boolean> {
  try { window.localStorage.setItem(key, text); } catch { /* opaque frame */ }
  try { await grafana.userStorage.setItem(key, text); return true; } catch { return false; }
}
