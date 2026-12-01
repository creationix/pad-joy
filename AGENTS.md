<!-- From https://revision.studio/_revision/AGENTS.md, version 86ca8eb1. -->
## Live preview

This repository is served live by revision while you work. This section is a copy of https://revision.studio/usage.md, and it's short on purpose:
what's here always holds, and the rest is read from revision when it's needed. When the agent says this copy is out of date, replace it
with that address's, whole. If you were sent there to set a repository up, put all of it in the repository's `AGENTS.md`, with its first
line, then follow it from step 1.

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

## What always holds

- **No build step.** No bundler, no Vite, no `dist/`, no packages from npm in what's served: write TypeScript and plain CSS, and the
  project's own modules. A build the project had before it came here is left alone.
- **Offline first, from the first commit.** Every app registers revision's service worker, and reloads to a new version when nobody's in
  the middle of anything.
- **An app, not a page, on a phone.** Anything touched or installed follows the phone practices.
- **Data is SQL on the server, a database to each address.** No server code. Every action is public, so its SQL is its only guard.
- **Check before saying it's live,** as step 6 says, and try what matters in a real browser: with the service worker in charge, after a save.
  What involves signing in isn't tested until a person has clicked through it.
- **It must run without revision too,** if the project is ever opened from a plain copy: `window.appUpdate?.`,
  `navigator.serviceWorker?.register(...).catch(() => {})`, and `import("/_revision/sql.js")` inside a `try`.
- **A budget for the code.** The project's own code is counted, and a change that grows it past its budget is made simpler, or the
  budget is raised where the user sees it.
- **Say what you worked around.** If something about revision should change, or you had to adapt to it, tell the user, so it's fixed
  for every project.

## Read these when they're needed

Each is one page. Read it before the work it's about, not all of them at the start.

- https://revision.studio/usage/changes.md: what changed in revision, newest first. Read at the start of each session, down to the date you last did.
- https://revision.studio/usage/build.md: TypeScript, JSX, Markdown pages, the shared head, the version every page is told. Before writing code.
- https://revision.studio/usage/offline.md: the starting pattern in full, `appUpdate`, the service worker, installing. Before the first page.
- https://revision.studio/usage/phone.md: the manifest, touch, full screen, sound. Before anything that's touched.
- https://revision.studio/usage/data.md: migrations, actions, who's calling, signing in, what belongs to an address and what to a project.
  Before storing anything.
- https://revision.studio/usage/practices.md: the code budget, and how to keep a project small. When the project has more than a few files.
- https://revision.studio/usage/all.md: all of them together.

## In this game

- The version tag is in `index.html`, holding `dev` for when the file is opened from disk. The game shows it on the
  start screen and at the foot of the settings panel.
- The leaderboard is in `src/board.ts` and `_sql/`: each device is a team, named by two picks from fixed word lists, and the
  server keeps its best quest wave and dungeon stars. Without a server the game plays on with no board.
- `src/update.ts` holds a new version back until nobody is playing, everyone is asleep, or a quest has just ended
  (`goodTimeToUpdate` in `src/main.ts`), and registers revision's service worker so the game installs and plays offline.
  While one waits, a notice shows in the bottom right corner: a tap on it, Menu on a gamepad, or the button in the
  settings panel updates at once.
- In Safari on an iPhone or iPad, with the game not yet on the home screen (`canInstallOnIos`), the start screen and the
  settings panel say how to install it; the panel also mentions Guided Access.
- An update keeps the game as it stands: `takeSnapshot` and `putBack` in `src/main.ts` carry it over the reload in
  `sessionStorage`. When a change alters what they keep, raise `RESUME_FORMAT`, so an old page's game is dropped, not misread.
  `window.padjoy.state()` gives the same snapshot, for the console and for tests.
- `revision.d.ts` is a copy of `https://revision.studio/_revision/sql.d.ts`; fetch it again when the agent says it is out of date.
- The source is TypeScript in `src/`, checked strictly. A `pre-push` hook in `.githooks` runs `tsc --noEmit`;
  turn it on in a new checkout with `git config core.hooksPath .githooks`. It uses `tsc` if that is installed,
  and otherwise fetches it with `npx`, so nothing from npm is kept in the project.
- The viewport keeps `user-scalable=no`, against revision's general advice to leave zoom to the reader: this is a full-screen
  game for a toddler with no text to read, where a pinch that zooms the page is the hazard.
- The code has a budget, in `code-budget.json`, counted over `src/` by `code-budget.mjs` (a copy of
  `https://revision.studio/_revision/code-budget.mjs`). The `pre-push` hook runs it after the type check. When it fails,
  make something simpler first; `node code-budget.mjs --update` is for growth that is meant, and its change goes in the
  same commit. `node code-budget.mjs --show` says where the code is: nearly all of it is `src/main.ts`.
- The type check also refuses unused imports, locals and parameters, so code a change made unnecessary is found.
