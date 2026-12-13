import { NextResponse } from 'next/server';
import { formChatResponse } from '@/lib/form-api';
import { getFormRecord, getFormRecordChat, setFormRecordChat } from '@/lib/store';
import { athleteToday } from '@/lib/training-week-calendar';

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const today = athleteToday(new URL(request.url).searchParams.get('today'));
  return formChatResponse(
    request,
    async () => {
      const [record, history] = await Promise.all([getFormRecord(id), getFormRecordChat(id)]);
      return { runs: record?.runs ?? [], checks: record?.videoChecks, history };
    },
    (messages) => setFormRecordChat(id, messages),
    today
  );
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await getFormRecord(id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await setFormRecordChat(id, []);
  return NextResponse.json({ messages: [] });
}
