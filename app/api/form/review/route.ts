import { NextResponse } from 'next/server';
import { hasFormAccess } from '@/lib/auth';
import { formReviewResponse } from '@/lib/form-api';
import { getFormStore, setFormStore } from '@/lib/store';

export const maxDuration = 60;

export async function POST() {
  if (!(await hasFormAccess())) {
    return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  }
  const store = await getFormStore();
  return formReviewResponse(store.runs, store.videoChecks, (review) => setFormStore({ ...store, review }));
}
