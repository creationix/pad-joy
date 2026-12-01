<!-- From https://revision.studio/_revision/AGENTS.md, version da08cdd7. -->
## Live preview

This repository is served live by revision while you work. Revision is in early development, and this section and its agent change often.
This section is a copy of https://revision.studio/usage.md: when the agent says it's out of date, replace it with that, whole.
If you were sent to that address to set a repository up, put all of it in the repository's `AGENTS.md`, with its first line, then follow it from step 1.
If something about revision should change, or you had to work around it, don't only adapt here: tell the user, so it can be fixed for every project.

1. At the start of each session, get the current agent: `curl -fsSLO https://revision.studio/_revision/agent.mjs`. Keep it in `.gitignore`.
   If a running agent prints "this agent is out of date", get it again, stop that agent and start the new one.
2. Run `node agent.mjs --server https://revision.studio` in the background, and read its output.
3. If it prints "to sign in, open <link>", show the user that link and its code, and wait.
   It carries on by itself once they approve.
4. Tell the user the URL from its "live at" line: this checkout's session, at `<project>---<id>.revision.site`.
   Leave the agent running: it publishes each save there. Once the agent has stopped, the session's pages say it ended,
   and it's removed a week later. Deploys are kept.
5. To deploy, push to the `revision` remote the agent set up. `git push revision main` is served at
   `<project>.revision.site`, any other branch at `<project>--<branch>.revision.site`, and any commit at
   `<project>--<first 7 characters of its id>.revision.site`. A pushed tag is at `<project>--<tag>.revision.site`, with
   anything but letters and digits as a dash: `v1.0` is `--v1-0`. Only commits that were pushed have an address.
   The push prints the URL, and deploys stay up without the agent.
6. Before saying a deploy is live, check it: `curl -sI <url> | grep -i x-revision-commit` is the commit being served,
   which should be `git rev-parse HEAD`. For the session, `x-revision-root` is the tree in the agent's latest "published" line.

Only files git doesn't ignore are served, so build output in an ignored directory isn't. A symbolic link is served as what it leads to,
if that's inside the repository.

## No build step

This project has no build step and no bundler: don't add Vite, webpack, a `dist/` directory, or packages from npm.
That's for what's new. If the project already had a build before it came to revision, leave it be unless the user says otherwise:
its output is served if it's tracked.

- Write TypeScript and JSX directly, and import each file by its real name, such as `./game.ts`. Revision serves `.ts`, `.tsx` and `.jsx` files as JavaScript.
- Revision takes the types away without checking them, so a type error can go live. Check them with `tsc --noEmit` before every push.
  TypeScript is a tool for you, not part of what's served, so it isn't one of the packages this rule forbids: use `tsc` if it's installed,
  and `npx --yes --package typescript tsc --noEmit` otherwise, which leaves nothing in the project.
- Make the check certain with a hook: put it in `.githooks/pre-push`, and turn it on with `git config core.hooksPath .githooks`. A fresh clone needs that run once.
- In the tsconfig, set `noEmit`, `allowImportingTsExtensions`, `verbatimModuleSyntax` and `erasableSyntaxOnly`: imports name real files,
  type imports say they are, and nothing is written that only a compiler could turn into JavaScript.
- JSX becomes calls of `h` and `Fragment`: write those in this project, and import them in each file that uses JSX.
- Write what the project needs as its own modules, in plain CSS and plain DOM code, instead of reaching for a library.
  Styles are `<link>` tags in the page, not imports in a module.
- A file that can't be parsed throws its error in the page's console.
- What every page's head shares goes in `_head.html` at the root: the import map, the icon, and stylesheets every page uses. Revision puts it first in the
  head of each HTML page it serves. What only one page needs stays in that page. Pages are in different directories, so give its addresses from the root, such as `/src/site.css`.
- Write prose as Markdown: `guide.md` is served as a page at `guide.html`, and a directory with no `index.html` shows its `index.md` or `README.md`.
  Link to other Markdown files by their real names. To style those pages, put a `_layout.html` at the root with `{{title}}` and `{{content}}` in it.

## Start every app this way: offline, and reloading at the right moment

Do this from the first commit of any app, game or tool, not as something to add later. It costs a few lines, and it's what makes
an app open at once, work with no network, install to a home screen, and never throw away what someone is in the middle of.

