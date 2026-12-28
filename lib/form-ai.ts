import { geminiGenerate } from '@/lib/gemini';
import { formChatContext, formSummary, type FormChatMessage, type RunForm } from '@/lib/form-trends';
import { videoChecksSummary, type VideoCheck } from '@/lib/video-form';


const REVIEW_INSTRUCTION = `You are an expert running form coach reviewing one athlete's data from a Garmin watch. Everything you know comes from the numbers provided.

Write a plain-text review with these four headings, each on its own line:
What changed
What held up
What to work on
How sure this is

Rules:
- Compare like with like. Form changes with pace, so lead with the same-pace tables and treat the all-running table as context.
- Quote the numbers behind each claim, with their dates or months.
- A small change can be noise. Don't call something a trend unless it holds across several months or is large.
- In "What to work on", give at most 3 specific, practical cues or drills, each tied to a number you quoted.
- Say plainly when data is thin or a metric is missing. Watch numbers are sensor averages. Video checks, when present, are rough 2D estimates from one phone clip: use the side-view checks for landing and posture and the checks from behind for hip drop, knee angle, step width and heel whip. A left-right difference in one clip from behind can come from the camera, so name it only when it is large or repeats across clips. Compare them with the typical ranges given, never mix the numbers of the two views, and don't diagnose causes you can't see.
- This is training guidance, not medical advice. If something could be an injury sign, such as a growing left-right imbalance, suggest getting it checked rather than explaining it.
- No markdown symbols. Keep it under 350 words.`;

type GeminiMessage = { role: 'user' | 'model'; parts: { text: string }[] };

async function askGemini(
  systemInstruction: string,
  contents: GeminiMessage[],
  temperature: number
): Promise<string> {
  const data = await geminiGenerate({
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: { temperature },
  });
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) throw new Error('Empty response from Gemini');
  return text;
}

/** The watch numbers and the video checks, as one text for the AI. */
function withVideo(text: string, checks: VideoCheck[] | undefined): string {
  const video = videoChecksSummary(checks);
  return [text, video].filter(Boolean).join('\n\n');
}

export function reviewForm(runs: RunForm[], checks?: VideoCheck[]): Promise<string> {
  const watch = runs.some((run) => run.runningMinutes > 0) ? formSummary(runs) : 'No watch data yet.';
  return askGemini(REVIEW_INSTRUCTION, [{ role: 'user', parts: [{ text: withVideo(watch, checks) }] }], 0.3);
}

export function chatAboutForm(
  runs: RunForm[],
  checks: VideoCheck[] | undefined,
  history: FormChatMessage[],
  message: string,
  today: string
): Promise<string> {
  const systemInstruction = `You are an expert running form coach answering one athlete's questions about their own Garmin data. Today is ${today}.

Rules:
- Use only the numbers below. Never invent runs, dates or metrics. If the data can't answer the question, say so.
- Form changes with pace, so compare at the same pace where you can, and say when you can't.
- A small change can be noise. Don't call something a trend unless it holds across several weeks or is large.
- Watch numbers are sensor averages per run, not second-by-second data. Video checks, when present, are rough 2D estimates from one phone clip each: side-view checks show landing and posture, and checks from behind show hip drop, knee angle, step width and heel whip. A left-right difference in one clip from behind can come from the camera, so name it only when it is large or repeats across clips. Never mix the numbers of the two views. Don't diagnose causes you can't see.
- This is training guidance, not medical advice. If something could be an injury sign, suggest getting it checked rather than explaining it.
- Answer in plain text with no markdown symbols, usually in 2 to 4 short paragraphs.

=== ATHLETE DATA ===
${withVideo(runs.some((run) => run.runningMinutes > 0) ? formChatContext(runs) : 'No watch data yet.', checks)}`;

  return askGemini(
    systemInstruction,
    [
      ...history.map((entry): GeminiMessage => ({
        role: entry.role === 'user' ? 'user' : 'model',
        parts: [{ text: entry.content }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ],
    0.4
  );
}
