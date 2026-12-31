# Architecture

Status: Phases 1 to 3 (design, core engine, SQLite storage) approved. Phase 4 (the
window) and a Windows installer are built.

| Read this | For |
|---|---|
| [`migrations/`](../src/main/persistence/migrations) | Exact database schema |
| [`types.ts`](../src/core/types.ts) | Timer states, events, streak types |
| [`ports.ts`](../src/core/ports.ts) | What the core needs from the outside |
| [`ipc.ts`](../src/shared/ipc.ts) | What the window may ask the main process |

## 1. Decisions

| # | Topic | Status |
|---|---|---|
| 1 | Electron + React + TypeScript | **Chosen by you** |
| 2 | Database: SQLite through better-sqlite3 | **Chosen by you**, section 8 |
| 3 | The user sets what time a day starts | **Chosen by you**, section 2 |
| 4 | 25 min sessions, 5 min breaks; on/off, number and length adjustable | **Chosen by you**, section 3 |
| 5 | A session belongs to the day it started | Approved with Phase 1, section 2 |
| 6 | New column `sessions.credited_ms` | **Approved by you.** Records what a session counted for when it ended, so toggling `count_partial_abandoned` cannot rewrite past streaks. |

Changes from the PRD: `day_rollover_hour` becomes `day_start_minute`, so any
time such as 04:30 works; the default session is 25 minutes, not 50.

## 2. The day-boundary rule

The user picks the time a day starts (default 00:00). One day ends exactly when
the next starts, so there is one setting. A day is named after the calendar date
on which it starts.

> **A session's full credit goes to the logical day on which it started.**
> The date is fixed at Start and never changes.

| Day starts at | Session | Credited to |
|---|---|---|
| 00:00 | Thu 23:45 to Fri 00:10 | Thursday, all 25 min |
| 04:30 | Fri 01:00 to Fri 01:25 | Thursday, all 25 min |
| 04:30 | Fri 04:15 to Fri 04:40 | Thursday, all 25 min |

Consequences, and how the app handles them:

- **Paused overnight.** Start Thursday, pause, finish Friday: Thursday gets the
  credit. On Friday the timer shows "Counts toward Thu, Dec 24"; while it is still
  Thursday it shows nothing.
- **Day ends mid-session, goal not yet met.** Under the PRD's formula the streak
  reads 0 until the session finishes, then returns. The engine reports this as
  `pending`, so the UI can show "0, or 15 if this session completes".
- **Changing the day start or time zone** affects only new sessions. "Today" is
  re-evaluated at once.

*Alternative:* split at the boundary. It credits each day more literally, but
needs an extra table (per-day segments of a session) plus changes to the timer
and log. The PRD's edge-case table also mentions the date "at session logging";
this rule reads that as the moment the session is created.

## 3. Sessions, breaks and cycles

| Setting | Default | Range |
|---|---|---|
| `default_session_minutes` | 25 | 1 to 600 |
| `breaks_enabled` | on | on / off |
| `break_count` | 3 | 1 to 20 |
| `break_minutes` | 5 | 1 to 120 |

A **cycle** is a run of sessions with a break between each, so the default is:

```
25 focus - 5 break - 25 focus - 5 break - 25 focus - 5 break - 25 focus - done
```

- When a session completes and a break is due, **the break starts by itself** and
  can be skipped. The next focus session **waits for a click**, so focus time is
  never credited while nobody is there.
- A break can be paused. It then waits for as long as needed, even while the computer sleeps.
- Breaks add nothing to the daily total and are not logged.
- Stopping a session, or starting one on a new day, begins a new cycle.
- With breaks off, every session stands alone.
- A restart keeps the place in the cycle, because each session stores it. A break
  in progress is dropped.
- Changed settings apply from the next session or break.

## 4. Folder structure

