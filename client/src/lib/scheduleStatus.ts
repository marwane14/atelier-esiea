import type { Task } from '@atelier/shared';
import { formatDuration } from './utils';

export interface LocalClockInfo {
  todayIso: string;
  currentMinutes: number;
  formattedTime: string;
}

export type TaskTemporal = 'past' | 'current' | 'future';
export type TaskPacing = 'late' | 'ahead' | 'current' | 'on_track' | 'upcoming';

export interface TaskScheduleInfo {
  temporal: TaskTemporal;
  pacing: TaskPacing;
  label?: string;
  slotProgressPct?: number;
  remainingMinutes?: number;
  overdueMinutes?: number;
}

export type SchedulePacingStatus = 'ahead' | 'on_track' | 'late' | 'mixed' | 'upcoming';

export interface SchedulePacingSummary {
  clock: LocalClockInfo;
  status: SchedulePacingStatus;
  lateTasks: Task[];
  aheadTasks: Task[];
  currentTasks: Task[];
  lateMinutes: number;
  aheadMinutes: number;
  nextTask: Task | null;
}

export function getCurrentLocalClock(nowMs: number): LocalClockInfo {
  const dt = new Date(nowMs);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hours = dt.getHours();
  const mins = dt.getMinutes();

  return {
    todayIso: `${y}-${m}-${d}`,
    currentMinutes: hours * 60 + mins,
    formattedTime: `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
  };
}

export function parseTimeToMinutes(hhmm: string): number {
  const parts = hhmm.split(':');
  if (parts.length !== 2) return 0;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function getTaskScheduleInfo(task: Task, nowMs: number): TaskScheduleInfo {
  const clock = getCurrentLocalClock(nowMs);
  const startMin = parseTimeToMinutes(task.startTime);
  const endMin = Math.max(startMin + 1, parseTimeToMinutes(task.endTime));

  let temporal: TaskTemporal;
  if (task.taskDate < clock.todayIso) {
    temporal = 'past';
  } else if (task.taskDate > clock.todayIso) {
    temporal = 'future';
  } else if (clock.currentMinutes >= endMin) {
    temporal = 'past';
  } else if (clock.currentMinutes < startMin) {
    temporal = 'future';
  } else {
    temporal = 'current';
  }

  if (temporal === 'past') {
    if (task.status === 'done') {
      return { temporal, pacing: 'on_track' };
    }
    if (task.taskDate === clock.todayIso) {
      const overdueMinutes = Math.max(1, clock.currentMinutes - endMin);
      return {
        temporal,
        pacing: 'late',
        overdueMinutes,
        label: `Retard ${formatDuration(overdueMinutes)}`,
      };
    }
    return {
      temporal,
      pacing: 'late',
      label: 'En retard',
    };
  }

  if (temporal === 'current') {
    const duration = Math.max(1, endMin - startMin);
    const elapsed = Math.min(duration, Math.max(0, clock.currentMinutes - startMin));
    const slotProgressPct = Math.round((elapsed / duration) * 100);
    const remainingMinutes = Math.max(1, endMin - clock.currentMinutes);

    if (task.status === 'done') {
      return {
        temporal,
        pacing: 'ahead',
        slotProgressPct,
        remainingMinutes,
        label: 'En avance',
      };
    }
    return {
      temporal,
      pacing: 'current',
      slotProgressPct,
      remainingMinutes,
      label: `Reste ${formatDuration(remainingMinutes)}`,
    };
  }

  // temporal === 'future'
  if (task.status === 'done') {
    return { temporal, pacing: 'ahead', label: 'En avance' };
  }
  if (task.status === 'in_progress') {
    return { temporal, pacing: 'ahead', label: 'Démarrée en avance' };
  }
  return { temporal, pacing: 'upcoming' };
}

export function getNowCursorInsertIndex(
  sortedDayTasks: Task[],
  currentMinutes: number
): number {
  for (let i = 0; i < sortedDayTasks.length; i += 1) {
    const startMin = parseTimeToMinutes(sortedDayTasks[i].startTime);
    const endMin = Math.max(startMin + 1, parseTimeToMinutes(sortedDayTasks[i].endTime));
    if (endMin > currentMinutes) {
      return i;
    }
  }
  return sortedDayTasks.length;
}

export function computeSchedulePacing(
  tasks: Task[],
  nowMs: number
): SchedulePacingSummary {
  const clock = getCurrentLocalClock(nowMs);
  const sorted = [...tasks].sort((a, b) => {
    const d = a.taskDate.localeCompare(b.taskDate);
    if (d !== 0) return d;
    const t = a.startTime.localeCompare(b.startTime);
    if (t !== 0) return t;
    return a.position - b.position;
  });

  const lateTasks: Task[] = [];
  const aheadTasks: Task[] = [];
  const currentTasks: Task[] = [];
  let hasPastTask = false;
  let lateMinutes = 0;
  let aheadMinutes = 0;
  let nextTask: Task | null = null;

  for (const task of sorted) {
    const info = getTaskScheduleInfo(task, nowMs);
    if (info.temporal === 'past') hasPastTask = true;
    if (info.temporal === 'current') currentTasks.push(task);

    if (info.pacing === 'late') {
      lateTasks.push(task);
      lateMinutes += task.plannedMinutes;
    } else if (info.pacing === 'ahead') {
      aheadTasks.push(task);
      if (task.status === 'done') {
        aheadMinutes += task.plannedMinutes;
      }
    }

    if (info.temporal === 'future' && task.status !== 'done' && !nextTask) {
      nextTask = task;
    }
  }

  let status: SchedulePacingStatus;
  if (lateTasks.length > 0 && aheadTasks.length > 0) {
    status = 'mixed';
  } else if (lateTasks.length > 0) {
    status = 'late';
  } else if (aheadTasks.length > 0) {
    status = 'ahead';
  } else if (currentTasks.length > 0 || hasPastTask) {
    status = 'on_track';
  } else {
    status = 'upcoming';
  }

  return {
    clock,
    status,
    lateTasks,
    aheadTasks,
    currentTasks,
    lateMinutes,
    aheadMinutes,
    nextTask,
  };
}
