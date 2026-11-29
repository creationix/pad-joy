## Live preview

This repository is served live by revision while you work. Revision is in early development, so keep its agent current.

1. If `agent.mjs` is missing, or more than a few hours old, get it again: `curl -fsSLO https://revision.studio/_revision/agent.mjs`.
   Keep it in `.gitignore`. If a running agent prints "this agent is out of date", get it again, stop that agent and start the new one.
2. Run `node agent.mjs --server https://revision.studio` in the background, and read its output.
3. If it prints "to sign in, open <link>", show the user that link and its code, and wait.
   It carries on by itself once they approve.
4. Tell the user the URL from its "live at" line: this checkout's session, at `<project>---<id>.revision.site`.
   Leave the agent running: it publishes each save there.
5. To deploy, push to the `revision` remote the agent set up. `git push revision main` is served at
   `<project>.revision.site`, any other branch at `<project>--<branch>.revision.site`, and any commit at
   `<project>--<first 7 characters of its id>.revision.site`. The push prints the URL, and deploys stay up without the agent.
6. Before saying a deploy is live, check it: `curl -sI <url> | grep -i x-revision-commit` is the commit being served,
   which should be `git rev-parse HEAD`.

Only files git doesn't ignore are served, so build output in an ignored directory isn't.

## No build step

This project has no build step and no bundler: don't add Vite, webpack, a `dist/` directory, or packages from npm.

- Write TypeScript and JSX directly, and import each file by its real name, such as `./game.ts`. Revision serves `.ts`, `.tsx` and `.jsx` files as JavaScript.
  It takes the types away without checking them, so check them yourself with `tsc --noEmit`.
- JSX becomes calls of `h` and `Fragment`: write those in this project, and import them in each file that uses JSX.
- Write what the project needs as its own modules, in plain CSS and plain DOM code, instead of reaching for a library.
- A file that can't be parsed throws its error in the page's console.
- Write prose as Markdown: `guide.md` is served as a page at `guide.html`, and a directory with no `index.html` shows its `index.md` or `README.md`.
  Link to other Markdown files by their real names. To style those pages, put a `_layout.html` at the root with `{{title}}` and `{{content}}` in it.

## Version

The app shows which version it is, so anyone can see at a glance what a URL is serving.

- Keep the version in one place: a `<meta name="version" content="...">` tag in the page's HTML, or the equivalent in this app's build.
  The app reads it from there, and shows it somewhere unobtrusive.
- Stamp it on every commit, as the UTC date and time (`date -u +%Y.%m.%d-%H%M`), with a hook in `.githooks/pre-commit`,
  turned on with `git config core.hooksPath .githooks`. A fresh clone needs that run once.
- The live session shows the stamp of the last commit, not of unsaved work.

In this game the tag is in `index.html`; the version shows on the start screen and at the foot of the
settings panel. To see what a site is running: `curl -s <url> | grep 'name="version"'`.
