# Deus Ex conversation visualizer

Every conversation in Deus Ex as a branching, playable tree, plus the game's emails, books, newspapers and
datacubes, and statistics on who says what. The voices are played from the visitor's own copy of the game
(`System\DeusExConAudio*.u`, read in the browser), so the site ships no game audio.

| Folder | What it is |
|---|---|
| `conversation_tools\` | Python that reads the game (`DeusExConText.u`, `DeusExText.u`, `DeusEx.u`, the voice packages and maps) and writes the site's data |
| `web\` | The page's source: TypeScript in `src\`, `static\index.html` and `static\css\style.css` |
| `docs\` | The built site, served by GitHub Pages |
| `VoiceLines.csv` | Every voice line with its speaker, conversation and transcript |

Commands below use `<game>` for the Deus Ex folder (the one that contains `System`). The game is only read.

## Rebuilding

1. Data, only needed if the extraction code changes (run inside `conversation_tools\`):

   ```
   python build_all.py "<game>" ".." "..\docs"                    (conversations: docs\js\conversations.js)
   python texts.py "<game>" "..\docs"                             (emails, books, newspapers, bulletins, datacubes: docs\js\texts.js)
   python game_themes.py "<game>" "..\web\src\gameThemes.ts"   (the game's menu and HUD colour themes)
   ```

2. The page (inside `web\`):

   ```
   npm install      (first time only)
   npm run build    (type-checks, then writes docs\index.html, docs\css\ and docs\js\app.js)
   npm run format   (formats the code with Prettier; npm run format:check only checks)
   ```

3. Publish: commit and push. GitHub Pages serves `docs\` from the main branch.

`docs\index.html` also works opened straight from disk.

## Screenshots
<img width="1920" height="1079" alt="1" src="https://github.com/user-attachments/assets/e2b6000d-9250-46db-89ad-77d706c76712" />

<img width="1920" height="878" alt="2" src="https://github.com/user-attachments/assets/c4494fb0-f442-4c07-a833-fb35780c481d" />
