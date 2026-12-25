# NARBE House website

> **Notice:** NARBE House, NARBE Foundation, SwitchedGames, and Benny's Hub are not affiliated with any cryptocurrency or crypto token. We accept donations only through official campaigns listed on our official websites.

This repo is the NARBE House website at **https://narbehouse.github.io/**.

## Where Benny's Hub and the games live

Benny's Hub and its games each have their own repo and their own address on this site:

- **Benny's Hub** (the hub, its tools, the Companion extension and its release files): [NARBEHOUSE/bennyshub](https://github.com/NARBEHOUSE/bennyshub), served at [narbehouse.github.io/bennyshub/](https://narbehouse.github.io/bennyshub/) and [bennyshub.com](https://bennyshub.com).
- **Each game**: its own repo, `NARBEHOUSE/<repo>`, served at `https://narbehouse.github.io/<repo>/`. For example, [NARBE Magic Button](https://github.com/NARBEHOUSE/magic-button) is at [narbehouse.github.io/magic-button/](https://narbehouse.github.io/magic-button/).

Website pages link to the hub and the games at those addresses. Old addresses inside `/bennyshub/apps/games/` forward to the new ones.

## Switch controls

[Hub Settings](https://narbehouse.github.io/bennyshub/#settings) lets players assign Scan and Select, choose when a press counts, and adjust Auto Scan. A settings code carries Switch buttons, Scanning and Display between browsers. Test a device with the [switch tester](switch-test/) and use the [developer guide](developer-guide.html) for game controls, pause, speech, exit checks and the starter project.

## Developing

```text
npm ci
npm start              # preview at http://127.0.0.1:4173/ (also serves ../bennyshub and ../GAMES/<repo> if present)
npm test
npm run build          # writes dist/
npm run audit:release
npm run check:pages
```

The Pages workflow (`.github/workflows/pages.yml`) runs the same checks on every push to `main` and publishes `dist/`.

---

## License

© 2026 NARBE LLC

The NARBE-authored software is licensed under the **MIT License**, subject to separately identified third-party content and licenses.

You are free to use, modify, distribute, and use this software commercially, provided that the original copyright notice and license are included in all copies or substantial portions of the Software.

A few games have their own licenses: Benny's Bowling (GPLv3), Chasing Rainbows (its card art and rules belong to Inclusive Imagination), and Ben's Food Court and NARBE A Maze In Stories, which are free to play and source-available (their code may be used in free projects, their characters and stories belong to NARBE, and nobody may charge for them). Holiday Lights Tour is free to play and its source is open to read, but copying, changing or publishing it needs NARBE's written permission. Check the license in each game's repository.

See the [LICENSE](./LICENSE) file for the software terms. Benny's Hub and each game carry their own LICENSE in their own repo. **Chasing Rainbows has open-source implementation code and separately protected game content and artwork**; its [game LICENSE](https://github.com/NARBEHOUSE/chasing-rainbows/blob/main/LICENSE) and [ownership notice](https://github.com/NARBEHOUSE/chasing-rainbows/blob/main/NOTICE.md) identify the exclusions, credits and separate font license.

---

## Trademark & Attribution

"Benny’s Accessibility Hub," "NARBE," "NARBE Foundation," and related names, logos, and branding are identifiers associated with the original project.

The MIT License applies to the source code only.

Use of the project name, logo, or branding does **not** grant trademark rights. This includes SwitchedGames (also presented as Switched Games and SwitchedGames.org), a product of NARBE LLC.

Forks and derivative works must not imply endorsement, sponsorship, or official affiliation with NARBE LLC or the NARBE Foundation without written permission.

If you redistribute modified versions of this software, you must clearly indicate that your version is a derivative work and not the original project.

For partnership or branding inquiries, please visit:
[https://narbehouse.com](https://narbehouse.com)
