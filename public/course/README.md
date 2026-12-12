# 3D course pages

One engine shows every race. A race is one data file.

- `index.html`, `course.css`, `engine.js`: the shared page. They have no race content.
- `races/<slug>.json`: the data for one race.

The engine reads the slug from the address: `/race/<slug>`, `/<slug>` (through a rewrite in `vercel.json`), or `/course/index.html?race=<slug>`. A slug that starts with `u-` loads from `/api/course/<slug>`.

## Pages that visitors make

A visitor can make a page for a race at `/app/course`. The visitor gives a GPX file and links, files or text with the aid stations. `POST /api/course` builds the map, asks the AI for the race basics and the aid stations, and saves the data in Redis. The page is at `/race/<id>`, and the id starts with `u-`.

- Each visitor can make 5 pages in a day. The AI call also counts against the Gemini limits in `lib/gemini.ts`.
- The server opens public web addresses only.
- The shared code is in `lib/course/`. The two scripts below use the same code.

## Add a race

1. Add `races/<slug>.json`.
2. Add the race to `races/index.json`. The homepage lists the races in that file.
3. Open `/race/<slug>`.

To test on your computer, run `python3 -m http.server 4173 --directory public` and open `http://localhost:4173/course/index.html?race=<slug>`.

## Import the race basics and the aid stations

The importer reads a race web page, a PDF, a spreadsheet or a document. It asks the AI for the race basics and the aid station list, and writes them to `races/<slug>.json`.

```bash
npm run import-race -- <slug> <url or file> [<url or file> ...] [--race "50 mile"] [--dry-run]
```

- A source is a URL or a file: `.html`, `.pdf`, `.xlsx`, `.docx`, `.csv`, `.txt` or `.md`. A shared Google Doc or Google Sheet link also works.
- Give more than one source when the data is in more than one place.
- `--race` names the distance when a source describes more than one race.
- `--dry-run` shows the result and writes no file.
- The importer needs `GEMINI_API_KEY` in `.env`, the same key as the app.

The importer changes only the race basics, `stops` and `sources`. It keeps the map data and the course content. When the stop list has the same stops as before, it also keeps the position, climb, descent and note of each stop.

Read the result before you publish it. The importer lists each value that was missing or unclear.

## Make the map data from a GPX file

The map tool reads a GPX file and writes `track`, `terrain` and `roads` to `races/<slug>.json`. It keeps all other fields. It also lists the waypoints of the GPX file, because a race GPX often has the aid stations.

```bash
npm run build-race-map -- <slug> <file.gpx> [--water <metres>] [--no-roads] [--dry-run]
```

- The terrain comes from the public Terrarium elevation tiles. The roads come from OpenStreetMap.
- `--water` is the surface level of a lake or the sea next to the course. Use it when the tool tells you that the terrain goes far below the track.


`races/iat50.json` is the reference example.

### Race basics (from the race website or a document)

| Field | Required | Description |
| --- | --- | --- |
| `slug`, `name` | yes | The address name and the display name. |
| `location` | no | For example, `"Kettle Moraine, WI"`. |
| `units` | no | `{ "dist": "mi" or "km", "elev": "ft" or "m" }`. The default is miles and feet. |
| `distance` | yes | The official distance, in `units.dist`. |
| `climb` | no | The total climb, in `units.elev`. |
| `start`, `limit` | no | Clock times, 24-hour `"HH:MM"`. Use hours of 24 or more for the next day. |
| `legClimb` | no | Set it to `false` to hide the climb and descent of each leg. Use it when the altitude in the track is poor. |

### `stops` (from the race website or a document)

List the start first and the finish last. List a stop one time for each visit.

| Field | Required | Description |
| --- | --- | --- |
| `id` | yes | The short label, for example `"AS3"`. |
| `name` | yes | The station name. |
| `dist` | yes | The official distance at the stop. |
| `lat`, `lon` | no | Without them, the stop goes on the track at its share of the distance. |
| `pct` | no | The share of the track distance, 0 to 1. The default is `dist / distance`. |
| `cutoff` | no | A clock time, as for `start`. |
| `services`, `crew` | no | Short text, for example `"Fluids & food"` and `"No crew"`. |
| `dropBag` | no | The drop bag number. |
| `turnaround` | no | `true` at a turnaround. |
| `gain`, `loss` | no | Climb and descent from the stop before, in `units.elev`. Without them, the engine measures the track. |
| `note` | no | One or two sentences for the side panel. |

### Map data (from a GPX file and map tools)

| Field | Required | Description |
| --- | --- | --- |
| `track` | yes | `[[lat, lon, altitude in metres], ...]` in course order. |
| `terrain` | yes | The elevation grid: `w`, `h`, the bounds `lon0`, `lon1`, `lat0`, `lat1`, and `data` (base64, row 0 at the north edge). Elevation in metres = `min + value * step`. Set `bits` to `16` for little-endian 16-bit values. `colorRange` and `exaggeration` are optional. `water` is the surface level of a lake or the sea, in metres; the page shows ground at that level as water. |
| `roads` | no | `packed` is base64 uint16: class (0 local, 1 county, 2 highway), point count, then lat and lon offsets from `lat0`, `lon0` multiplied by `scale`. `labels` and `localLabels` are `[name, lat, lon]`. |

### Course content (optional)

| Field | Description |
| --- | --- |
| `kinds` | The colours of the course line: `{ key, label, color }`. They also make the legend. |
| `sections` | The course in order: `{ kind, name, to }`. `to` is `{ "stop": n }` or `{ "landmark": n, "pass": n }`. The last section has no `to`. Without `sections`, the line has one colour. |
| `landmarks` | Named places: `{ name, label, lat, lon, passes }`. Each pass is `{ "between": [stop, stop], "note" }`. |
| `parts` | The summary cards: `title`, `lede`, `items` (`name`, `kind`, `range`, `length`, `gain`, `fromStop`, `text`) and `climbBars` (`label`, `gain`, `kind`). |
| `ground` | `title` and `items` (`title`, `text`). |
| `aidNote`, `credits`, `sources`, `description`, `loadingText`, `accent` | Page text, source links and the accent colour. |

The engine shows all text as plain text. HTML in a data file does not run.
