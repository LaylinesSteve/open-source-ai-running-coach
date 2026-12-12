import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { garminConfigured } from '@/lib/garmin-oauth';
import { getFormRecord, getFormRecordChat } from '@/lib/store';
import RunningFormClient from '../RunningFormClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My running form',
  robots: { index: false },
};

/** Running form for one athlete, at a private link. */
export default async function FormRecordPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ garmin?: string }>;
}) {
  const { id } = await params;
  const { garmin: status } = await searchParams;
  const [record, chat] = await Promise.all([getFormRecord(id), getFormRecordChat(id)]);
  if (!record) redirect('/app/running-form/new');

  return (
    <RunningFormClient
      initialRuns={record.runs}
      initialReview={record.review}
      initialUpdatedAt={record.updatedAt}
      initialChat={chat}
      initialVideoChecks={record.videoChecks ?? []}
      today={new Date().toISOString().slice(0, 10)}
      mode={{
        kind: 'record',
        id,
        garmin: { available: garminConfigured(), connectedAt: record.garmin?.connectedAt, status },
      }}
    />
  );
}
