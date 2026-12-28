# 40C3 session browser

A web app to search, filter and save the sessions of the 40th Chaos Communication Congress (40C3), on desktop and phone. It is a Preact single-page app, built with Bun and hosted on Vercel at <https://ccc-sessions.vercel.app/>, with <https://ccc.papie.sh/> as a second address. The earlier Next.js version is under the git tag `2026-old`.

It works in these browsers and newer ones: Safari and iOS 16.4, Chrome and Edge 111, Firefox 115.

## Run it

You need Bun 1.4.4.

```sh
bun install
bun run dev
```

Open <http://127.0.0.1:3000>. For another port, add `-- --port <port>`.

The dev server loads the real schedule. To work with sample data and a stopped clock instead, open <http://127.0.0.1:3000/?debug=sample>.

### Production build

```sh
bun run build
bun run preview
```

The build goes to `dist/`. The preview serves it on <http://127.0.0.1:3000> with the headers and rewrites from `vercel.json`. It also takes `-- --port <port>`.

The dev server and the preview run the `/api/sessions` function themselves and keep a good answer for 5 minutes. They have no snapshot of the sessions until you run `bun run snapshot`, which writes one into `dist/`; the next build removes it.

### Link preview image

`public/preview.png` is the picture that chat apps and social sites show for a link to the app. Make it again when the design changes, then look at it before you commit it:

```sh
bun run preview-image
```

