import { NextResponse } from 'next/server';
import { hasFormAccess } from '@/lib/auth';
import { formChatResponse } from '@/lib/form-api';
import { daysAgo } from '@/lib/garmin';
import { getFormChat, getFormStore, setFormChat } from '@/lib/store';

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!(await hasFormAccess())) {
    return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  }
  return formChatResponse(
    request,
    async () => {
      const [{ runs, videoChecks }, history] = await Promise.all([getFormStore(), getFormChat()]);
      return { runs, checks: videoChecks, history };
    },
    setFormChat,
    daysAgo(0)
  );
}

export async function DELETE() {
  if (!(await hasFormAccess())) {
    return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  }
  await setFormChat([]);
  return NextResponse.json({ messages: [] });
}
