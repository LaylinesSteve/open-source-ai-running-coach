import type { GymSyncResponse, OsApiError } from '@/lib/os-types';
import { gymErrorText } from './Connections';

/** Browser helpers that the OS page and the connect page share. */

const IMPORT_MAX_CALLS = 20;
const IMPORT_PAUSE_MS = 1500;
const LOCK_WAIT_MS = 5000;
const LOCK_MAX_TRIES = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function postJson<T>(url: string, body: unknown): Promise<{ status: number; ok: boolean; data: (T & Partial<OsApiError>) | null }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    // The connect page has the no-referrer policy. This value makes sure that the app's own routes get the Origin header.
    referrerPolicy: 'same-origin',
  });
  const data = (await res.json().catch(() => null)) as (T & Partial<OsApiError>) | null;
  return { status: res.status, ok: res.ok, data };
}

/**
 * The gym history import: full sync calls in sequence until the import is done, StreamFit asks for a pause,
 * or the call limit. Progress is saved on the server, so a later run continues.
 * `message` is the last line for the reader. null when isAlive() gives false (the reader left the page).
 */
export async function runGymImport(
  today: string,
  onProgress: (text: string) => void,
  isAlive: () => boolean
): Promise<{ message: string; done: boolean } | null> {
  let calls = 0;
  let lockTries = 0;
  let message = '';
  let done = false;
  try {
    while (calls < IMPORT_MAX_CALLS) {
      const { status: code, ok, data } = await postJson<GymSyncResponse>('/api/os/gym/sync', { today });
      if (!isAlive()) return null;
      if (code === 409 && data?.code === 'locked') {
        lockTries += 1;
        if (lockTries > LOCK_MAX_TRIES) {
          message = 'Another sync is still running. Try again in a few minutes.';
          break;
        }
        onProgress('Another sync is running. Waiting…');
        await sleep(LOCK_WAIT_MS);
        continue;
      }
      if (!ok || !data) {
        message = code === 429 ? data?.error || 'Too many syncs this hour. Try again later.' : gymErrorText(data?.code, data?.error || '');
        break;
      }
      calls += 1;
      const classes = data.totalCount ? `${data.stored} of ${data.totalCount} classes` : `${data.stored} ${data.stored === 1 ? 'class' : 'classes'}`;
      const progress = `${classes} · ${data.pendingDetails} ${data.pendingDetails === 1 ? 'workout' : 'workouts'} left`;
      if (data.done) {
        message = `All caught up: ${data.stored} ${data.stored === 1 ? 'class' : 'classes'} imported.`;
        done = true;
        break;
      }
      if (data.warning) {
        // The gym server asked for a pause. Progress is saved, so the next press continues.
        message = `${progress}. Paused: ${data.warning} Press Import gym history again in a few minutes.`;
        break;
      }
      if (calls >= IMPORT_MAX_CALLS) {
        message = `${progress}. Press Import gym history again to continue.`;
        break;
      }
      onProgress(progress);
      await sleep(IMPORT_PAUSE_MS);
    }
  } catch {
    message = 'The import stopped. Check your connection, then press Import gym history again.';
  }
  if (!isAlive()) return null;
  return { message, done };
}