```
docs/ARCHITECTURE.md
src/
  core/                         no Electron, React, Node or SQLite imports
    types.ts
    ports.ts
    timer/transition.ts         state machine, including gap detection
    timer/hydrate.ts            saved row -> starting state
    timer/controller.ts         ticks, checkpoints, breaks, failed saves
    cycle/cycle.ts              next session's place, break due or not
    streak/logicalDate.ts
    streak/computeStreak.ts
    settings/settings.ts        defaults and limits
    theme/palettes.ts           the colours of each palette
    theme/theme.ts              custom colours, and what follows from them
    theme/colour.ts             mixing and contrast
    pet/pet.ts                  how the dog is, worked out from the log
    tasks/tasks.ts              the list as it stands today: shares, repeats, time spent
    moments.ts                  what just happened: an ending, the last minute, a tick
  main/                         Electron main process
    persistence/
      migrations/               001 initial, 002 sound and overlay settings, 003 appearance, 004 custom palettes, 005 the dog, 006 tasks, 007 ending sounds
      database.ts               open, PRAGMAs, migrate
      sqliteRepository.ts       implements Repository
    systemClock.ts              implements Clock
    appHost.ts                  commands in, snapshots out; no Electron
    index.ts                    start-up and quitting
    windows.ts                  how the two windows are made
    timeUpWindow.ts             when the time's-up window is made ready, shown and closed
  preload/index.ts              exposes FocusTimerApi to the window
  renderer/src/                 React
    App, TimerView, DayProgress, LogView, SettingsView, AppearanceSettings
    applyTheme.ts, styles.css   colours and font onto the page; the pixel look
    Room.tsx, roomBlocks.ts     the picture on the timer page
    TodoView, TaskEditor        the to-do list
    TaskPicker.tsx, taskText.ts the task on the timer page; its wording
    Pet.tsx, PetCorner.tsx      the dog and its ball; its name, adopting and renaming
    petLook.ts, play.ts         which picture and words; chasing the ball, without React
    sprites/                    the dog's pictures
    moodPreview.ts              every mood, for `npm run dev` only
    text.ts, calendar.ts, goal.ts  wording, calendar and goal rules, without React
    playSound.ts                the sounds
    sounds/                     endings from Android, and their license
    TimeUp.tsx, overlay.tsx     the time's-up window
  shared/ipc.ts
tests/                          one folder per area; support/ holds shared fakes
  core/                         fake clock, fake repository
  persistence/                  real temporary database files, process kills
  main/, renderer/              AppHost, wording, calendar
  app/                          drives the real app (npm run test:app)
```

Dependencies point inward: `renderer -> shared -> core` and `main -> core`.

## 5. Timer state machine

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> RUNNING: START
    RUNNING --> RUNNING: TICK
    RUNNING --> PAUSED: PAUSE / sleep / gap over 15 s
    PAUSED --> RUNNING: RESUME
    RUNNING --> COMPLETED: elapsed reaches target
    RUNNING --> ABANDONED: ABANDON
    PAUSED --> ABANDONED: ABANDON
    COMPLETED --> IDLE: ACKNOWLEDGE
    ABANDONED --> IDLE: ACKNOWLEDGE
```

Any other pairing returns `ILLEGAL_TRANSITION` and leaves the state untouched.
`ACKNOWLEDGE` is added because the PRD gives no route from a finished session
back to `IDLE`. A break runs while the timer is `COMPLETED`, so the five states
stay as specified.

While `RUNNING`, `TICK`, `PAUSE` and `ABANDON` all begin with the same step:

```
delta = at.monoMs - lastTickMonoMs
if delta < 0 or delta > 15 000: discard delta, keep the old heartbeat
                                (TICK and PAUSE give PAUSED, reason GAP;
                                 ABANDON gives ABANDONED)
else: elapsed = min(elapsed + delta, target)
      if elapsed == target: COMPLETED
```

So pausing half a second after a tick keeps that half second, and pressing
Pause just after waking cannot credit the time asleep.

## 6. Sleep, crash and power loss

| Event | What happens |
|---|---|
| Sleep signal received | `PAUSE` immediately (Electron `powerMonitor`) |
| Sleep signal missed | The first tick after waking sees the gap and pauses |
| Normal quit | `PAUSE` with reason `APP_QUIT`, saved before exit |
| Crash or power loss | On relaunch, a `RUNNING` row loads as `PAUSED` at its last checkpoint |

- **Checkpoint every 5 s**, inside the PRD's 10 s accuracy limit.
- **Gap detection fits Windows.** Its high-resolution counter keeps counting
  through sleep and ignores clock changes [1], so sleep shows up as one large
  delta. Some other systems' counters stop during sleep. There no time would be
  added, but pausing would rely on the sleep signal.
- **A sleep of 15 s or less** may be credited, since it looks like a slow tick.
- **One app instance only**, so two processes never tick the same session.

Connection settings (SQLite), applied each time the database is opened:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous  = FULL;   -- WAL with NORMAL can lose recent commits on power loss [2]
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 2000;
```

**Opening the database.** Migrations run in order, each in one transaction, and
`PRAGMA user_version` counts those applied. A failed migration changes nothing. A
file that is not a database, or that a newer version of the app created, is
refused and never overwritten. The SQL is built into the bundle through Vite's
`?raw` import, so there is no separate file to ship.

**Upgrading.** Before an upgrade the old database is copied to
`focus-timer.db.backup-v<old version>`. If the copy fails, nothing is changed. The test
fixtures `v0.1.0.sqlite` and `v0.2.0.sqlite` were made by the code of those releases, and so on; add one for every release
that changes the schema.

