import type Database from 'better-sqlite3';
import type { Repository } from '../../core/ports.js';
import { DEFAULT_SETTINGS, isReadyMade } from '../../core/settings/settings.js';
import {
  CUSTOM_IDS,
  PALETTE_IDS,
  type ActiveSessionRow,
  type CustomPalette,
  type DayRecord,
  type DaysOff,
  type LastSession,
  type LogicalDate,
  type PetRecord,
  type Settings,
  SOUND_IDS,
  type TaskDraft,
  type TaskRecord,
  type TaskTime,
  type TimerState,
} from '../../core/types.js';
import type { DoneTask, SessionLogEntry } from '../../shared/ipc.js';

type SavedState = Exclude<TimerState, { status: 'IDLE' }>;

/** Everything but the custom palettes, which have a table of their own. */
type SimpleSetting = Exclude<keyof Settings, 'customPalettes'>;

/** Keys in the settings table. */
const SETTING_KEYS = {
  defaultSessionMinutes: 'default_session_minutes',
  breaksEnabled: 'breaks_enabled',
  breakCount: 'break_count',
  breakMinutes: 'break_minutes',
  dailyGoalMinutes: 'daily_goal_minutes',
  dayStartMinute: 'day_start_minute',
  countPartialAbandoned: 'count_partial_abandoned',
  soundVolume: 'sound_volume',
  soundMuted: 'sound_muted',
  soundEnds: 'sound_ends',
  soundAlmostUp: 'sound_almost_up',
  soundTicking: 'sound_ticking',
  soundButtons: 'sound_buttons',
  overlayEnabled: 'overlay_enabled',
  sessionSound: 'session_sound',
  breakSound: 'break_sound',
  palette: 'palette',
  plainFont: 'plain_font',
  petVisible: 'pet_visible',
  holiday: 'holiday',
} as const satisfies Record<SimpleSetting, string>;
const SETTING_NAMES = Object.keys(SETTING_KEYS) as SimpleSetting[];

interface ActiveRow {
  id: string;
  logical_date: string;
  cycle_id: string;
  cycle_position: number;
  target_ms: number;
  elapsed_ms: number;
  status: ActiveSessionRow['status'];
  started_at: string;
  last_heartbeat_at: string;
}

interface LastRow {
  cycle_id: string;
  cycle_position: number;
  status: SavedState['status'];
  logical_date: string;
}

interface CustomPaletteRow extends Omit<CustomPalette, 'base'> {
  /** 1 to 3. */
  slot: number;
  /** Place in PALETTE_IDS. */
  base: number;
}

export class SqliteRepository implements Repository {
  private readonly sql;

  constructor(private readonly db: Database.Database) {
    this.sql = prepare(db);
  }

  loadActiveSession(): ActiveSessionRow | null {
    const row = this.sql.activeSession.get();
    if (row === undefined) return null;
    return {
      status: row.status,
      session: {
        id: row.id,
        logicalDate: row.logical_date,
        cycle: { cycleId: row.cycle_id, position: row.cycle_position },
        targetMs: row.target_ms,
        elapsedMs: row.elapsed_ms,
        startedAt: row.started_at,
        lastHeartbeatAt: row.last_heartbeat_at,
      },
    };
  }

  loadLastSession(): LastSession | null {
    const row = this.sql.lastSession.get();
    if (row === undefined || row.status === 'RUNNING' || row.status === 'PAUSED') return null;
    return {
      cycle: { cycleId: row.cycle_id, position: row.cycle_position },
      status: row.status,
      logicalDate: row.logical_date,
    };
  }

  createSession({ session }: Extract<TimerState, { status: 'RUNNING' }>, goalMinutes: number): void {
    this.db.transaction(() => {
      this.sql.ensureDay.run(session.logicalDate, goalMinutes);
      this.sql.insertSession.run({
        id: session.id,
        logicalDate: session.logicalDate,
        cycleId: session.cycle.cycleId,
        cyclePosition: session.cycle.position,
        targetMs: session.targetMs,
        elapsedMs: session.elapsedMs,
        startedAt: session.startedAt,
        lastHeartbeatAt: session.lastHeartbeatAt,
      });
    })();
  }

  saveSession(state: SavedState, taskTimes: ReadonlyMap<number, number> = new Map()): void {
    const { session, status } = state;
    this.db.transaction(() => {
      // First, because time on tasks is fixed once the session has ended.
      for (const [taskId, ms] of taskTimes) this.sql.saveTaskTime.run(session.id, taskId, ms);
      const { changes } = this.sql.updateSession.run({
        id: session.id,
        status,
        elapsedMs: session.elapsedMs,
        creditedMs: status === 'COMPLETED' ? session.elapsedMs : status === 'ABANDONED' ? state.creditedMs : 0,
        lastHeartbeatAt: session.lastHeartbeatAt,
        completedAt: status === 'COMPLETED' ? state.completedAt : null,
      });
      if (changes !== 1) throw new Error(`No saved session with id ${session.id}.`);
    })();
  }

