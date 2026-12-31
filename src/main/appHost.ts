import type { TimerController } from '../core/timer/controller.js';
import type { AppSnapshot, CommandResult } from '../core/types.js';
import type { FocusTimerApi } from '../shared/ipc.js';
import type { SqliteRepository } from './persistence/sqliteRepository.js';

/** What the main process answers for each call the window can make. */
export type HostApi = {
  [Name in Exclude<keyof FocusTimerApi, 'onSnapshot' | 'overlayDrawn'>]: (
    ...args: Parameters<FocusTimerApi[Name]>
  ) => Awaited<ReturnType<FocusTimerApi[Name]>>;
};

/** Joins the timer to the window: runs commands and publishes what changed. Knows nothing of Electron. */
export class AppHost {
  readonly api: HostApi;
  private lastPublished = '';

  constructor(
    private readonly controller: TimerController,
    log: Pick<SqliteRepository, 'loadDays' | 'loadSessions' | 'loadDoneTasks'>,
    private readonly publish: (snapshot: AppSnapshot) => void,
  ) {
    const run = (command: () => CommandResult): CommandResult => {
      const result = command();
      this.publishIfChanged();
      return result;
    };
    this.api = {
      getSnapshot: () => controller.snapshot(),
      start: (targetMinutes) => run(() => controller.start(targetMinutes)),
      pause: () => run(() => controller.pause()),
      resume: () => run(() => controller.resume()),
      abandon: () => run(() => controller.abandon()),
      acknowledge: () => run(() => controller.acknowledge()),
      skipBreak: () => run(() => controller.skipBreak()),
      pauseBreak: () => run(() => controller.pauseBreak()),
      resumeBreak: () => run(() => controller.resumeBreak()),
      getDays: () => log.loadDays(),
      getSessions: (date) => log.loadSessions(date),
      getSettings: () => controller.getSettings(),
      saveSettings: (settings) => run(() => controller.saveSettings(settings)),
      adoptPet: (name) => run(() => controller.adoptPet(name)),
      renamePet: (name) => run(() => controller.renamePet(name)),
      giveUpPet: () => run(() => controller.giveUpPet()),
      addTask: (draft, parentId) => run(() => controller.addTask(draft, parentId)),
      editTask: (id, draft) => run(() => controller.editTask(id, draft)),
      setTaskDone: (id, done) => run(() => controller.setTaskDone(id, done)),
      deleteTask: (id) => run(() => controller.deleteTask(id)),
      moveTask: (id, by) => run(() => controller.moveTask(id, by)),
      selectTask: (id) => run(() => controller.selectTask(id)),
      getDoneTasks: () => log.loadDoneTasks(controller.snapshot().today.logicalDate),
    };
  }

  tick(): void {
    this.controller.tick();
    this.publishIfChanged();
  }

  pauseIfRunning(reason: 'SUSPEND' | 'APP_QUIT'): void {
    this.controller.pauseIfRunning(reason);
    this.publishIfChanged();
  }

  private publishIfChanged(): void {
    const snapshot = this.controller.snapshot();
    const visible = JSON.stringify(snapshot, visibleOnly);
    if (visible === this.lastPublished) return;
    this.lastPublished = visible;
    this.publish(snapshot);
  }
}

/** Drops what the window does not show, so it redraws once a second and not on every tick. */
function visibleOnly(key: string, value: unknown): unknown {
  if (key === 'lastTickMonoMs' || key === 'lastHeartbeatAt') return undefined;
  if (key === 'elapsedMs' || key === 'spentMs') return Math.floor((value as number) / 1_000);
  if (key === 'breakRemainingMs' && value !== null) return Math.ceil((value as number) / 1_000);
  return value;
}
