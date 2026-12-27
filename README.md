# Open Source AI Running Coach

A Strava + AI training app for **runners who are new to ultras**. The Athlete OS is the main page: what to do today, from your own training. Around it are ultra training plans, 3D race courses, a packing list, strength sessions and running form analysis. Plans also work for shorter distances.

## What's in the repo

- **`/`** — Homepage. The Athlete OS comes first, and the other tools are its features. The main button opens the Athlete OS when `OS_SIGNUP=on`, and the plan form when it is not.
- **`/training-plan.html`** — Sample 50K training plan.
- **`/app`** — Redirects to `/`.
- **`/app/form`** — Form: your goal (race name or distance), race date, optional link, optional "Connect Strava". Submit → create plan → redirect to Strava (if checked) or to your plan page.
- **`/app/admin/plans`** — All plans, behind `PASSKEY`.
- **`/app/running-form`** — Running form trends from your Garmin activity files, behind `PASSKEY`.
- **`/app/os`** — [Athlete OS](#athlete-os): the owner's day page with the run plan, Strava activities, gym classes and strength sessions in one log, behind `PASSKEY`.
- **`/app/strength`** — Try the strength tracker with the built-in workout, no plan needed. The session stays on the device.
- **`/app/packing`** — Ultra packing list. Pick a race with a course map or type the race in; the page reads the longest gap between aid stations, the drop bags, the hours in the dark and the expected weather (Open-Meteo, no key). Start from a stock list in `lib/packing.ts`, change it in the sheet or in the chat (needs `GEMINI_API_KEY`), and download it as a spreadsheet. The list stays on the device.
- **`/app/plan/[id]/strength`** — Strength session tracker to use mid-workout: tap sets off, log reps and weight per set, rest and work timers, notes, and a summary image for Strava. Starts with a built-in workout from `lib/strength.ts`.
- **`/app/plan/[id]/strength/edit`** — Workout builder: describe a workout to the coach for a draft (needs `GEMINI_API_KEY`), or build and edit one by hand. Workouts are saved on the plan.
- **`/app/plan/[id]`** — Your generated plan (shareable link). If you connected Strava, the AI uses your running history to personalize the plan for your current fitness; otherwise it’s built from your goal and date. Works for any distance and experience level.

## Environment variables

Copy **`.env.example`** to **`.env`** and fill in:

| Variable | Required | Description |
|----------|----------|-------------|
| `STRAVA_CLIENT_ID` | Yes (for Strava) | From [Strava API](https://www.strava.com/settings/api). |
| `STRAVA_CLIENT_SECRET` | Yes (for Strava) | From Strava API. |
| `NEXT_PUBLIC_APP_URL` | Yes (prod) | Your app URL for OAuth redirect (no trailing slash), e.g. `https://your-app.vercel.app` or `http://localhost:3000`. |
| `PASSKEY` | Yes | Secret used for passkey auth; also used as cookie signing secret if `COOKIE_SECRET` is not set. |
| `KV_REST_API_URL` | Yes | Upstash Redis REST URL ([upstash.com](https://upstash.com)). |
| `KV_REST_API_TOKEN` | Yes | Upstash Redis REST token. |
| `GEMINI_API_KEY` | Yes (for AI plans) | Google Gemini API key ([aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey)); used to personalize plans from Strava data. |
| `GEMINI_MODEL` | No | Gemini model name (default: `gemini-2.5-flash`). Override if the default is deprecated (e.g. `gemini-3-flash-preview`). |
| `GEMINI_PLAN_MODEL` | No | A stronger model for plan generation and revision only. Default: the value of `GEMINI_MODEL`. |
| `COOKIE_SECRET` | No | Optional; for cookie signing. If unset, `PASSKEY` is used. |
| `GARMIN_PERSONAL_API_KEY` | No | Your [Garmin Connect personal API key](https://connect.garmin.com/app/settings/personalApiToken), for [running form](#running-form) and for [Garmin recovery](#garmin-recovery) in Athlete OS. |
| `GARMIN_PLAN_IDS` | No | Comma-separated plan ids that need `PASSKEY` to open. Other plans stay open by link. |
| `GARMIN_TIME_ZONE` | No | IANA time zone so "today" matches your watch, e.g. `America/New_York`. Default `UTC`. |
| `OS_PLAN_ID` | No | The plan that [Athlete OS](#athlete-os) shows and whose Strava connection it uses. Default: the first id in `GARMIN_PLAN_IDS`. |
| `OS_STRENGTH_ID` | No | A standalone strength record (the id in `/app/strength/<id>`) to include in the Athlete OS log. |
| `OS_TIME_ZONE` | No | IANA time zone for "today" in Athlete OS. Default: the gym class time zone, then `GARMIN_TIME_ZONE`, then `UTC`. |
| `OS_THRESHOLD_HR` | No | Your lactate threshold heart rate in beats per minute (a whole number from 100 to 210), for [Fitness and form](#fitness-and-form) in Athlete OS. |
| `OS_MAX_HR` | No | Your maximum heart rate in beats per minute. Athlete OS uses 90% of it as the threshold when `OS_THRESHOLD_HR` is not set. |
| `OS_RECOVERY_AI` | No | Set to `off` to keep [Garmin recovery](#garmin-recovery) data out of all AI prompts. The page and the rule notes still use it. |
| `STRAVA_REFRESH_TOKEN` | No | Your own Strava refresh token. Athlete OS uses it when no plan with Strava is linked. It needs the `activity:read_all` scope. The token on Strava's API settings page has the scope `read` only, so it cannot read activities. |
| `STREAMFIT_ACCESS_TOKEN`, `STREAMFIT_CLIENT`, `STREAMFIT_UID` | No | The other way to connect StreamFit: the three token values of your own StreamFit session, from the Local Storage of the gym web app. The main way is the **Connect StreamFit** bookmark, which needs no env value. See [Setup](#setup). |
| `STREAMFIT_CHANNEL_ID` | No | The number in `go.streamfitness.live/channel/view/<id>`. Needed for the class schedule. |
| `STREAMFIT_LEVEL` | No | Your scaling level: `performance`, `fitness_plus` or `fitness`. Default `performance`. |
| `STREAMFIT_API_BASE` | No | StreamFit API base URL. Default `https://api.streamfit.com/api/v1`. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | No | If set, footer shows this contact email. Otherwise shows "Open an issue in the project repository." |

## Running form

`/app/running-form` shows how your running form changes over the past 6 months, using the activity files your Garmin recorded. It's separate from the coach, which only uses Strava.

- **Trends:** weekly cadence, ground contact time and balance, stride, vertical oscillation and ratio, power and heart rate, if your watch records them. You can compare weeks at one pace, because form changes with pace. Walking and stops are left out.
- **Long runs:** how each metric changed from the first quarter of a run to the last.
- **AI review:** a written review of the same numbers, from Gemini, when you ask for it.
- **Chat:** ask Gemini about a trend, a pace or a specific run. It sees the same numbers, and the conversation is saved in Redis.

To set it up:

1. Create a key at [Garmin Connect → Personal API tokens](https://connect.garmin.com/app/settings/personalApiToken).
2. Set `GARMIN_PERSONAL_API_KEY` to that key, and redeploy if you changed it on Vercel.
3. Open `/app/running-form`, enter `PASSKEY` and click **Analyze my runs**. The first time takes a few minutes, because each run's file is downloaded.

The **Share** button gives you a private link that opens the page without the passkey, so you can bookmark it or send it to someone. Anyone with it can see the page and use the chat, but it doesn't open plans or admin. Changing `PASSKEY` turns it off.

Runs are read only when you click that button. Only the per-run averages shown on the page are saved, in Redis. Activity files, GPS tracks and device details are never stored or sent to Gemini. Garmin keys expire after 30 days to one year, so renew yours when Garmin emails you.

## Athlete OS

`/app/os` is one page for the owner of the install. It joins four sources into one training log:

- the run plan (today's run and the week),
- Strava activities of all sport types,
- gym classes from StreamFit (the class you did and the class on the schedule, with the workout text),
- strength sessions from the in-app tracker.

A gym class that your watch also saved to Strava shows as one entry, not two. The page matches them by time, or by day when the times are not available. If a match is wrong, open the entry and select **Not the same session**.

A class on the gym's schedule is not a planned session only because it is there. A class becomes **planned** in three ways: you select **I'm going** on the Today card, you are registered for the class in StreamFit (a waitlist place does not count), or a row of your training plan names the gym for that day ("CrossFit", "gym" or "WOD"). Your own choice comes first, so **Not going** removes a class from the day even when you are registered. Until then the card shows the class as optional under **At the gym today**: the notes give it one neutral line, the week strip shows no ring for it, and the coach does not plan your runs around it. A class that you attended always counts.

The page also shows [Today's notes](#todays-notes), 8 weeks of training hours, [Fitness and form](#fitness-and-form) and a chat. The chat needs `GEMINI_API_KEY`. When the linked plan is in `GARMIN_PLAN_IDS`, the plan coach also sees your gym classes, your lift records and your [Garmin recovery](#garmin-recovery) data and your [training load](#fitness-and-form), and plans the runs around them.

### Today's notes

The card at the top of the page tells you what to do today. It has a headline and up to five short lines: **Run**, **Gym**, **Recovery**, **Fuel** and **Watch for**.

The notes come from two steps:

1. **Rules.** The page makes the notes at once, with no AI. The rules read today's planned run, today's gym class (its leg load, the strength part and the metcon of your level), the recovery reading, yesterday's and tomorrow's sessions, and the load of the week. These notes work without `GEMINI_API_KEY`. The card shows the tag `rules`.
2. **Coach.** With `GEMINI_API_KEY` set, the page then asks the AI coach to write the same lines again with the full log as context. The card shows the tag `coach`. If the AI call fails, the rule notes stay.

The rules are:

- Recovery **red**: the run becomes easy or a rest day, and the class is scaled (lighter loads, a lower level).
- Recovery **amber**: keep the session and cap the intensity (RPE 6 for the run, sub-maximal lifts).
- Recovery **green**: train as planned.
- **No watch data**: the watch data does not change the day. The notes give no rest or easy day because of it, and the coach gets no watch numbers for that day.
- A planned class with heavy leg work today: run easy and after the class, or move the quality run. This rule also applies on an amber day. A class that is only on the schedule changes no line.
- A long run tomorrow: no heavy leg work today. This rule also applies on a red or amber day.
- [Form](#fitness-and-form) below -25, or the reading "overreaching": the notes ask for an easier day (an easy run, a scaled class) on a green day too, and give the form number as the reason. Form below -10: the session stays, with a caution to add no extra work. Recovery and race day come first: the training load never makes a red day or a race day harder.
- A race day: the recovery reading does not change the race. The notes tell you to run your race plan and to skip the class.

The coach has the instruction to make the day easier than the rules, but not harder. The app does not check the coach's text for this. For that reason the lines with the main decision stay as the rules wrote them:

- On a red day, on a race day and on a day when the training load asks for an easier day, the headline, the **Run** line and the **Gym** line come from the rules.
- On an amber day, the headline comes from the rules.

The app asks the coach one time for each set of inputs. The notes refresh when the planned run or the class changes, when you select **I'm going** or **Not going** for the class, when your watch syncs new recovery data, when you log a session, or when your form or its reading changes. **Refresh** asks for new notes immediately.

The notes are training guidance from your own data. They are not medical advice.

### Garmin recovery

With `GARMIN_PERSONAL_API_KEY` set, Athlete OS reads your recovery data from the Garmin Connect personal API. This is the same key that [running form](#running-form) uses; that section tells you how to create it.

What the app reads, for each day:

- HRV: the overnight average, the 7-day average, the status and your balanced range,
- sleep: the duration, the score and the stages (a night with no recorded sleep time is not a night of sleep data),
- Body Battery: the value at wake, the high, the low, the charge and the drain,
- resting heart rate,
- average stress.

Garmin's training readiness and training status are not in the personal API, so the app cannot read them. The app compares each value with your own baseline of the last 28 days and gives one level for the day: **Ready** (green), **Go easier** (amber), **Recover** (red) or **No watch data**. The top of Today's notes shows the level, the values and a 7-day trend. When your watch did not sync today, the card says that the data is stale, and the rules do not use it to change the day. The same applies when the watch has synced but does not have the night's data (HRV, sleep, Body Battery at wake) for today yet.

Resting heart rate and stress of the current day are part-day values. They are not final until the day ends. So the app uses them in this way:

- Today has no night data: the app shows no resting heart rate and no stress for today, and gives no level from them. It shows yesterday's full day as stale, when that day is stored.
- Today has night data: the resting heart rate counts, but alone it gives amber at most, never red. The same applies to stress.

**Daytime data only.** When the last 3 days have daytime values (resting heart rate, stress, Body Battery) but no sleep, no HRV and no Body Battery at wake, the app gives no recovery level: Today's notes show yesterday's daytime values and a 7-day trend of the resting heart rate as information, and tell you to wear the watch at night. These values never change the level or the plan of the day; the only text they add is one neutral sentence when yesterday's resting heart rate was 7 bpm or more above your 28-day median.

**What Garmin answered.** Under **Connections**, the Garmin row shows one line for each source of the last sync (HRV, sleep, the daily summaries and the day summary): the HTTP status and the number of rows. When an answer had no rows, the line also shows the key names of that answer. When rows gave no value, the line shows how many and why, with the type of the field that failed (for example `3 dropped: no sleep time (sleepTimeSeconds: null)`). The lines contain names and types only, never your values. Send a screenshot of these lines when you report a problem with the recovery data.

When the HRV or sleep request for the date range gives no rows, the app also reads the one-day data for today and yesterday. When the range has rows but none for today, the app reads the one-day data for today. One sync sends 9 data requests to Garmin at most, in sequence.

The data updates when you select **Sync**, and when the page syncs by itself. A sync reads the days from the last stored day to today (3 days at least, 28 days at most). The app keeps 90 days of these daily values in Redis.

**Recovery data and the AI model.** By default, the app sends the recovery values of the last 7 days to the AI model (Google Gemini) in three places: Today's notes, the Athlete OS chat, and the coach of the linked private plan. Set `OS_RECOVERY_AI=off` to stop this. Then no AI prompt contains recovery data: the page and the rule notes still use the data, and on a red or amber day the card shows the rule notes only. Garmin's terms for the personal API put the responsibility for what you do with your data on you. Read those terms and make this choice before you connect.

### Fitness and form

The card **Fitness & form** shows a training-load model. It gives each session one load number, and it makes three numbers from your daily load:

- **Fitness**: the average of your daily load over about 42 days. It shows how much training you are used to.
- **Fatigue**: the average over about 7 days. It shows how much you did in the last week.
- **Form**: fitness minus fatigue, from the end of the day before. A positive number means you are fresh. A negative number means you carry fatigue.

The card also gives one reading (building, steady, overreaching, fresh or detraining), a 12-week chart, the load of this week against the average of the 4 weeks before, and a **Form** chip in Today's notes.

The app estimates the load of a session in one of three ways, in this order:

1. **Heart rate.** Hours x (average heart rate / threshold heart rate) squared x 100. One hour at your threshold is 100. This needs an average heart rate for the session and your threshold heart rate.
2. **Relative effort.** Strava's relative effort for the session, scaled by a personal factor. The factor comes from your own sessions that have a heart-rate load and a relative effort (5 sessions at least).
3. **A fixed rate.** A number for each hour, by the kind of session (for example 60 for a run and 25 for a walk). A gym class without heart rate uses a fixed rate by its leg load: 80 for a heavy class, 70 for a moderate class and 60 for a light class. A strength session from the in-app tracker that has no time range counts as 45 minutes.

The card tells you how many sessions of the last 42 days used each way. More sessions with heart rate give a better estimate.

The threshold heart rate comes from `OS_THRESHOLD_HR`, then from `OS_MAX_HR` (90% of it), then from your Garmin heart-rate zones when `GARMIN_PERSONAL_API_KEY` is set. The app does not estimate it from your activities, and it does not use the default zones that Garmin can generate when you have set none. With no threshold, no session uses heart rate, and the card shows a hint.

The model needs about 6 weeks of history. Before that, the card does not show the three numbers or the chart. To give it more history, select **Sync** and import your gym history.

The numbers are a model estimate. They compare you with your own past training, and the limits for the readings are rules of thumb. They are not a medical measure and they are not medical advice.

Today's notes, the Athlete OS chat and the coach of the linked private plan get the training load as a short text block (the three numbers, the 4-week change, the week load and the reading). With `OS_RECOVERY_AI=off`, that block has no line about the threshold heart rate.

### Setup

To set up Athlete OS:

1. Set `PASSKEY`. The page and all its routes need it.
2. Set `OS_PLAN_ID` to the id of your plan (the id in `/app/plan/<id>`). List the same id in `GARMIN_PLAN_IDS`. The page uses the Strava connection of that plan. Without a plan, set `STRAVA_REFRESH_TOKEN` to a refresh token that has the `activity:read_all` scope. The token on Strava's API settings page has the scope `read` only: it can read your profile but not your activities.
3. Set `STREAMFIT_CHANNEL_ID` to the number in `go.streamfitness.live/channel/view/<id>`. The class schedule needs it.
4. Redeploy, open `/app/os` and enter the passkey.
5. Connect StreamFit with the bookmark. Do this on a computer:
   1. Under **Connections**, drag the **Connect StreamFit** button to the bookmarks bar of your browser. Ctrl+Shift+B (Cmd+Shift+B on a Mac) shows the bar.
   2. Open `go.streamfitness.live` and sign in to your gym account.
   3. On the StreamFit site, click the bookmark. A new tab opens on your app and shows your StreamFit account.
   4. Select **Connect this account**. The app checks the token with StreamFit, stores it, and starts the import of your gym history.
   5. Do not log out of StreamFit in that browser. The token belongs to that browser session, and a logout ends it. You can close the tab.
6. If the import stops, select **Import gym history** under **Connections**. The import reads all your attended classes in steps and continues from the saved position.
7. Optional, for [Garmin recovery](#garmin-recovery): set `GARMIN_PERSONAL_API_KEY`. Set `OS_RECOVERY_AI=off` if you do not want the recovery values in AI prompts. Then select **Sync** on the page.

#### The StreamFit token

How the bookmark works:

- The bookmark is a small script. It runs only when you click it, and it does its work only on `go.streamfitness.live` and `go.streamfit.com`.
- It reads the four values of your StreamFit sign-in (`access-token`, `client`, `uid`, `expiry`) from that site. Then it opens `/app/os/connect` on your app with the values in the URL fragment (the part after `#`).
- A browser does not send a URL fragment to a server. The page reads the values and removes them from the address bar at once.
- The page does not send the values when it opens. It shows the StreamFit account (the `uid`) that they belong to. It sends them to your app, in one request, only after you select **Connect this account**. Thus a link on another site cannot connect a different account to your app. If the page opens and you did not click the bookmark, close the tab.
- The script and the page send the values to your app only, and to no other site.
- The history of your browser can keep the address that the bookmark opened, and that address has the token values. A page cannot remove a history record. A browser that syncs its history also sends the record to your other devices and to the sync service. So use the bookmark in your own browser profile only. To be safe, delete the `/app/os/connect` entry from the history after you connect. The form on `/app/os/connect` and the env values do not put the token in an address.
- If you are not signed in to your app, the page then asks for the passkey. The values stay on the page until then.
- Your app checks the token with one request to StreamFit. Then it stores the token encrypted (AES-256-GCM) in Redis. It never logs or shows the token.

The life of the token:

- A token stays valid until StreamFit ends the sign-in. In one check, a browser token had about 6 weeks left.
- A logout on the StreamFit site ends the token at once.
- **Connections** shows the date: "Gym token valid until ...". The text is amber when fewer than 7 days are left.
- To renew, sign in on the StreamFit site again, then click the bookmark again. You do not change a hosting setting and you do not redeploy.
- **Disconnect** under **Connections** removes the stored token from your app.

Why the app has no password sign-in: StreamFit's sign-in (email or phone, and a PIN) needs a captcha. A server cannot get a captcha token, and the app does not try to pass the captcha. StreamFit's own AI connector is not open to athlete accounts. So the token of your own browser session is the only way for your app to read your classes.

The other way, without the bookmark:

1. Open `go.streamfitness.live` in your browser and sign in to your gym account.
2. Open DevTools > Application > Local Storage > `https://go.streamfitness.live`.
3. Copy the values of `access-token`, `client` and `uid`.
4. Enter them in the form on `/app/os/connect`. Or set `STREAMFIT_ACCESS_TOKEN`, `STREAMFIT_CLIENT` and `STREAMFIT_UID` to these values and redeploy.

A token that the bookmark or the form stored is used before the env values.

Routes (all need the passkey cookie):

| Route | Use |
|-------|-----|
| `/app/os` | The page. |
| `POST /api/os/sync` | Syncs Strava, does a short gym sync and reads the Garmin recovery data. The page calls it when the data is older than 3 hours and when you select **Sync**. |
| `POST /api/os/gym/sync` | One step of the gym history import. |
| `/app/os/connect` | The page that the **Connect StreamFit** bookmark opens. It also has a form for the three token values. |
| `POST` / `DELETE /api/os/gym/token` | Checks the StreamFit token and stores it encrypted, or removes the stored token. The limit is 10 `POST` calls in one hour. |
| `GET /api/os/log?before=YYYY-MM-DD` | One older page of the log (28 days). |
| `POST /api/os/links` | Stores or removes a "not the same session" decision. |
| `POST /api/os/brief` | Returns Today's notes. It calls the AI only when the inputs of the notes changed, or when you select **Refresh**. |
| `POST /api/os/recovery` | Reads the recovery data from Garmin, then returns the data that the page shows. |
| `POST` / `DELETE /api/os/chat` | Sends a message to the coach, or clears the thread. |

Privacy:

- The page is for the owner only. It does not open by a share link.
- From StreamFit the app stores only your own classes: the class name, the time and the workout text. It never stores coach notes or the scores of other members.
- Gym text is stored and shown as plain text. HTML, images and links are removed.
- The StreamFit token is stored encrypted in your own Redis (the bookmark), or it stays in your environment (the env values). The app sends it to StreamFit only, and never to a log or a page.
- The bookmark gives the token to your app in the address of a new tab. The history of that browser can keep this address. See [The StreamFit token](#the-streamfit-token).
- Garmin recovery data is health data. It is stored in your own Redis, shown only behind `PASSKEY`, and sent to the AI model unless `OS_RECOVERY_AI=off`. See [Garmin recovery](#garmin-recovery).
- Lift records come from your own gym account. The app sends them to the AI model with the gym classes.

Limits:

- StreamFit has no public API and no OAuth. The connector uses the session of your own account, so it can break without notice. Check that the terms of your gym platform permit this use before you connect.
- There is no scheduled sync. The data updates when you open the page or select **Sync**.
- The StreamFit token ends when StreamFit ends the sign-in (about 6 weeks seen), and a logout in the browser that it came from ends it at once. The page then tells you to connect again with the bookmark. The app has no automatic sign-in, because StreamFit's sign-in needs a captcha.
- The bookmark needs a browser with a bookmarks bar, so connect on a computer. The stored token then serves the app on each device.

## What is KV? Storage (Redis)

**KV** = key–value store. The app stores each plan under a key (e.g. `plan:abc123`). We use **Redis** for that (hosted by [Upstash](https://upstash.com)), so plans persist across serverless restarts.

You don't run Redis yourself. Two ways to get the env vars:

1. **From Vercel** – In your Vercel project: **Storage** tab → **Create Database** → choose **Redis** (or **Upstash Redis** in Integrations/Marketplace). Vercel will create the database and add **`KV_REST_API_URL`** and **`KV_REST_API_TOKEN`** to your project.
2. **From Upstash** – Go to [upstash.com](https://upstash.com) → create a Redis database (free tier) → copy **REST URL** and **REST Token** → add them in Vercel **Settings → Environment Variables** as **`KV_REST_API_URL`** and **`KV_REST_API_TOKEN`**.

Vercel also offers **Vercel Postgres** and **Vercel Blob**; this app is built for Redis (simple get/set by plan id). To use Postgres you'd need to change `lib/store.ts` to use SQL instead.

## Deploy to Vercel

1. Push to GitHub and import the repo at [vercel.com/new](https://vercel.com/new).
2. **Framework Preset:** Next.js (auto-detected).
3. Add all env vars above in **Settings → Environment Variables**.
4. Deploy. The root URL (`/`) is the landing page; **`/app/form`** is the plan form.

### Custom domain

To serve the app at your own domain (e.g. `https://running.example.com`):

**1. Strava app configuration**

- Go to [Strava → My API Application](https://www.strava.com/settings/api).
- Under **Authorization Callback Domain**, enter your domain only (e.g. `running.example.com`). No `https://` or path.
- Save.

**2. Vercel**

- In the Vercel project: **Settings → Domains** → add your domain (Vercel will show the DNS records to add).
- **Settings → Environment Variables**: set **`NEXT_PUBLIC_APP_URL`** to your full app URL with no trailing slash (e.g. `https://running.example.com`) for Production (and Preview if desired).
- Redeploy after adding the domain and env var so the new URL is used for OAuth redirects.

**3. DNS**

- At your DNS provider, add the record Vercel shows (usually a **CNAME** pointing to `cname.vercel-dns.com`).
- Wait for DNS to propagate. Vercel will issue SSL for the custom domain once DNS is correct.

## Local dev

```bash
npm install
cp .env.example .env   # fill in KV_*, Strava, PASSKEY, NEXT_PUBLIC_APP_URL
npm run dev
```

Open [http://localhost:3000/app](http://localhost:3000/app) or [http://localhost:3000/app/form](http://localhost:3000/app/form) to use the form.

### Strava "invalid redirect_uri"

Strava requires the redirect URL to match your app settings. Do both:

1. **NEXT_PUBLIC_APP_URL** — Set to your app's full URL with **no trailing slash**, e.g. `https://your-app.vercel.app` or `http://localhost:3000`.
2. **Strava API app** — [Strava → My API Application](https://www.strava.com/settings/api) → **Authorization Callback Domain**: enter **only the domain** (no `https://`, no path), e.g. `your-app.vercel.app` or `localhost`.

The app uses this callback URL: `{NEXT_PUBLIC_APP_URL}/api/auth/strava/callback`. The domain in that URL must match the Authorization Callback Domain in Strava.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). We follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

MIT. See [LICENSE](LICENSE).