  ensureDay(date: LogicalDate, goalMinutes: number): void {
    this.sql.ensureDay.run(date, goalMinutes);
  }

  loadSettings(): Settings {
    const values = new Map(this.sql.settings.all().map(({ key, value }) => [key, value]));
    const entries = SETTING_NAMES.map((name) => {
      const value = values.get(SETTING_KEYS[name]);
      if (value === undefined) throw new Error(`Setting ${SETTING_KEYS[name]} is missing from the database.`);
      return [name, fromStored(name, value)];
    });
    const customs = new Map(this.sql.customPalettes.all().map((row) => [row.slot, row]));
    const customPalettes = CUSTOM_IDS.map((id, index) => {
      const row = customs.get(index + 1);
      if (row === undefined) return [id, null];
      const { slot: _slot, base, ...rest } = row;
      return [id, { ...rest, base: PALETTE_IDS[base] }];
    });
    return Object.fromEntries([...entries, ['customPalettes', Object.fromEntries(customPalettes)]]) as Settings;
  }

  saveSettings(settings: Settings, today: LogicalDate): void {
    this.db.transaction(() => {
      const goalChanged = settings.dailyGoalMinutes !== this.loadSettings().dailyGoalMinutes;
      for (const name of SETTING_NAMES) {
        this.sql.updateSetting.run(toStored(name, settings), SETTING_KEYS[name]);
      }
      this.sql.clearCustomPalettes.run();
      CUSTOM_IDS.forEach((id, index) => {
        const custom = settings.customPalettes[id];
        if (custom === null) return;
        this.sql.insertCustomPalette.run({ ...custom, slot: index + 1, base: PALETTE_IDS.indexOf(custom.base) });
      });
      if (settings.holiday || !settings.petVisible) this.sql.beginDaysOff.run(today);
      else this.sql.endDaysOff.run(today);
      if (goalChanged) {
        this.sql.ensureDay.run(today, settings.dailyGoalMinutes);
        this.sql.updateGoalsFrom.run(settings.dailyGoalMinutes, today);
      }
    })();
  }

  loadDays(): readonly DayRecord[] {
    return this.sql.days.all();
  }

  loadPet(): PetRecord | null {
    return this.sql.pet.get() ?? null;
  }

  adoptPet({ name, adoptedOn }: PetRecord): void {
    this.sql.adoptPet.run(name, adoptedOn);
  }

  renamePet(name: string): void {
    this.sql.renamePet.run(name);
  }

  giveUpPet(): void {
    this.sql.removePets.run();
  }

  loadDaysOff(): readonly DaysOff[] {
    return this.sql.daysOff.all();
  }

  loadTasks(today: LogicalDate): readonly TaskRecord[] {
    return this.sql.tasks.all(today).map((task) => ({ ...task, deleted: task.deleted === 1 }));
  }

  loadCurrentTask(): number | null {
    return this.sql.currentTask.get()?.id ?? null;
  }

  setCurrentTask(id: number | null): void {
    this.db.transaction(() => {
      this.sql.clearCurrentTask.run();
      if (id !== null) this.sql.setCurrentTask.run(id);
    })();
  }

  addTask({ name, minutes, repeatDays }: TaskDraft, parentId: number | null): void {
    this.sql.addTask.run({ name, minutes, repeatDays, parentId });
  }

  editTask(id: number, { name, minutes, repeatDays }: TaskDraft): void {
    this.sql.editTask.run({ id, name, minutes, repeatDays });
  }

  setTaskDone(id: number, doneOn: LogicalDate | null): void {
    this.db.transaction(() => {
      this.sql.setTaskDone.run(doneOn, id);
      if (doneOn !== null) this.sql.letGoOfTask.run({ id });
    })();
  }

  deleteTask(id: number): void {
    this.db.transaction(() => {
      this.sql.letGoOfTask.run({ id });
      this.sql.deleteTask.run({ id });
    })();
  }

  orderTasks(ids: readonly number[]): void {
    this.db.transaction(() => ids.forEach((id, position) => this.sql.setPosition.run(position, id)))();
  }

  loadTaskTimes(today: LogicalDate, exceptSession: string | null): readonly TaskTime[] {
    return this.sql.taskTimes.all({ today, exceptSession });
  }

  loadSessionTaskTimes(sessionId: string): ReadonlyMap<number, number> {
    return new Map(this.sql.sessionTaskTimes.all(sessionId).map(({ taskId, ms }) => [taskId, ms]));
  }

  /** Tasks finished before `today`, newest first. */
  loadDoneTasks(today: LogicalDate): readonly DoneTask[] {
    return this.sql.doneTasks.all(today);
  }

