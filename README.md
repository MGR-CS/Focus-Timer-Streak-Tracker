# Focus-Timer-Streak-Tracker

An offline desktop focus timer that never loses progress, never counts time
asleep, and works out streaks from the session log.

Built so far: the core engine and SQLite storage, with tests. There is no window
to open yet.

```
npm install
npm test
npm run typecheck
```

- Design and rules: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Core engine: `src/core`
- Storage: `src/main/persistence`
