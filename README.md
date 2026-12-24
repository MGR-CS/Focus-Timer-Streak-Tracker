# Focus Timer

An offline desktop focus timer that never loses progress, never counts time
asleep, and works out streaks from the session log.

## Run it

Needs Node 22.12 or newer. In a terminal, in this folder:

```
npm install         # once, and after package.json changes
npm start           # every time you want to open the app
```

The first start downloads Electron (over 100 MB) and shows no progress while it does.
Then the Focus Timer window opens by itself. Leave the terminal open: closing it closes
the app.

Closing the window pauses the session and saves it. Minimise it to keep the timer
running.

## Work on it

```
npm run dev         # reloads the window as you edit
npm test            # core, storage and wording
npm run test:app    # clicks through the real app
npm run typecheck
```

- Design and rules: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Timer, streaks, cycles: `src/core`
- Storage and app start-up: `src/main`
- Screens: `src/renderer/src`

Your sessions are in `focus-timer.db`, on Windows in `%APPDATA%\Focus Timer`.
`npm start` and `npm run dev` share it; the tests never touch it.
