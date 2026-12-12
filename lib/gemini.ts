import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { countAttempt } from '@/lib/store';
import { hasAccess } from '@/lib/auth';

/**
 * The one door to Gemini. Every AI feature calls geminiGenerate, so the limits
 * here protect the API key for all of them.
 *
 * Two limits, both counted in Redis:
 * - GEMINI_MAX_PER_DAY: calls from all visitors in one UTC day (default 400).
 * - GEMINI_MAX_PER_HOUR_PER_VISITOR: calls from one visitor in one hour (default 20).
 *   The owner (signed in with the passkey) has no visitor limit.
 * Set a limit to 0 to turn it off. Without Redis there are no limits.
 */

/** Gemini model; override with GEMINI_MODEL env (e.g. gemini-2.5-flash, gemini-3-flash-preview). */
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const DAY_SEC = 60 * 60 * 24;
const HOUR_SEC = 60 * 60;

/** Thrown when a limit is reached. The message is safe to show to the visitor. */
export class GeminiLimitError extends Error {
  status = 429;
}

function limit(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** A short hash of the visitor's address, so the address itself is not stored. Null outside a request. */
export async function visitorKey(): Promise<string | null> {
  try {
    const h = await headers();
    const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown';
    return createHash('sha256').update(ip).digest('hex').slice(0, 16);
  } catch {
    return null; // a script or a build step, not a visitor
  }
}

async function isOwner(): Promise<boolean> {
  try {
    return await hasAccess();
  } catch {
    return false;
  }
}

/** Count this call against the limits. Throws GeminiLimitError when a limit is reached. */
export async function checkGeminiLimit(): Promise<void> {
  const perVisitor = limit('GEMINI_MAX_PER_HOUR_PER_VISITOR', 20);
  const perDay = limit('GEMINI_MAX_PER_DAY', 400);

  // The visitor limit comes first, so one busy visitor cannot use the daily budget of all visitors.
  if (perVisitor > 0) {
    const visitor = await visitorKey();
    if (visitor && !(await isOwner())) {
      const used = await countAttempt(`gemini:visitor:${visitor}`, HOUR_SEC);
      if (used > perVisitor) {
        throw new GeminiLimitError('You have used the AI coach a lot in the last hour. Try again in an hour.');
      }
    }
  }
  if (perDay > 0) {
    const day = new Date().toISOString().slice(0, 10);
    const used = await countAttempt(`gemini:day:${day}`, DAY_SEC * 2);
    if (used > perDay) {
      throw new GeminiLimitError('The AI coach has reached its limit for today. Try again tomorrow.');
    }
  }
}

/** Send one generateContent request and return the parsed response. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function geminiGenerate(body: unknown): Promise<any> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set');
  await checkGeminiLimit();

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    throw new Error(`Gemini API error (${res.status}): ${(await res.text()).slice(0, 500)}`);
  }
  return res.json();
}