It needs the Playwright browsers (see [End-to-end tests](#end-to-end-tests)). The sessions in the picture are made up. The texts of the preview are in `index.html`.

### Debug build

```sh
bun run build:debug
bun run preview -- --dir dist-debug
```

The dev server always serves the debug build. It rebuilds `dist-debug/` on each page load, so do not run `bun run build:debug` beside it. The production build fails if debug code or test data gets into it.

| Address | What it shows |
| --- | --- |
| `/debug` | A gallery that links to the scenarios and says what to look for |
| `/?debug=<name>` | The app in one scenario, with sample data and a stopped clock |

Scenario names: `sample`, `loading`, `failed`, `offline`, `challenged`, `partial`, `day-over`, `not-started`, `midnight`, `parallel`, `empty-day`.

You can add `&view=table`, `&view=plan`, `&theme=dark` or `&now=2026-12-27T12:05` (Berlin time).

## Check it

| Command | What it does |
| --- | --- |
| `bun run format` | Formats the files |
| `bun run format:check` | Checks the format |
| `bun run lint` | Lints with Biome |
| `bun run typecheck` | Checks the types |
| `bun run test:unit` | Runs the unit tests |
| `bun run knip` | Looks for unused code and dependencies |
| `bun run test:e2e` | Runs the Playwright tests |
| `bun run test:feed` | Tests the app with the real schedule |
| `bun run test:mutation` | Runs the mutation tests |

### End-to-end tests

Install the browsers once:

```sh
bunx playwright install --only-shell chromium webkit
```

The tests make both builds and serve them on ports 24173 and 24174. To run one suite on other ports, set the first one. The tests also use the three ports after it.

```sh
E2E_PORT=25000 bun run test:e2e -- tests/smoke.e2e.ts
```

`bun run test:e2e` does not use the public schedule feed. To test the app with the real schedule, run:

```sh
bun run test:feed
```

It makes one request to the public feed. Run it before a release or when someone asks for it, not on every push. It can fail because the feed is slow or has changed, even if the code has not.

### Mutation tests

`bun run test:mutation` covers the rules, the data and feed code, and part of the state. It takes several minutes. For one file that has a test beside it:

```sh
bun run test:mutation -- src/core/time.ts
```

Any surviving mutant fails the run. The report is in `reports/mutation/index.html`.

### When the checks run

- On each commit: format and lint of the staged files. `bun install` sets up these Git hooks.
- On each push: `typecheck`, `test:unit` and `knip`.
- On GitHub, for pull requests to `master`: `lint`, `format:check`, `typecheck`, `test:unit`, `knip`, `build` and `test:e2e`. `test:feed` and the mutation tests do not run there.

## How it is put together

| Part | Where |
| --- | --- |
| Rules: search, filters, time, timetable layout, messages | `src/core/` |
| Feed schema and mapping to the app's data | `src/feed/` |
| The `/api/sessions` function | `api/sessions.ts`, which calls `src/feed/handler.ts` |
| State (signals), saved settings and the page address | `src/state/` |
| Data loading and the stored copy of the schedule | `src/data/` |
| Offline support (service worker) | `src/sw.ts`, `src/offline/` |
| Interface for desktop, phone and both | `src/ui/` |
| Styles (plain CSS); design tokens in `tokens.css` | `src/styles/` |
| Debug gallery and scenarios | `src/debug/` |
| Build, dev server and preview | `scripts/` |

## Where the sessions come from

The source is the public schedule feed of the congress:
<https://api.events.ccc.de/congress/2026/schedule.v2.json>

The browser does not read it directly. It asks `/api/sessions`, a function that fetches the feed and maps it.

### Caching

- The function waits up to 100 seconds for the feed. Each running copy of the function asks the feed at most once in 60 seconds, counted from the start of the last attempt, even when that attempt failed. A good answer is reused for 60 seconds after it arrives.
- Requests during an attempt wait for its answer. Between attempts the function repeats the result of the last one from memory. Every 502 has a `Retry-After` header with the seconds until the next attempt may start, at least 1.
- Vercel can run several copies of the function at once. They do not share this limit.
- Vercel's CDN keeps a good answer fresh for 5 minutes. For up to a day after that, it can serve the old answer while it fetches a new one, or when the function fails.
- The browser checks with the server each time and stores the last schedule it got. It waits up to 110 seconds for an answer to begin, longer than the function waits for the feed. After that it gives up when no more data arrives for 55 seconds.
- Slow storage does not hold up the app: after 2 seconds it goes on without the stored copy. If the copy then arrives and is newer than the answer on screen, the app shows it. It also stores it again, unless a look at storage finds an even newer answer from another tab or other sessions are on screen by then. That look may take as long as it needs.
- Each release on Vercel can carry a snapshot, `sessions-snapshot.json`: the sessions as they were at build time. The app asks for it only when it has no sessions to show, and `/api/sessions` has failed or not answered for 5 seconds. It stores the snapshot with a mark, so an answer from the function always replaces it, also on a later visit. Before it writes the snapshot, the app looks at what is stored. If that look takes longer than 2 seconds, the app goes on, and the snapshot is stored when the look ends, unless it finds an answer from the function or other sessions are on screen by then. The snapshot always counts as old data, whatever the device's clock says.
- The app refreshes every 5 minutes while its tab is visible. It also refreshes when the connection comes back, or when you return to the tab more than a minute after the last refresh. A request that is still waiting for its answer to begin can hang on a lost connection. The app silently gives it up and starts a new one when the connection comes back, or when you return to the tab and the request has waited for more than 10 seconds. If it had already asked for the snapshot, and that has failed or its answer has not begun, it asks for the snapshot again too. "Try again" waits for the running request.
- If the data is more than 10 minutes old, the app checks again after about 5, 20 and 60 seconds. It stops as soon as an answer is less than 10 minutes old.
- The production build installs a service worker, so the page also loads without a connection.

### When something fails

The function answers with status 502 if it cannot fetch or read the feed, or if more entries are unreadable than readable. The CDN does not cache that answer.

| Situation | What the visitor sees |
| --- | --- |
| A refresh fails, but there is a schedule to show | The schedule, the time of its data and a "Try again" button |
| A first visit, and the function fails or is slow | The snapshot, shown the same way |
| Offline, with a stored schedule | The same, with "You are offline" |
| Nothing to show | "Sessions could not be loaded", the reason and a button to try again |
| The hosting firewall blocks the request | A "Reload" button |
| Some entries in the feed are unreadable | The other sessions, a count of the missing ones and a list of them |

## Deployment

A push to `master` releases the app on Vercel. `vercel.json` sets:

- the install command, the output folder `dist` and the Bun version on Vercel (1.4.x);
- Fluid compute for the function, so that one running copy can answer several requests at once;
- the build command, which also runs `bun run snapshot`. That reads the feed for up to 3 minutes. If the feed does not answer, the release has no snapshot, and the build goes on;
- a time limit of 120 seconds for `api/sessions.ts`, and Frankfurt (`fra1`) as its region, near the feed and the visitors;
- a rewrite that serves the app for page addresses;
- a Content Security Policy that allows only the app's own host (and `data:` images), `nosniff` and no referrer;
- a browser lifetime of one hour for the files in `/assets/`, and a check on every load for the page, the service worker and the snapshot.

## Privacy

- The app loads everything, including fonts, from its own host. The Content Security Policy enforces this.
- The app has no analytics and no tracking.
- Saved sessions and settings stay in your browser.
- Links to a session leave the app for its page on the congress hub. The app sends no referrer with them.

## Licences

The fonts are under the SIL Open Font License 1.1: [Atkinson Hyperlegible Next](public/licenses/LICENSE-Atkinson-Hyperlegible-Next.txt) and [Jersey 10](public/licenses/LICENSE-Jersey-10.txt).

The sort arrow in the table is from [Lucide](public/licenses/LICENSE-Lucide.txt), under the ISC License.

The photograph of John Paul II behind the panels is [a White House photograph from 1987](https://commons.wikimedia.org/wiki/File:Pope_John_Paul_II_(1987).jpg), in the public domain, cut out of its background.

The photograph of him looking through his hands at the foot of the sidebar was supplied without a source, and its rights are not cleared.