**When a save fails** (disk full, file locked):

- Start and Resume are refused, so nothing runs that was never recorded.
- Everything else takes effect at once and the save is retried on every tick. The
  snapshot carries `saveError` so the UI can show it.
- A finished session cannot be dismissed or replaced until it is saved.

## 7. Goals and streaks

- **Goal snapshots.** Today's `daily_goals` row is created at launch, at the start
  of a new day, or when a session starts. Changing the goal updates today and
  later only.
- **Raising today's goal** can un-qualify today. It cannot touch past days.
- **Qualified** means `credited_ms >= goal_minutes * 60 000`, compared exactly.
  59 min 59 s does not qualify, and the UI rounds down so it never shows 60.
- **Days with no row** (app never opened) are not qualified.
- **No stored streak.** It is recomputed from the `daily_log` view.
- **Stopped sessions stay in the log** even when they count for nothing.

The database itself also refuses: a second active session, edits to or deletion
of finished sessions, falling `elapsed_ms`, impossible dates, and `COMPLETED`
rows that did not reach their target.

## 8. Why SQLite

PostgreSQL was considered and measured on Linux with 200 single-row commits;
memory on Windows will differ.

| | SQLite (better-sqlite3) | Embedded PostgreSQL (PGlite 0.6.4) | Bundled PostgreSQL 19 server |
|---|---|---|---|
| Survives an app crash | Yes (10 forced kills, no more than 10 s lost) | Yes (3 forced kills, no loss) | Yes, by design; not tested |
| Flushes commits to disk | Yes: 209 flushes | **No: 0 flushes** | Yes, by default; not tested |
| Memory | about 13 MB over bare Node | about 330 MB over bare Node | about 30 MB, in 8 processes |
| Database files when empty | under 1 MB | about 39 MB | about 40 MB, plus 61 MB of program files |
| App must also handle | nothing | asynchronous writes | starting, stopping and securing a server; data upgrades between major versions |

- **PGlite is ruled out** by the crash-safe requirement: with nothing flushed, a
  power cut can lose or damage recent data.
- **A bundled server works**, but adds moving parts that can fail at launch.
- **SQLite was chosen.** One user, one writer, a few thousand rows a year.
  PostgreSQL's strengths (many users, network access) are not used here.

## 9. The window

- **It only draws.** The timer runs in the main process. The window sends a command
  and draws the snapshot it gets back, so a slow window cannot affect a session.
- **The main process ticks four times a second** and sends a snapshot only when a
  displayed second, or anything else visible, changes.
- **Closing the window quits.** A running session is saved as `PAUSED` first.
  Minimising keeps it running, with the time left in the taskbar text.
- **Sessions needed.** "1 of 3 sessions" is today's counted sessions plus however many
  more, at the usual length, reach the daily goal. It is separate from the cycle, which
  only decides when breaks come.
- **Stop asks first, and pauses while it asks.** Keeping the session resumes it if it was
  running.
- **Moments.** `moments.ts` compares two snapshots and says what happened. The main
  process uses it to open the time's-up window and the main window uses it for sounds, so
  the two always agree.
- **Sounds.** Each kind has a switch; ticking and button sounds start off. Skipping or sleeping
  through a break is silent.
  - The user picks what plays when a session ends and when a break does. Each choice lasts 4 to
    5 seconds, and stops as soon as the user moves on, for example by skipping the break.
  - The audio device is kept awake for the last 10 seconds, because waking it takes time.
  - The chime is made on the spot and played three times: two falling notes for a session, two
    rising for a break, four rising for a cycle. The short sounds are made the same way.
  - The other choices are files from the Android Open Source Project, under the Apache License
    2.0. `sounds/LICENSE.txt` has the notice, and ships with the app. Sounds from Apple and
    Microsoft may not be passed on, so do not add them.
  - `SOUND_IDS` is stored by place, like the palettes: only add to the end, with a migration.
- **The time's-up window** is an ordinary window of this app, not a Windows notification.
  It opens without taking the keyboard and closes when the timer moves on. It may not
  appear over some full-screen games.
  - It is made ready unseen 30 seconds before the end, and shown once it says that its
    contents are drawn, or after 1.5 seconds at the latest. Opening it at the end left it
    empty for a while on a busy computer.
- **Covered windows keep working.** Chromium slows down windows that others cover, for example
  a video, which made the box and the sound late. `index.ts` and `windows.ts` switch that off.
- **The month name** opens a picker: a year of months, with the arrows moving by a year.
- **Calendar shades** go by thirds of the goal. The last shade and the tick mark appear only
  when the goal was met.
