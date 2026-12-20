# Website scripts

The Pages workflow uses Node.js 22.16.0 and runs:

```text
npm ci
npm test
npm run build
npm run audit:release
npm run check:pages
```

- `build.cjs` copies the website's public pages into `dist/` (rule: `public-files.cjs`) and publishes the Trinkey configurator (`trinkey-public.cjs`).
- `audit-release.cjs` scans `dist/` for private or development files, secrets, personal paths and oversized files.
- `check-pages.cjs` checks every link in `dist/`. Links into Benny's Hub (`/bennyshub/`) or a game's own site (`/<repo>/`) are checked in those repos; add a new game repo to its `OTHER_SITES` list before the website links to it.
- `serve.cjs` (`npm start`) previews the website at http://127.0.0.1:4173/, with `../bennyshub` at `/bennyshub/` and each `../GAMES/<repo>` at `/<repo>/` when those folders exist.
- `check-nancy-games.cjs` is a local browser check of games and SwitchedGames pages. It still loads games from their old hub folders and needs updating to the new layout before it is used again.
- `backup-site.py <source> <destination>` makes and verifies a local backup, including Git history and uncommitted files.

Benny's Hub's own scripts (Companion packaging, offline library, browser checks) live in the [bennyshub repo](https://github.com/NARBEHOUSE/bennyshub).
