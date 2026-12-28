'use client';

import { useState, type CSSProperties } from 'react';
import { FORM_RECORD_KEY } from '@/lib/form-record';
import type { OsFormSummary } from '@/lib/os-types';
import { T, buttonPrimary, card, cardTitle, eyebrow } from './theme';

const muted: CSSProperties = { margin: 0, color: T.muted, fontSize: 14 };
const linkButton: CSSProperties = { ...buttonPrimary, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Mar 3", with the year when it is not the year of today. */
function longDate(ymd: string, today?: string): string {
  const month = MONTHS[Number(ymd.slice(5, 7)) - 1];
  if (!month) return ymd;
  const year = today && ymd.slice(0, 4) !== today.slice(0, 4) ? `, ${ymd.slice(0, 4)}` : '';
  return `${month} ${Number(ymd.slice(8, 10))}${year}`;
}

/** The form page that this browser used before the sign-in. '' with none, or with storage off. */
function savedRecord(): string {
  try {
    const id = window.localStorage.getItem(FORM_RECORD_KEY) ?? '';
    return /^[a-f0-9]{12}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

function Tile({ label, value, unit, note }: { label: string; value: string; unit: string; note?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>
        {value}
        <span style={{ fontSize: 18, color: T.faint }}> {unit}</span>
      </dd>
      {note && <dd style={{ margin: '4px 0 0', fontSize: 13, color: T.muted, overflowWrap: 'anywhere' }}>{note}</dd>}
    </div>
  );
}

/** The button to the form tool. With no address, the server gives it: the page of the account, or a new one for a user. */
function OpenTool({ href, label }: { href: string | null; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (href) {
    return (
      <a href={href} className="os-btn" style={linkButton}>
        {label}
      </a>
    );
  }

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/os/form', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ saved: savedRecord() }) });
      const data = (await res.json().catch(() => null)) as { href?: unknown; error?: unknown } | null;
      if (res.ok && typeof data?.href === 'string' && data.href.startsWith('/app/running-form')) {
        window.location.assign(data.href);
        return;
      }
      setError(typeof data?.error === 'string' ? data.error : 'Could not start your form page. Try again.');
    } catch {
      setError('Could not start your form page. Check your connection and try again.');
    }
    setBusy(false);
  };

  return (
    <>
      <button type="button" className="os-btn" style={{ ...buttonPrimary, opacity: busy ? 0.7 : 1 }} disabled={busy} onClick={start}>
        {busy ? 'Starting…' : label}
      </button>
      <p role="alert" style={{ ...muted, color: T.redText, minHeight: error ? undefined : 0 }}>
        {error}
      </p>
    </>
  );
}

/**
 * The Running form tab: the newest form numbers of the athlete in short, and the way into the form tool.
 * The tool has its own page: the trend charts, the long-run fade, the video form check and the form coach.
 */
export default function FormPanel({ form, today }: { form: OsFormSummary | undefined; today: string }) {
  const hasNumbers = !!form && form.metrics.length > 0;
  const video = form?.video;

  if (!form || (!hasNumbers && !video)) {
    return (
      <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={cardTitle}>RUNNING FORM</h2>
        <p style={{ margin: 0, fontSize: 19, lineHeight: 1.3, fontWeight: 700 }}>See how you run, not only how far.</p>
        <p style={muted}>
          Your watch records your cadence, ground contact time, stride and bounce on every run. The form tool compares them at the same pace, week by
          week, and shows where your form fades late in a long run.
        </p>
        <ul style={{ margin: 0, paddingLeft: 18, color: T.text, fontSize: 15, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>Reads the .fit files from your watch, or your Garmin account</li>
          <li>Checks a 10 to 20 second video of you, from the side or from behind</li>
          <li>An AI coach tells you what to work on</li>
        </ul>
        {/* No data from the server (the read failed): the button asks the server for the page of the account. */}
        <OpenTool href={form ? form.href : null} label={form && form.href === null ? 'Start my form page' : 'Open running form'} />
        <p style={{ ...muted, fontSize: 13 }}>Your files and your video are read on this device. Only the form numbers are saved.</p>
      </section>
    );
  }

  return (
    <>
      {hasNumbers && (
        <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 style={cardTitle}>RUNNING FORM</h2>
            <p style={muted}>
              {form.runs} {form.runs === 1 ? 'run' : 'runs'} with form data in the last 6 months
              {form.lastRun ? `, the newest on ${longDate(form.lastRun, today)}` : ''}.
              {form.pace ? ` Compared at your most common pace, ${form.pace} per mile.` : ''}
            </p>
          </div>
          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 16, margin: 0 }}>
            {form.metrics.map((m) => (
              <Tile key={m.label} label={m.label} value={m.value} unit={m.unit} note={m.change && m.since ? (m.change === '0' ? `No change since ${longDate(m.since, today)}` : `${m.change} ${m.unit} since ${longDate(m.since, today)}`) : undefined} />
            ))}
          </dl>
          <OpenTool href={form.href} label="Open running form" />
          <p style={{ ...muted, fontSize: 13 }}>The full tool has the charts of each week, the fade in your long runs and the form coach.</p>
        </section>
      )}
      {video && (
        <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 style={cardTitle}>VIDEO FORM CHECK</h2>
            <p style={muted}>Your newest check, from {longDate(video.date, today)}. These are estimates from a phone video filmed from {video.view === 'rear' ? 'behind' : 'the side'}.{video.view === 'rear' ? ' Left and right are your own sides. A knee or heel number above 0 points in toward your other leg, and a number below 0 points out.' : ''}</p>
          </div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
            {video.items.map((item) => (
              <li key={item.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, padding: '10px 0', borderTop: `1px solid ${T.line}` }}>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 15, color: T.text }}>{item.label}</span>
                  <span style={{ display: 'block', fontSize: 13, color: T.muted }}>Typical: {item.typical}</span>
                </span>
                <span style={{ flex: 'none', fontSize: 17, fontWeight: 700, color: T.text, fontVariantNumeric: T.nums, whiteSpace: 'nowrap' }}>
                  {item.value}
                  <span style={{ ...eyebrow, textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>{/^[°%]/.test(item.unit) ? item.unit : ` ${item.unit}`}</span>
                </span>
              </li>
            ))}
          </ul>
          {!hasNumbers && <OpenTool href={form.href} label="Open running form" />}
        </section>
      )}
    </>
  );
}