  /** Every session of one day, oldest first, for the daily log. */
  loadSessions(date: LogicalDate): readonly SessionLogEntry[] {
    const tasks = this.sql.tasksOfDay.all(date);
    return this.sql.sessionsOfDay.all(date).map((session) => ({
      ...session,
      tasks: tasks.filter(({ sessionId }) => sessionId === session.id).map(({ name, ms }) => ({ name, ms })),
    }));
  }
}

/** Custom palettes are stored in `palette` as 101 to 103, clear of the ready-made ones. */
const CUSTOM_BASE = 101;

/** The settings table holds whole numbers: 0 or 1 for a switch, and for a choice its place in the list. */
function toStored(name: SimpleSetting, settings: Settings): number {
  if (name === 'sessionSound' || name === 'breakSound') return SOUND_IDS.indexOf(settings[name]);
  if (name !== 'palette') return Number(settings[name]);
  const { palette } = settings;
  return isReadyMade(palette) ? PALETTE_IDS.indexOf(palette) : CUSTOM_BASE + CUSTOM_IDS.indexOf(palette);
}

function fromStored(name: SimpleSetting, value: number): Settings[SimpleSetting] {
  if (name === 'sessionSound' || name === 'breakSound') return SOUND_IDS[value] ?? DEFAULT_SETTINGS[name];
  if (name === 'palette') return PALETTE_IDS[value] ?? CUSTOM_IDS[value - CUSTOM_BASE] ?? DEFAULT_SETTINGS.palette;
  return typeof DEFAULT_SETTINGS[name] === 'boolean' ? value === 1 : value;
}

