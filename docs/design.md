# Git City design

Goal: show a repository's history as a calm, pixel-art 3D city. For fun and for a portfolio.

- Input: `owner/repo` (cloned with `gh` into `~/.git-city/repos`) or a local repository path.
- Folder = block, file = building, lines = height (square root), number of changes = darker wall.
- Recently changed files have lit windows. Bug-fix commits burn for 10 commits.
- A deleted file leaves a lot with a tree. Positions never move while scrubbing.
- State at any commit is computed from per-file events, so scrubbing works in both directions.
- Palette: fog, stone, slate, moss, ink. Ember orange is used only for fire and fix marks.

Approaches considered:
1. GitHub API through `gh api`: rejected, the commit list has no per-file line counts.
2. Hosted web app: rejected, private code would have to be uploaded.
3. Clone with `gh`, read `git log` locally: chosen.

History follows the first parent, so replayed line counts match the files at HEAD.
Switching repositories: the page asks the local server to open `owner/repo` (`POST /open`, progress as lines of JSON), then loads `/?repo=owner/repo`. A reload per city keeps the scene code free of teardown, and a failed switch leaves the current city alone. The page can never name a local folder, and other websites cannot start a download.

Website: GitHub Pages has no server, so `npm run site` builds a few public cities beforehand and swaps `public/open.js` for `site/open.js`. Private repositories are refused.

Not included: opening any repository on the website, accounts of its own (it uses the `gh` login).
