'use client';

import React from 'react';
import PlanStickyActions from './PlanStickyActions';
import type { CoachChatMessage } from '@/lib/store';

/**
 * The plan HTML (lib/plan-generator.ts) has its own ":root { --bg: …; --text: … }". A plan made before the light mode
 * can hold that HTML with dark hex values. This CSS maps those variables to the shared ones (app/globals.css), so the
 * plan HTML follows the light and dark switch. ":root:root" has more specificity than ":root": it wins in any order.
 */
const planThemeOverride = `
:root:root {
  --bg: var(--c-bg);
  --surface: var(--c-card);
  --text: var(--c-text);
  --text-muted: var(--c-faint);
  --accent: var(--c-accent);
  --accent-bright: var(--c-accent-text);
  --border: var(--c-line);
  --success: var(--c-good-text);
}
.plan-content .hero { background: radial-gradient(ellipse 80% 50% at 50% 120%, color-mix(in srgb, var(--c-accent) 15%, transparent) 0%, transparent 50%), var(--c-bg); }
.plan-content .progress-bar.race { background: linear-gradient(180deg, var(--c-green) 0%, var(--c-good-text) 100%); }
.plan-content .progress-bar.taper { background: linear-gradient(180deg, var(--c-faint) 0%, var(--c-dim) 100%); }
`;

/** Override so "Build to race day" bars are height-proportional for both new and legacy stored plans. */
const progressBarChartOverride = `
.plan-content { overflow-x: clip; max-width: 100%; }
.plan-content .progress-grid { align-items: stretch !important; }
.plan-content .progress-bar-wrap { height: 100% !important; justify-content: flex-end !important; }
.plan-sync-strava-sticky:hover { background: color-mix(in srgb, var(--c-accent) 12%, transparent) !important; color: var(--c-accent-text) !important; }
.plan-coach-chat-sticky:hover { background: color-mix(in srgb, var(--c-accent) 12%, transparent) !important; color: var(--c-accent-text) !important; }
.plan-sticky-actions {
  position: fixed;
  top: max(12px, env(safe-area-inset-top, 0px));
  left: max(12px, env(safe-area-inset-left, 0px));
  right: max(12px, env(safe-area-inset-right, 0px));
  z-index: 100;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  overflow-x: clip;
  pointer-events: none;
}
.plan-sticky-actions > * {
  pointer-events: auto;
  flex: 0 1 auto;
  min-width: 0;
}
.plan-sticky-actions-item {
  display: contents;
}
.plan-sync-toast {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: min(340px, 100%);
  box-sizing: border-box;
  padding: 10px 34px 10px 12px;
  background: var(--c-card);
  border: 1px solid var(--c-line);
  border-left: 3px solid var(--c-accent);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  color: var(--c-soft);
  text-align: left;
}
.plan-sync-toast--updated { border-left-color: var(--c-green); }
.plan-sync-toast-title {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--c-text);
}
.plan-sync-toast--updated .plan-sync-toast-title { color: var(--c-good-text); }
.plan-sync-toast--error .plan-sync-toast-title { color: var(--c-accent-text); }
.plan-sync-toast-text {
  margin: 4px 0 0;
  font-size: 0.78rem;
  line-height: 1.4;
  word-break: break-word;
}
.plan-sync-toast-close {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 26px;
  height: 26px;
  padding: 0;
  background: none;
  border: none;
  border-radius: 6px;
  color: var(--c-muted);
  font-size: 1.1rem;
  line-height: 1;
  cursor: pointer;
}
.plan-sync-toast-close:hover,
.plan-sync-toast-close:focus-visible { color: var(--c-text); background: color-mix(in srgb, var(--c-text) 8%, transparent); }
.plan-sync-strava-sticky,
.plan-coach-chat-sticky {
  padding: 8px 10px;
  background: var(--c-bg);
  color: var(--c-accent);
  border: 1px solid var(--c-accent);
  border-radius: 8px;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
  max-width: 100%;
}
@media (max-width: 640px) {
  .plan-sync-strava-sticky,
  .plan-coach-chat-sticky {
    padding: 7px 9px;
    font-size: 0.75rem;
  }
}
`;

function PlanView({
  html,
  planId,
  hasStrava,
  coachChatHistory,
}: {
  html: string;
  planId: string;
  hasStrava?: boolean;
  coachChatHistory?: CoachChatMessage[];
}) {
  return (
    <div style={{ position: 'relative' }}>
      <style dangerouslySetInnerHTML={{ __html: progressBarChartOverride }} />
      <PlanStickyActions
        planId={planId}
        hasStrava={!!hasStrava}
        coachChatHistory={coachChatHistory}
      />
      <div
        className="plan-content"
        dangerouslySetInnerHTML={{ __html: html }}
        style={{ minHeight: '100vh' }}
      />
      {/* After the plan HTML, which has its own <style>. */}
      <style dangerouslySetInnerHTML={{ __html: planThemeOverride }} />
    </div>
  );
}

// Prevent re-renders when content unchanged so expanding a week doesn't reset the DOM
export default React.memo(
  PlanView,
  (prev, next) =>
    prev.planId === next.planId &&
    prev.hasStrava === next.hasStrava &&
    prev.html.length === next.html.length &&
    prev.html === next.html &&
    prev.coachChatHistory?.length === next.coachChatHistory?.length
);