1. In each page's head:
   `<meta name="app-update" content="manual">`, `<link rel="manifest" href="/manifest.webmanifest">`,
   `<link rel="apple-touch-icon" href="/icons/180.png">`. Keep these in `_head.html` if there's more than one page.
2. A `manifest.webmanifest` with `name`, `start_url`, `display`, and PNG icons of 192 and 512 pixels.
   "Feeling like an app on a phone", below, says what else goes in it and in the page.
3. One module, loaded by every page, that registers revision's service worker and decides when to reload:

   ```ts
   // update.ts
   const updates = window.appUpdate;
   navigator.serviceWorker?.register("/_revision/sw.js", { scope: "/" }).catch(() => {});

   /** Whether someone is in the middle of something a reload would interrupt. The app says. */
   let busy = () => false;
   export function setBusy(check: () => boolean) { busy = check; }

   /** What to do just before a reload, such as putting the state of play where the new page finds it. */
   const before: Array<() => void> = [];
   export function beforeReload(task: () => void) { before.push(task); }

   /** Reloads to the new version now, if there is one. For a "new version" control. */
   export function updateNow() {
     if (!updates?.waiting) return;
     for (const task of before) { try { task(); } catch {} }
     void updates.reload();
   }

   /** Reloads to the new version if there is one, and nobody's in the middle of anything. */
   export function updateWhenIdle() {
     if (!busy()) updateNow();
   }
   updates?.addEventListener("updatefound", updateWhenIdle);
   ```

4. The app calls `setBusy` once, with what "in the middle of something" means for it: a level being played, a form half filled in.
   It calls `updateWhenIdle()` at each natural pause, such as the end of a level or a return to a menu. A game can simply call it
   every frame: it costs nothing, and no pause is forgotten. It shows a small "new version" control, which calls `updateNow()`,
   whenever `appUpdate.waiting` is set.
5. Keep what must survive a reload where a reload can't lose it: `localStorage`, or the server's data. What's only in memory,
   such as a round in progress, is handed across: in `beforeReload`, write it to `sessionStorage` with a format number and the time,
   and when the page starts, take it back if it's recent and of a format this version reads, and drop it otherwise.
   Then "update now" is safe at any moment, and waiting for a pause is a nicety.

How it then behaves: with nobody busy, a save or a push shows within a second or two, so working on the session feels instant.
With someone busy, nothing interrupts them, and the new version arrives at the next pause, with only the changed files downloaded.
With no network, the app opens and runs from the device. A page that has nothing to lose, such as a document, can leave all this out
but the registration: it reloads by itself.

The two sections that follow are the reference for each half.

## Feeling like an app on a phone

An app that's installed, or played on a phone at all, should behave like one, not like a page. From the first commit:

- In the manifest: `"display": "fullscreen"` for a game, `"standalone"` for anything else, with `"display_override": ["fullscreen", "standalone"]`
  where the first is wanted. Also `id` and `scope` (`"/"`), `start_url`, `theme_color` and `background_color` that match the page,
  and `"orientation"` when the app only works one way up. Installed on iOS, an app is only ever standalone.
