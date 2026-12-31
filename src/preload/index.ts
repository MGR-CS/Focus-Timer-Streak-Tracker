import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { AppSnapshot } from '../core/types.js';
import { channel, DRAWN_CHANNEL, SNAPSHOT_CHANNEL, type FocusTimerApi } from '../shared/ipc.js';

const call = (name: keyof FocusTimerApi, ...args: unknown[]) => ipcRenderer.invoke(channel(name), ...args);

/** Everything the window can reach outside itself. */
const api: FocusTimerApi = {
  getSnapshot: () => call('getSnapshot'),
  onSnapshot: (listener) => {
    const forward = (_event: IpcRendererEvent, snapshot: AppSnapshot): void => listener(snapshot);
    ipcRenderer.on(SNAPSHOT_CHANNEL, forward);
    return () => ipcRenderer.off(SNAPSHOT_CHANNEL, forward);
  },
  overlayDrawn: () => ipcRenderer.send(DRAWN_CHANNEL),
  start: (targetMinutes) => call('start', targetMinutes),
  pause: () => call('pause'),
  resume: () => call('resume'),
  abandon: () => call('abandon'),
  acknowledge: () => call('acknowledge'),
  skipBreak: () => call('skipBreak'),
  pauseBreak: () => call('pauseBreak'),
  resumeBreak: () => call('resumeBreak'),
  getDays: () => call('getDays'),
  getSessions: (date) => call('getSessions', date),
  getSettings: () => call('getSettings'),
  saveSettings: (settings) => call('saveSettings', settings),
  adoptPet: (name) => call('adoptPet', name),
  renamePet: (name) => call('renamePet', name),
  giveUpPet: () => call('giveUpPet'),
  addTask: (draft, parentId) => call('addTask', draft, parentId),
  editTask: (id, draft) => call('editTask', id, draft),
  setTaskDone: (id, done) => call('setTaskDone', id, done),
  deleteTask: (id) => call('deleteTask', id),
  moveTask: (id, by) => call('moveTask', id, by),
  selectTask: (id) => call('selectTask', id),
  getDoneTasks: () => call('getDoneTasks'),
};

contextBridge.exposeInMainWorld('focusTimer', api);
