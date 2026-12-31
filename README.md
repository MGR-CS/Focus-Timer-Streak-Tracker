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

## Make the installer

On Windows:

```
npm run installer
```

This creates `dist/Focus-Timer-Setup-<version>.exe`. For a new release, raise `version`
in `package.json` first. Installing over an older version keeps your sessions, and so
does uninstalling.

The installer is not signed, so Windows may show "Windows protected your PC". Choose
**More info**, then **Run anyway**.

## Work on it

```
npm run dev         # reloads the window as you edit; a list in the room shows every mood of the dog
npm test            # core, storage and wording
npm run test:app    # clicks through the real app
npm run typecheck
```

- Design and rules: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Timer, streaks, cycles: `src/core`
- Storage and app start-up: `src/main`
- Screens: `src/renderer/src`
- The dog's pictures, and how to use your own: `src/renderer/src/sprites`

Your sessions are in `focus-timer.db`, on Windows in `%APPDATA%\Focus Timer`.
`npm start` and `npm run dev` share it; the tests never touch it. Before an update changes
the file, the app saves a copy beside it, such as `focus-timer.db.backup-v2`.