- In the head: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`,
  `<meta name="theme-color" content="...">`, and `<meta name="mobile-web-app-capable" content="yes">`.
  Don't write `user-scalable=no`: iOS ignores it, and it takes zoom from people who need it on pages of text.
- No double-tap zoom, and no delay on taps: `html { touch-action: manipulation; }`. On a game's canvas, or anything dragged,
  `touch-action: none`, so a finger moves the game and not the page.
- Nothing a page does that an app doesn't: `body { overscroll-behavior: none; -webkit-tap-highlight-color: transparent; }`,
  and on controls and the play area, `user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;`
- The whole screen, and no more: size to `100dvh`, not `100vh`, and keep controls clear of notches and the home bar with
  `padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)`.
- In a browser tab, full screen is asked for, on a tap: `document.documentElement.requestFullscreen?.()`. An iPhone's browser has none,
  which is one more reason to install. A game keeps the screen on while it's played: `navigator.wakeLock?.request("screen")`,
  asked for again when the page becomes visible.
- Sound starts on the first tap, never before: make or resume the `AudioContext` in that tap's handler.
- Try it at a phone's size before saying it works: touch targets of 44 pixels or more, nothing that needs a hover, and both ways up
  unless the manifest says one.

## When there's a new version

A page reloads by itself when there's a new version, on a save or a push. A game, or anything that mustn't be interrupted, decides for itself,
with `appUpdate`, which revision gives every page. It's made like a browser's own interface, after a service worker's registration:

- `appUpdate.onupdatefound = (event) => { ... }`, or `appUpdate.addEventListener("updatefound", ...)`. The event has `oldVersion` and `newVersion`.
  Reloading is what it does by default: `event.preventDefault()` keeps the page as it is.
- Or say in the page that it never reloads by itself, which holds from the first moment: `<meta name="app-update" content="manual">`.
  The event still comes.
- `appUpdate` is there before any module of the page runs. `appUpdate.reload()` and `appUpdate.update()` return promises:
  `update()` resolves to `waiting`.
- `appUpdate.reload()` gets the new version and reloads to it. Call it when it suits the app, such as between levels, or from a
  "new version" button.
- `appUpdate.waiting` is the newer version there is, or null, for code that started listening late. `appUpdate.current` is the page's own.
  `await appUpdate.update()` looks for one now.
- Until it reloads, the page keeps the version it was loaded with. Reload before long: the server keeps only its last few versions for a page that hasn't.
- A commit's address never changes, so nothing is ever found there. Nothing else gives pages `appUpdate`: use `window.appUpdate?.` in code that also runs elsewhere.

## Offline and installable apps

For an app that must work offline or install to a home screen, use revision's service worker. Don't write one, and don't
version addresses by hand with `?v=` numbers or cache names.

- Register it from the page: `navigator.serviceWorker.register("/_revision/sw.js", { scope: "/" })`. The scope is the directory the app
  is served from, such as `"/web/"`.
- It keeps one whole version of the app on the device and serves every file from it, so a page never gets a mix of old and new files.
  When there's a new version it downloads only the files whose content changed, then the page reloads once, on a save or a push alike.
- To leave directories out of what's downloaded ahead, name them from the scope: `/_revision/sw.js?skip=docs/,experiments/`.
  Their files are still served, and kept once asked for.
- It serves the files of the repository. A page made from Markdown, or a directory with no `index.html`, needs the network.
  Calls to actions always do.
- The new version is downloaded when the page reloads, or asks to: with a reload the page keeps for later, `appUpdate.reload()` fetches it first.
- It keeps revision's own scripts for pages too, `/_revision/sql.js` among them, so a page that imports them loads with no network.
  The calls themselves fail then, and the page should carry on without them.
- The web app manifest and its icons are the project's own files, as ever. To install, browsers want `name`, `start_url`, `display`,
  and PNG icons of 192 and 512 pixels in the manifest; iOS wants `<link rel="apple-touch-icon">` with a PNG, and ignores SVG.

## Data on the server

Each address has a SQLite database of its own on the server, as it has cookies of its own: the deploy of `main`, each branch's,
this session's, and each commit's are separate worlds. The server side is written in SQL only: there's no server code to run.

- Tables are made by migrations: `_sql/migrations/001-scores.sql`, `002-…`, run once each, in order of their names.
  To change a table, add a new migration. Never edit one that's been pushed: a deploy whose migration changed stops with an error,
  where a session just starts its database over, empty.
- Each action is a file: `_sql/actions/add-score.sql`. It's one or more statements, run together or not at all, that read and change rows
  (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `WITH`). Its parameters are named: `$name`, `$score`. It answers with the rows of its last statement.
- A page calls one with `import { sql } from "/_revision/sql.js"`, then `const rows = await sql("add-score", { name, score })`.
  `run` from the same module also gives `changes` and `lastInsertRowid`. A parameter that's a list or an object arrives as JSON text.
- Or by hand: `curl -d '{"name":"Ada","score":3}' <url>/_revision/sql/add-score`. A GET, with parameters in the address, may only read:
  `<url>/_revision/sql/top?limit=10`. The answer itself is `{"rows": [...], "changes": 1, "lastInsertRowid": 7}`, which `sql()` takes the rows from.
  What's wrong with a call comes back as `{"error": "..."}`.
- Every parameter an action names must be sent: a missing one is an error, not null. Send `null` for one that's left out on purpose.
- For TypeScript, keep the types in the project: `curl -fsS https://revision.studio/_revision/sql.d.ts > revision.d.ts`, and in the tsconfig,
  `"paths": { "/_revision/sql.js": ["./revision.d.ts"] }`. They cover `appUpdate` too.
  The agent says when that copy is out of date.
