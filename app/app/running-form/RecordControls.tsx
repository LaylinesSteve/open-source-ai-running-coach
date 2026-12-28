'use client';

import { useRef, useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import { FORM_RECORD_KEY } from '@/lib/form-record';
import { FORM_WINDOW_DAYS, type RunForm } from '@/lib/form-trends';
import { analyzeFit, fitFilesIn } from '@/lib/garmin-fit';
import { forgetRecord } from '../SavedRecord';

/** Must match MAX_RUNS_PER_UPLOAD in lib/form-record.ts. */
const UPLOAD_BATCH = 40;

const muted: CSSProperties = { color: 'var(--c-muted)', fontSize: '0.9rem', margin: 0 };

function localDay(daysBack: number): string {
  const day = new Date();
  day.setDate(day.getDate() - daysBack);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

/** Lets the browser draw the progress note between files. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Reads FIT files (or ZIPs of them) in the browser and sends only the form numbers to the record.
 * The files themselves, with their GPS tracks, never leave the device.
 */
export function FitUpload({
  recordId,
  buttonStyle,
  label,
  onRuns,
}: {
  recordId: string;
  buttonStyle: CSSProperties;
  label: string;
  onRuns: (runs: RunForm[], updatedAt: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  async function readFiles(files: File[]) {
    setBusy(true);
    const cutoff = localDay(FORM_WINDOW_DAYS - 1);
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const found = new Map<number, RunForm>();
    let read = 0;
    let notRuns = 0;
    let old = 0;
    let unreadable = 0;

    for (const file of files) {
      let fits: Uint8Array[];
      try {
        fits = fitFilesIn(new Uint8Array(await file.arrayBuffer()));
      } catch {
        unreadable++;
        continue;
      }
      if (fits.length === 0) unreadable++;
      for (const fit of fits) {
        read++;
        setNote(`Reading file ${read}… found ${plural(found.size, 'run')} so far.`);
        await pause();
        try {
          const run = await analyzeFit(fit, timeZone);
          if (!run) notRuns++;
          else if (run.date < cutoff) old++;
          else found.set(run.id, run);
        } catch {
          unreadable++;
        }
      }
    }

    const runs = [...found.values()];
    for (let start = 0; start < runs.length; start += UPLOAD_BATCH) {
      setNote(`Saving ${Math.min(start + UPLOAD_BATCH, runs.length)} of ${plural(runs.length, 'run')}…`);
      try {
        const res = await fetch(`/api/running-form/${recordId}/runs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ runs: runs.slice(start, start + UPLOAD_BATCH) }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setNote(data.error ?? 'Could not save your runs. Try again.');
          setBusy(false);
          return;
        }
        onRuns(data.runs, data.updatedAt);
      } catch {
        setNote('Could not save your runs. Check your connection and try again.');
        setBusy(false);
        return;
      }
    }

    const left = [
      notRuns && `${plural(notRuns, 'file')} ${notRuns === 1 ? "wasn't a run" : "weren't runs"}`,
      old && `${plural(old, 'run')} ${old === 1 ? 'was' : 'were'} older than 6 months`,
      unreadable && `${plural(unreadable, 'file')} couldn't be read`,
    ].filter(Boolean);
    setNote(`Added ${plural(runs.length, 'run')}.${left.length ? ` Left out: ${left.join(', ')}.` : ''}`);
    setBusy(false);
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".fit,.zip,application/zip,application/octet-stream"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void readFiles(files);
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        style={{ ...buttonStyle, opacity: busy ? 0.6 : 1 }}
      >
        {busy ? 'Working…' : label}
      </button>
      {note && (
        <p role="status" style={{ ...muted, flexBasis: '100%', order: 1 }}>
          {note}
        </p>
      )}
    </>
  );
}

const GARMIN_NOTES: Record<string, string> = {
  connected: 'Garmin is linked. Your last 6 months of runs will arrive over the next few minutes. Reload the page to see them.',
  declined: 'Garmin was not linked.',
  failed: 'Garmin could not be linked. Try again in a while.',
  unavailable: 'Linking Garmin is not available yet. Upload your files instead.',
};

/** Link or unlink a Garmin account. Shown only when the server has Garmin Developer Program keys. */
export function GarminLink({
  recordId,
  connectedAt,
  status,
  buttonStyle,
}: {
  recordId: string;
  connectedAt?: string;
  status?: string;
  buttonStyle: CSSProperties;
}) {
  const [linked, setLinked] = useState(!!connectedAt);
  const [note, setNote] = useState(status ? GARMIN_NOTES[status] ?? '' : '');

  async function unlink() {
    if (!window.confirm('Unlink Garmin? Runs already on this page stay here.')) return;
    const res = await fetch(`/api/running-form/${recordId}/garmin`, { method: 'DELETE' }).catch(() => null);
    if (res?.ok) {
      setLinked(false);
      setNote('Garmin is unlinked.');
    } else {
      setNote('Could not unlink Garmin. Try again.');
    }
  }

  return (
    <>
      {linked ? (
        <button type="button" onClick={unlink} style={buttonStyle}>
          Unlink Garmin
        </button>
      ) : (
        <a href={`/api/running-form/${recordId}/garmin`} style={{ ...buttonStyle, textDecoration: 'none' }}>
          Link Garmin
        </a>
      )}
      {(note || linked) && (
        <p role="status" style={{ ...muted, flexBasis: '100%', order: 1 }}>
          {note || 'Garmin is linked. New runs arrive a few minutes after your watch syncs.'}
        </p>
      )}
    </>
  );
}

/** Deletes the record, its chat and its Garmin link, then goes back to the start page. */
export function DeleteRecord({ recordId }: { recordId: string }) {
  const router = useRouter();
  const [error, setError] = useState('');

  async function remove() {
    if (!window.confirm('Delete this page and all its form data? This cannot be undone.')) return;
    const res = await fetch(`/api/running-form/${recordId}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) {
      setError('Could not delete this page. Try again.');
      return;
    }
    forgetRecord(FORM_RECORD_KEY);
    router.push('/app/running-form/new');
  }

  return (
    <div style={{ marginTop: '3rem', borderTop: '1px solid var(--c-line)', paddingTop: '1rem' }}>
      <button
        type="button"
        onClick={remove}
        style={{ background: 'none', border: 'none', padding: 0, color: 'var(--c-muted)', textDecoration: 'underline', cursor: 'pointer', fontSize: '0.9rem', fontFamily: 'inherit' }}
      >
        Delete this page and its data
      </button>
      {error && (
        <p role="alert" style={{ color: 'var(--c-bad-text)', fontSize: '0.9rem', marginTop: '0.5rem' }}>
          {error}
        </p>
      )}
    </div>
  );
}
