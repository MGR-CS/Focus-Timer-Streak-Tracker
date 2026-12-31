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
  type TimerState,
} from '../../core/types.js';
import type { SessionLogEntry } from '../../shared/ipc.js';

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

  saveSession(state: SavedState): void {
    const { session, status } = state;
    const { changes } = this.sql.updateSession.run({
      id: session.id,
      status,
      elapsedMs: session.elapsedMs,
      creditedMs: status === 'COMPLETED' ? session.elapsedMs : status === 'ABANDONED' ? state.creditedMs : 0,
      lastHeartbeatAt: session.lastHeartbeatAt,
      completedAt: status === 'COMPLETED' ? state.completedAt : null,
    });
    if (changes !== 1) throw new Error(`No saved session with id ${session.id}.`);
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
        this.sql.updateSetting.run(toStored(settings[name]), SETTING_KEYS[name]);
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

  loadDaysOff(): readonly DaysOff[] {
    return this.sql.daysOff.all();
  }

  /** Every session of one day, oldest first, for the daily log. */
  loadSessions(date: LogicalDate): readonly SessionLogEntry[] {
    return this.sql.sessionsOfDay.all(date);
  }
}

/** Custom palettes are stored in `palette` as 101 to 103, clear of the ready-made ones. */
const CUSTOM_BASE = 101;

/** The settings table holds whole numbers: 0 or 1 for a switch, a place in PALETTE_IDS or a custom one for the palette. */
function toStored(value: Settings[SimpleSetting]): number {
  if (typeof value !== 'string') return Number(value);
  return isReadyMade(value) ? PALETTE_IDS.indexOf(value) : CUSTOM_BASE + CUSTOM_IDS.indexOf(value);
}

function fromStored(name: SimpleSetting, value: number): Settings[SimpleSetting] {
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
    sessionsOfDay: db.prepare<[LogicalDate], SessionLogEntry>(
      `SELECT id, status, cycle_position AS cyclePosition, started_at AS startedAt, completed_at AS completedAt,
              target_ms AS targetMs, elapsed_ms AS elapsedMs, credited_ms AS creditedMs
       FROM sessions WHERE logical_date = ? ORDER BY rowid`,
    ),
  };
}