- **The look** is a grid of 4 px squares. Jersey 15 and Press Start 2P are the pixel fonts;
  B612 is the plain one. All three ship with the app.
- **Palettes.** There are six, and Midnight is the default; the app does not follow the
  light or dark setting of Windows. The database stores a palette's place in `PALETTE_IDS`,
  so only add to the end, with a migration that raises the limits.
- **Custom palettes.** The user can keep up to three, in the table `custom_palettes`. Each
  has a name and a ready-made palette it is based on, with up to five colours changed:
  background, panel, text, focus bar and break time bar. An unused one starts as a copy of
  the look it is chosen from. `theme.ts` works out the rest (frames, quieter text, calendar
  shades). `theme.test.ts` checks contrast in every ready-made palette and in thousands of
  random choices.
- **Trying a look** shows it on the whole window at once; leaving Settings without saving
  puts the old one back.
- **The room** is drawn in code from the palette. Its window shows morning from 5 AM, day
  from 8 AM, evening from 5 PM and night from 7 PM, by the computer's clock.
- **The dog** has no stored health. `pet.ts` works it out from the log each time, so a wrong
  clock or a late save cannot do lasting harm.
  - Missed days in a row make it sad (1), sick (2) or dead (3). A day is missed if its goal
    was not met. The day of adoption and today are never missed.
  - Meeting a goal, today's included, cures it at once.
  - Days on holiday, or with the dog hidden, are not missed. They are kept in `days_off`,
    begin on the day of the change, and never affect the streak.
  - A session left open on an earlier day may still save that day, so until it ends that
    day is not judged and the dog cannot die.
  - There is one dog at a time. A new one can be adopted, and named, only after the last died or was put up for adoption, which removes it for good.
- **The ball** exists only during a break. While focusing the dog lies still, so that nothing
  moves on screen.
- **Tasks.** Focus time goes to one current task at a time, or to none.
  - The controller gives each bit of elapsed time to the current task as it passes, so
    switching mid-session leaves each task its own. `task_times` holds this per session and
    is saved in the same transaction as the session, so the two always agree after a crash.
  - It counts whether the session was finished or stopped. The daily goal, the streak and the
    dog follow only the sessions.
  - Time only counts up, beside the assigned minutes: 2/5, and 7/5 once it goes over. Without
    assigned minutes the second number is left out.
  - Subtasks are one level deep. Their time is also their parent's. One without minutes of its
    own takes an even share of what the others leave.
  - A repeating task counts only today's time and tick, which is all that makes it start
    afresh. Missed days leave nothing behind.
  - Deleted tasks are only marked, so that the log can still name them. A finished task moves
    to the Done list the next day.
- **Isolation.** The page is sandboxed, has no Node access, and can load only its own
  files. Spell checking is off because Chromium would download dictionaries.
- **Data** is in `focus-timer.db` in the app's data folder, on Windows
  `%APPDATA%\Focus Timer`.

## 10. The installer

`electron-builder.yml` packages `out/` and better-sqlite3 into one NSIS installer. It
installs for the current user, so it needs no administrator password. It is not signed.
Nothing is compiled: better-sqlite3's ready-made Windows binary is copied in. There are
no automatic updates, because the app never goes online.

## 11. PRD edge cases, all covered by tests

The controller tests run twice: on an in-memory fake and on a real SQLite file.
`tests/persistence/crash.test.ts` also kills a live process ten times, and
`tests/app` kills, freezes and closes the real app mid-session.

| PRD scenario | Expected result |
|---|---|
| Paused 3 hours at 22:00 left | Still exactly 22:00 left; resumes from there |
| Sleep, or crash mid-session | `PAUSED`; gap discarded; loss of at most 10 s |
| Tick delta of exactly 15 000 ms / 15 001 ms | Credited / discarded and paused |
| Goal met 23:50, checked 00:01 | Streak unchanged; new day in progress |
| Session crossing the day start | All of it on the start day; `pending` in between |
| Goal raised or lowered mid-week | Earlier days keep their snapshot |
| Day start at 04:30: 04:29 / 04:30 | Previous day / new day |
| 3 breaks, 25/5 | 4 sessions, a break after 1, 2 and 3, none after 4 |
| Breaks off; settings changed mid-cycle; restart mid-cycle | As in section 3 |
| Clock change, DST, time zone travel | `elapsed_ms` unaffected |

**Known limit:** flying east across the date line can skip a calendar date, and
a skipped date breaks the streak like any other missed day.

## Sources

1. Microsoft, [Acquiring high-resolution time stamps](https://learn.microsoft.com/en-us/windows/win32/sysinfo/acquiring-high-resolution-time-stamps)
2. SQLite, [PRAGMA synchronous](https://www.sqlite.org/pragma.html)
