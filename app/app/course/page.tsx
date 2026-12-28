'use client';

import { useState, type CSSProperties, type FormEvent } from 'react';
import HubBar from '@/app/components/HubBar';

const label: CSSProperties = { display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' };
const field: CSSProperties = {
  width: '100%',
  padding: '12px 16px',
  background: 'var(--c-card)',
  border: '1px solid var(--c-line-field)',
  borderRadius: 8,
  color: 'var(--c-text)',
  fontSize: 16,
  marginBottom: 6,
};
const help: CSSProperties = { color: 'var(--c-faint)', fontSize: '0.8rem', margin: '0 0 16px', lineHeight: 1.45 };

type Result = { url: string; name: string; stops: number; warnings: string[]; roads: boolean };

export default function CoursePage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/course', { method: 'POST', body: new FormData(e.currentTarget) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'The page could not be made. Try again.');
        return;
      }
      setResult(data as Result);
    } catch {
      setError('The page could not be made. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--c-bg)',
        color: 'var(--c-text)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* The hint text of a field: readable on the light ground and on the dark ground. */}
      <style>{'.course-field::placeholder { color: var(--c-faint); opacity: 1; }'}</style>
      <HubBar tab="visualize" width={460} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 460 }}>
        {result ? (
          <>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: 8 }}>Your course is ready</h1>
            <p style={{ color: 'var(--c-muted)', fontSize: '0.95rem', marginBottom: 20 }}>
              {result.name}, with {result.stops} stops.
              {result.roads ? '' : ' The roads did not load this time, so the map has no roads overlay.'}
            </p>
            <a
              href={result.url}
              style={{
                display: 'block',
                textAlign: 'center',
                padding: 12,
                background: 'var(--c-accent-strong)',
                borderRadius: 8,
                color: '#fff',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              Open the 3D map
            </a>
            <p style={{ ...help, marginTop: 12 }}>
              Keep this link to share the page: <span style={{ color: 'var(--c-muted)' }}>{result.url}</span>
            </p>
            {result.warnings.length > 0 && (
              <div style={{ border: '1px solid var(--c-line)', borderRadius: 8, padding: '12px 16px', marginTop: 8 }}>
                <p style={{ fontSize: '0.9rem', fontWeight: 600, margin: '0 0 6px' }}>Check these items on the page</p>
                <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--c-muted)', fontSize: '0.85rem', lineHeight: 1.5 }}>
                  {result.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            <p style={{ marginTop: 20, fontSize: '0.8rem', color: 'var(--c-faint)' }}>
              <a href="/app/course" style={{ color: 'var(--c-accent-text)' }}>Make another</a>
            </p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: 8 }}>Your race in 3D</h1>
            <p style={{ color: 'var(--c-faint)', fontSize: '0.9rem', marginBottom: 24 }}>
              Give us the GPX file of the course and a place that lists the aid stations. We build the 3D map, and AI
              reads the aid stations, cutoffs, crew access and drop bags.
            </p>
            <form onSubmit={submit}>
              <label style={label} htmlFor="gpx">
                Course GPX file <span style={{ color: 'var(--c-accent-text)' }}>*</span>
              </label>
              <input id="gpx" name="gpx" type="file" accept=".gpx,application/gpx+xml" required className="course-field" style={field} />
              <p style={help}>Most races give a GPX download. You can also export one from Strava or Garmin Connect.</p>

              <label style={label} htmlFor="urls">
                Links to the race information
              </label>
              <textarea
                id="urls"
                name="urls"
                rows={3}
                placeholder={'https://your-race.com/aid-stations\nA shared Google Sheet or Google Doc link also works'}
                className="course-field" style={{ ...field, resize: 'vertical', fontFamily: 'inherit' }}
              />
              <p style={help}>One link on each line, 4 at most. Use the page that has the aid station table.</p>

              <label style={label} htmlFor="files">
                Or files: PDF, Excel, Word, CSV or text
              </label>
              <input
                id="files"
                name="files"
                type="file"
                multiple
                accept=".pdf,.xlsx,.docx,.csv,.txt,.md,.html"
                className="course-field" style={field}
              />
              <p style={help}>For example the runner manual. 3 files at most, 4 MB together.</p>

              <label style={label} htmlFor="notes">
                Or paste the aid station list
              </label>
              <textarea id="notes" name="notes" rows={4} maxLength={20000} className="course-field" style={{ ...field, resize: 'vertical', fontFamily: 'inherit' }} />
              <p style={help}>You need a link, a file or pasted text. More sources give a better page.</p>

              <label style={label} htmlFor="race">
                Which race?
              </label>
              <input id="race" name="race" type="text" maxLength={120} placeholder="For example: 50 mile" className="course-field" style={field} />
              <p style={help}>Fill this in when the sources describe more than one distance.</p>

              <label style={label} htmlFor="water">
                Water level in metres (optional)
              </label>
              <input id="water" name="water" type="number" step="any" placeholder="For example: 183 for Lake Superior" className="course-field" style={field} />
              <p style={help}>Only for a course next to a lake or the sea. It makes the water flat and blue.</p>

              {error && <p style={{ color: 'var(--c-bad-text)', fontSize: '0.9rem', margin: '0 0 16px' }}>{error}</p>}
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: 12,
                  background: 'var(--c-accent-strong)',
                  border: 'none',
                  borderRadius: 8,
                  color: '#fff',
                  fontWeight: 600,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.7 : 1,
                }}
              >
                {loading ? 'Building your course… this takes up to a minute' : 'Build my course'}
              </button>
            </form>
            <p style={{ marginTop: 20, fontSize: '0.8rem', color: 'var(--c-faint)' }}>
              <a href="/iat50" style={{ color: 'var(--c-accent-text)' }}>See an example</a>
            </p>
          </>
        )}
      </div>
      </div>
    </div>
  );
}
