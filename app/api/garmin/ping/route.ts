import { after, NextResponse } from 'next/server';
import { mergeRuns } from '@/lib/form-record';
import type { RunForm } from '@/lib/form-trends';
import { analyzeFit, fitFilesIn } from '@/lib/garmin-fit';
import {
  downloadGarminActivityFile,
  garminAccessToken,
  garminConfigured,
  isGarminCallbackUrl,
} from '@/lib/garmin-oauth';
import { deleteGarminUserRecord, getFormRecord, getGarminUserRecord, setFormRecord } from '@/lib/store';

export const maxDuration = 60;

/** Files one ping can name. Garmin sends more pings for more files. */
const MAX_FILES_PER_PING = 100;

type ActivityFile = { userId?: unknown; callbackURL?: unknown; fileType?: unknown; activityType?: unknown };
type Ping = { activityFiles?: ActivityFile[]; deregistrations?: { userId?: unknown }[] };

/** Download and analyze one user's files, then save the runs to their record. */
async function addFiles(userId: string, files: ActivityFile[]): Promise<void> {
  const recordId = await getGarminUserRecord(userId);
  const record = recordId ? await getFormRecord(recordId) : null;
  if (!record?.garmin || record.garmin.userId !== userId) return;

  const { token, updated } = await garminAccessToken(record.garmin);
  const runs: RunForm[] = [];
  for (const file of files) {
    try {
      const bytes = await downloadGarminActivityFile(file.callbackURL as string, token);
      for (const fit of fitFilesIn(bytes)) {
        const run = await analyzeFit(fit);
        if (run) runs.push(run);
      }
    } catch (e) {
      console.error('Garmin activity file failed:', e instanceof Error ? e.message : 'unknown error');
    }
  }

  // Read again just before saving, so an upload made meanwhile isn't lost.
  const latest = (await getFormRecord(record.id)) ?? record;
  await setFormRecord({
    ...latest,
    ...(updated ? { garmin: updated } : {}),
    runs: mergeRuns(latest.runs, runs),
    updatedAt: runs.length ? new Date().toISOString() : latest.updatedAt,
  });
}

/**
 * Garmin's Activity API pings this URL when a linked athlete has new activity files, and when an
 * athlete unlinks the app on Garmin's side. Garmin wants a fast 200, so the work runs after the reply.
 */
export async function POST(request: Request) {
  if (!garminConfigured()) return NextResponse.json({ ok: true });
  const ping = (await request.json().catch(() => ({}))) as Ping;

  const byUser = new Map<string, ActivityFile[]>();
  for (const file of (ping.activityFiles ?? []).slice(0, MAX_FILES_PER_PING)) {
    const isRun = typeof file.activityType !== 'string' || /RUN/i.test(file.activityType);
    const isFit = typeof file.fileType !== 'string' || /^FIT$/i.test(file.fileType);
    if (typeof file.userId !== 'string' || !isGarminCallbackUrl(file.callbackURL) || !isRun || !isFit) continue;
    byUser.set(file.userId, [...(byUser.get(file.userId) ?? []), file]);
  }
  const leaving = (ping.deregistrations ?? []).flatMap((d) => (typeof d.userId === 'string' ? [d.userId] : []));

  after(async () => {
    for (const userId of leaving) {
      const recordId = await getGarminUserRecord(userId);
      const record = recordId ? await getFormRecord(recordId) : null;
      if (record?.garmin?.userId === userId) {
        const { garmin: _removed, ...rest } = record;
        await setFormRecord(rest);
      }
      await deleteGarminUserRecord(userId);
    }
    for (const [userId, files] of byUser) {
      try {
        await addFiles(userId, files);
      } catch (e) {
        console.error('Garmin ping failed:', e instanceof Error ? e.message : 'unknown error');
      }
    }
  });
  return NextResponse.json({ ok: true });
}
