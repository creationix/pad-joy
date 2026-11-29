## Live preview

This repository is served live by revision while you work.

1. If `agent.mjs` is missing, get it: `curl -fsSLO https://revision.studio/_revision/agent.mjs`
2. Run `node agent.mjs --server https://revision.studio` in the background, and read its output.
3. If it prints "to sign in, open <link>", show the user that link and its code, and wait.
   It carries on by itself once they approve.
4. Tell the user the URL from its "live at" line. Leave the agent running: it publishes each save.


## Version

The version is the `<meta name="version">` tag in `index.html`. The game shows it on the start
screen and at the foot of the settings panel. A commit hook stamps it with the UTC date and time;
turn the hook on in a new checkout with `git config core.hooksPath .githooks`. To see what a
site is running: `curl -s <url> | grep 'name="version"'`.