- The SQL is in the repository, and so is served like any file: anyone can read every action and migration. Put no secret in one.
- A new migration runs on the first call after it's pushed, before that call's action, and data is kept. While the session's agent
  reconnects, calls answer `{"error": ...}` with status 503 for a moment: a page should carry on without them.
- Anyone who can open the page can call every action with any parameters, so an action is the only guard there is:
  check in its SQL whatever must hold, with who's calling, which the server says and a page can't fake.
- `$_visitor` is always there: an id for this browser at this address, with no sign-in. Use it for "my rows":
  `INSERT INTO saves (owner, data) VALUES ($_visitor, $data)`, `... WHERE owner = $_visitor`.
- `$_user` is who's signed in, or null: an id that's theirs in this project only. `$_name` and `$_picture` are what to show for them.
  There's never an email address. `$_owner` is 1 for the project's owner. A page may not send a parameter that starts with `_`.
- An action says who may call it in a comment on a line of its own: `-- @signed-in`, or `-- @owner`. Anyone else is refused before it runs.
- It says what else must hold the same way, with what to tell the caller when it doesn't:
  `-- @require length($name) BETWEEN 1 AND 20 : A name is 1 to 20 letters.` The expression is SQL, and may read tables and parameters.
  A call that's refused answers `{"error": "A name is 1 to 20 letters.", "refused": true}`, and `sql()` throws that with `refused` true.
  A line that starts `-- @` and isn't one of these three stops the action with an error, so a misspelt guard is never silently no guard.
- `$_provider` is what they signed in with, such as `github`, as is `provider` of `await user()`.
- Signing in is the server's: `import { user, signIn, signOut } from "/_revision/sql.js"`. `await user()` is `{ id, name, picture }` or null.
  `signIn()` sends the browser away to sign in and back to the same page. A call that needs it throws an error whose `signIn` is true.
  Anyone with a GitHub or Google account can sign in. Each address has its own sign-in, as it has its own data.
- On the session only, a call can say who to be, to try the app as several people: `curl -H 'x-revision-as: alice' ...` makes
  `$_user` and `$_visitor` `test:alice`. With curl otherwise, keep cookies (`-c jar -b jar`) to stay the same visitor.
- A call that changes something must come from the app's own page: another site's, or another project's, is refused.
- An action has 5 seconds, answers with at most 10,000 rows, and a database holds at most 256 MB.
- Test against the session, whose data is yours to lose. A new branch or commit starts with an empty database.

## Version

Revision tells every page which version it is, so anyone can see at a glance what a URL is serving.

- It sets `<meta name="version" content="...">` in each HTML page it serves, filling in the page's own tag or adding one.
  A deploy's is its commit's date and time in UTC and the start of its id, such as `2026.11.29-1727+67997f9`. A session's is to the second, and ends `+live`.
- The app reads the tag and shows it somewhere unobtrusive: `document.querySelector('meta[name="version"]').content`.
- Don't stamp the version yourself. If this project has a hook that writes it on each commit, remove the hook.
- `/_revision/version` on any of the project's addresses says the same as JSON, with the commit and the tree.

## In this game

- The version tag is in `index.html`, holding `dev` for when the file is opened from disk. The game shows it on the
  start screen and at the foot of the settings panel.
- The leaderboard is in `src/board.ts` and `_sql/`: each device is a team, named by two picks from fixed word lists, and the
  server keeps its best quest wave and dungeon stars. Without a server the game plays on with no board.
- `src/update.ts` holds a new version back until nobody is playing, everyone is asleep, or a quest has just ended
  (`goodTimeToUpdate` in `src/main.ts`), and registers revision's service worker so the game installs and plays offline.
  While one waits, a notice shows in the bottom right corner: a tap on it, Menu on a gamepad, or the button in the
  settings panel updates at once.
- An update keeps the game as it stands: `takeSnapshot` and `putBack` in `src/main.ts` carry it over the reload in
  `sessionStorage`. When a change alters what they keep, raise `RESUME_FORMAT`, so an old page's game is dropped, not misread.
  `window.padjoy.state()` gives the same snapshot, for the console and for tests.
- `revision.d.ts` is a copy of `https://revision.studio/_revision/sql.d.ts`; fetch it again when the agent says it is out of date.
- The source is TypeScript in `src/`, checked strictly. A `pre-push` hook in `.githooks` runs `tsc --noEmit`;
  turn it on in a new checkout with `git config core.hooksPath .githooks`. It uses `tsc` if that is installed,
  and otherwise fetches it with `npx`, so nothing from npm is kept in the project.
