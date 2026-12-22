# Git City

Turns a git repository's history into a pixel-art city you can play like a film.

**[Visit the Express and React cities](https://itzalexzprime.github.io/git-city/)**, or build one from any repository on your own computer:

```
git clone https://github.com/itzalexzprime/git-city
cd git-city
npm install
node bin/git-city.js expressjs/express
node bin/git-city.js path/to/a/local/repo
```

Needs Node 22+ and git. For your own list and private repositories, install the [GitHub CLI](https://cli.github.com) (`gh`) and press **Sign in with GitHub** in the switcher: it copies a one-time code and opens GitHub, where you paste and approve it. On Windows, **Sign in with PowerShell** does the same in a PowerShell window. Everything runs on your computer. GitHub repositories are cached in `~/.git-city/repos`.

| In the city | In the repository |
| --- | --- |
| Block | Folder |
| Building | File; taller has more lines, darker changes more often |
| Lit windows | Changed recently |
| Fire | A bug-fix commit touched it, judged by words in the commit message |
| Tree | A file was deleted here |

Press **Switch city** to open another repository: pick one of yours, or type any `owner/repo` or paste a GitHub link. Each city has its own address (`/?repo=owner/repo`), so Back, reload and several tabs work.

Drag to turn, scroll to zoom, click a building for details, press space to play or pause.

The history follows the main branch, so a merged pull request counts as one commit. Lockfiles, minified files and binary files are left out.

Tests: `npm test`. Website: `npm run site` builds `dist/`, which is published on the `gh-pages` branch. It holds only the public repositories listed in `scripts/build-site.js`.

## Credits

Street Tree, Pine Tree and Campus Lamp Post by [Polyfork](https://polyfork.dev), CC BY 4.0, recolored. Fonts: Pixelify Sans and Atkinson Hyperlegible Next, SIL Open Font License.