function prepare(db: Database.Database) {
  return {
    activeSession: db.prepare<[], ActiveRow>(
      `SELECT id, logical_date, cycle_id, cycle_position, target_ms, elapsed_ms, status, started_at, last_heartbeat_at
       FROM sessions WHERE status IN ('RUNNING', 'PAUSED')`,
    ),
    // rowid follows insertion order, which a changed system clock cannot disturb.
    lastSession: db.prepare<[], LastRow>(
      `SELECT cycle_id, cycle_position, status, logical_date FROM sessions ORDER BY rowid DESC LIMIT 1`,
    ),
    insertSession: db.prepare(
      `INSERT INTO sessions (id, logical_date, cycle_id, cycle_position, target_ms, elapsed_ms, status, started_at, last_heartbeat_at)
       VALUES (@id, @logicalDate, @cycleId, @cyclePosition, @targetMs, @elapsedMs, 'RUNNING', @startedAt, @lastHeartbeatAt)`,
    ),
    updateSession: db.prepare(
      `UPDATE sessions
       SET status = @status, elapsed_ms = @elapsedMs, credited_ms = @creditedMs,
           last_heartbeat_at = @lastHeartbeatAt, completed_at = @completedAt
       WHERE id = @id`,
    ),
    ensureDay: db.prepare<[LogicalDate, number]>(
      `INSERT INTO daily_goals (logical_date, goal_minutes) VALUES (?, ?) ON CONFLICT (logical_date) DO NOTHING`,
    ),
    updateGoalsFrom: db.prepare<[number, LogicalDate]>(
      `UPDATE daily_goals SET goal_minutes = ? WHERE logical_date >= ?`,
    ),
    settings: db.prepare<[], { key: string; value: number }>(`SELECT key, value FROM settings`),
    updateSetting: db.prepare<[number, string]>(`UPDATE settings SET value = ? WHERE key = ?`),
    customPalettes: db.prepare<[], CustomPaletteRow>(
      `SELECT slot, name, base, page, panel, text, focus, rest FROM custom_palettes`,
    ),
    clearCustomPalettes: db.prepare(`DELETE FROM custom_palettes`),
    insertCustomPalette: db.prepare<[CustomPaletteRow]>(
      `INSERT INTO custom_palettes (slot, name, base, page, panel, text, focus, rest)
       VALUES (@slot, @name, @base, @page, @panel, @text, @focus, @rest)`,
    ),
    pet: db.prepare<[], PetRecord>(`SELECT name, adopted_on AS adoptedOn FROM pets ORDER BY id DESC LIMIT 1`),
    adoptPet: db.prepare<[string, LogicalDate]>(`INSERT INTO pets (name, adopted_on) VALUES (?, ?)`),
    renamePet: db.prepare<[string]>(`UPDATE pets SET name = ? WHERE id = (SELECT max(id) FROM pets)`),
    removePets: db.prepare(`DELETE FROM pets`),
    daysOff: db.prepare<[], DaysOff>(`SELECT first_day AS "from", last_day AS "to" FROM days_off ORDER BY id`),
    beginDaysOff: db.prepare<[LogicalDate]>(
      `INSERT INTO days_off (first_day) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM days_off WHERE last_day IS NULL)`,
    ),
    // max: the clock may have been set back since they began.
    endDaysOff: db.prepare<[LogicalDate]>(`UPDATE days_off SET last_day = max(first_day, ?) WHERE last_day IS NULL`),
    days: db.prepare<[], DayRecord>(
      `SELECT logical_date AS logicalDate, goal_minutes AS goalMinutes,
              credited_ms AS creditedMs, session_count AS sessionCount
       FROM daily_log ORDER BY logical_date`,
    ),
    tasks: db.prepare<[LogicalDate], Omit<TaskRecord, 'deleted'> & { deleted: number }>(
      `SELECT task.id, task.parent_id AS parentId, task.name, task.minutes, task.repeat_days AS repeatDays, task.done_on AS doneOn,
              task.deleted
       FROM tasks task JOIN tasks head ON head.id = coalesce(task.parent_id, task.id)
       WHERE head.deleted = 0 AND (head.repeat_days <> 0 OR head.done_on IS NULL OR head.done_on >= ?)
       ORDER BY task.position, task.id`,
    ),
    doneTasks: db.prepare<[LogicalDate], DoneTask>(
      `SELECT id, name, done_on AS doneOn,
              (SELECT coalesce(sum(ms), 0) FROM task_times
               WHERE task_id IN (SELECT id FROM tasks part WHERE part.id = tasks.id OR part.parent_id = tasks.id)) AS spentMs
       FROM tasks
       WHERE parent_id IS NULL AND deleted = 0 AND repeat_days = 0 AND done_on < ?
       ORDER BY done_on DESC, id DESC LIMIT 200`,
    ),
    addTask: db.prepare(
      `INSERT INTO tasks (parent_id, name, minutes, repeat_days, position)
       VALUES (@parentId, @name, @minutes, @repeatDays, (SELECT coalesce(max(position), 0) + 1 FROM tasks))`,
    ),
    editTask: db.prepare(`UPDATE tasks SET name = @name, minutes = @minutes, repeat_days = @repeatDays WHERE id = @id`),
    setTaskDone: db.prepare<[LogicalDate | null, number]>(`UPDATE tasks SET done_on = ? WHERE id = ?`),
    deleteTask: db.prepare(`UPDATE tasks SET deleted = 1 WHERE id = @id OR parent_id = @id`),
    setPosition: db.prepare<[number, number]>(`UPDATE tasks SET position = ? WHERE id = ?`),
    currentTask: db.prepare<[], { id: number }>(`SELECT id FROM tasks WHERE is_current = 1`),
    clearCurrentTask: db.prepare(`UPDATE tasks SET is_current = 0 WHERE is_current = 1`),
    setCurrentTask: db.prepare<[number]>(`UPDATE tasks SET is_current = 1 WHERE id = ?`),
    letGoOfTask: db.prepare(`UPDATE tasks SET is_current = 0 WHERE is_current = 1 AND (id = @id OR parent_id = @id)`),
    saveTaskTime: db.prepare<[string, number, number]>(
      `INSERT INTO task_times (session_id, task_id, ms) VALUES (?, ?, ?)
       ON CONFLICT (session_id, task_id) DO UPDATE SET ms = excluded.ms`,
    ),
    sessionTaskTimes: db.prepare<[string], { taskId: number; ms: number }>(
      `SELECT task_id AS taskId, ms FROM task_times WHERE session_id = ?`,
    ),
    taskTimes: db.prepare<[{ today: LogicalDate; exceptSession: string | null }], TaskTime>(
      `SELECT task_id AS taskId, sum(ms) AS totalMs, sum(iif(logical_date = @today, ms, 0)) AS todayMs
       FROM task_times JOIN sessions ON sessions.id = session_id
       WHERE session_id IS NOT @exceptSession
       GROUP BY task_id`,
    ),
    tasksOfDay: db.prepare<[LogicalDate], { sessionId: string; name: string; ms: number }>(
      `SELECT session_id AS sessionId, iif(head.id IS NULL, task.name, head.name || ': ' || task.name) AS name, ms
       FROM task_times
       JOIN sessions ON sessions.id = session_id
       JOIN tasks task ON task.id = task_id
       LEFT JOIN tasks head ON head.id = task.parent_id
       WHERE logical_date = ? ORDER BY task_times.rowid`,
    ),
    sessionsOfDay: db.prepare<[LogicalDate], Omit<SessionLogEntry, 'tasks'>>(
      `SELECT id, status, cycle_position AS cyclePosition, started_at AS startedAt, completed_at AS completedAt,
              target_ms AS targetMs, elapsed_ms AS elapsedMs, credited_ms AS creditedMs
       FROM sessions WHERE logical_date = ? ORDER BY rowid`,
    ),
  };
}
