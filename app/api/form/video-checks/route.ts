import { NextResponse } from 'next/server';
import { hasFormAccess } from '@/lib/auth';
import { videoCheckResponse } from '@/lib/form-api';
import { getFormStore, setFormStore } from '@/lib/store';

async function handle(request: Request) {
  if (!(await hasFormAccess())) {
    return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  }
  const store = await getFormStore();
  return videoCheckResponse(request, store.videoChecks, async (videoChecks) => {
    // Read again, so runs a refresh saved meanwhile are kept.
    await setFormStore({ ...(await getFormStore()), videoChecks });
  });
}

export const POST = handle;
export const DELETE = handle;
