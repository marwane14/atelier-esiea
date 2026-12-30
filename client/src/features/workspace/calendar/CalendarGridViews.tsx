import { Fragment } from 'react';
import { CalendarDays, Clock, Pause, Play, Plus } from 'lucide-react';
import {
  formatFrenchFullDate,
  formatFrenchShortDay,
  getMonthGridDatesIso,
  getWeekDatesIso,
  type ProjectMember,
  type Task,
  type TaskStatus,
} from '@atelier/shared';
import {
  cn,
  formatDuration,
  formatElapsedSeconds,
  getTaskLiveLoggedMinutes,
  getTimerElapsedSeconds,
} from '@/lib/utils';
import {
  getCurrentLocalClock,
  getNowCursorInsertIndex,
  getTaskScheduleInfo,
} from '@/lib/scheduleStatus';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { MemberAvatar } from '@/components/ui/avatar';
import { TaskRow } from './TaskRow';

const WEEKDAY_HEADERS_7 = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

const STATUS_DOT_STYLES: Record<TaskStatus, string> = {
  todo: 'border-stone-300 bg-white hover:border-stone-500',
  in_progress: 'border-amber-500 bg-amber-400 hover:bg-amber-500',
  done: 'border-emerald-600 bg-emerald-500 hover:bg-emerald-600',
};

const STATUS_CARD_STYLES: Record<TaskStatus, string> = {
  todo: 'border-line bg-surface hover:border-line-strong',
  in_progress: 'border-amber-200 bg-amber-50/60 hover:border-amber-300',
  done: 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-300',
};

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = {
  todo: 'in_progress',
  in_progress: 'done',
  done: 'todo',
};

function sortTasksByTime(list: Task[]): Task[] {
  return [...list].sort((a, b) => {
    const t = a.startTime.localeCompare(b.startTime);
    if (t !== 0) return t;
    return a.position - b.position;
  });
}

function groupTasksByDate(tasks: Task[]): Map<string, Task[]> {
  const map = new Map<string, Task[]>();
  for (const task of tasks) {
    const list = map.get(task.taskDate) ?? [];
    list.push(task);
    map.set(task.taskDate, list);
  }
  for (const [date, list] of map.entries()) {
    map.set(date, sortTasksByTime(list));
  }
  return map;
}

function extractPhaseSubtitle(tasks: Task[]): string | null {
  for (const task of tasks) {
    const match = task.dayLabel.split(/[–-]/);
    if (match.length >= 2) {
      const sub = match.slice(1).join('–').trim();
      if (sub.length > 0 && sub.length <= 28) return sub;
    }
  }
  return null;
}

function NowCursorLine({
  formattedTime,
  compact = false,
}: {
  formattedTime: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'relative flex items-center gap-1.5 select-none',
        compact ? 'my-0.5 py-0.5' : 'bg-rose-50/50 px-4 py-1.5'
      )}
      aria-label={`Heure actuelle ${formattedTime}`}
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500 ring-2 ring-rose-200" />
      <span className="shrink-0 font-mono text-[10px] font-semibold text-rose-600">
        {compact ? formattedTime : `Maintenant · ${formattedTime}`}
      </span>
      <span className="h-[1.5px] flex-1 bg-rose-400" />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                VUE JOUR                                    */
/* -------------------------------------------------------------------------- */

interface CalendarDayViewProps {
  dateIso: string;
  tasks: Task[];
  members: ProjectMember[];
  currentUserId?: string;
  nowMs: number;
  onStatusChange: (task: Task, status: TaskStatus) => void;
  onToggleAssignee: (task: Task, userId: string) => void;
  onStartTimer: (task: Task) => void;
  onStopTimer: (task: Task, entryId?: string) => void;
  onAddManualTime: (task: Task, minutes: number) => void;
  onCreateOnDate: (dateIso: string) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}

export function CalendarDayView({
  dateIso,
  tasks,
  members,
  currentUserId,
  nowMs,
  onStatusChange,
  onToggleAssignee,
  onStartTimer,
  onStopTimer,
  onAddManualTime,
  onCreateOnDate,
  onEdit,
  onDelete,
}: CalendarDayViewProps) {
  const clock = getCurrentLocalClock(nowMs);
  const isToday = dateIso === clock.todayIso;
  const dayTasks = sortTasksByTime(tasks.filter((t) => t.taskDate === dateIso));
  const phase = extractPhaseSubtitle(dayTasks);
  const doneCount = dayTasks.filter((t) => t.status === 'done').length;
  const plannedTotal = dayTasks.reduce((acc, t) => acc + t.plannedMinutes, 0);
  const loggedTotal = dayTasks.reduce((acc, t) => acc + getTaskLiveLoggedMinutes(t, nowMs), 0);
  const cursorIdx = isToday
    ? getNowCursorInsertIndex(dayTasks, clock.currentMinutes)
    : -1;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold capitalize text-ink">
            {formatFrenchFullDate(dateIso)}
          </h2>
          {isToday && (
            <Badge variant="info" className="gap-1 font-mono text-[10px]">
              <Clock className="h-3 w-3" />
              Aujourd’hui · {clock.formattedTime}
            </Badge>
          )}
          {phase && <Badge variant="outline">{phase}</Badge>}
          {dayTasks.length > 0 && (
            <span className="text-xs text-ink-muted">
              {doneCount}/{dayTasks.length} terminée(s) · {formatDuration(loggedTotal)} /{' '}
              {formatDuration(plannedTotal)}
            </span>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-ink-secondary"
          onClick={() => onCreateOnDate(dateIso)}
        >
          <Plus className="h-3.5 w-3.5" />
          Ajouter une tâche
        </Button>
      </div>

      {dayTasks.length === 0 ? (
        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
          <CalendarDays className="h-7 w-7 text-ink-muted" />
          <p className="mt-2 text-sm font-medium text-ink">Aucune tâche prévue ce jour</p>
          <p className="mt-1 text-xs text-ink-secondary">
            Ajoutez un créneau horaire pour organiser cette journée.
          </p>
          <Button size="sm" className="mt-4" onClick={() => onCreateOnDate(dateIso)}>
            <Plus className="h-3.5 w-3.5" />
            Ajouter à cette date
          </Button>
        </CardContent>
      ) : (
        <div className="divide-y divide-line">
          {dayTasks.map((task, idx) => (
            <Fragment key={task.id}>
              {isToday && cursorIdx === idx && (
                <NowCursorLine formattedTime={clock.formattedTime} />
              )}
              <TaskRow
                task={task}
                members={members}
                currentUserId={currentUserId}
                nowMs={nowMs}
                onStatusChange={onStatusChange}
                onToggleAssignee={onToggleAssignee}
                onStartTimer={onStartTimer}
                onStopTimer={onStopTimer}
                onAddManualTime={onAddManualTime}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            </Fragment>
          ))}
          {isToday && cursorIdx === dayTasks.length && (
            <NowCursorLine formattedTime={clock.formattedTime} />
          )}
        </div>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*                               VUE SEMAINE                                  */
/* -------------------------------------------------------------------------- */

interface CalendarWeekViewProps {
  anchorDate: string;
  workWeekOnly: boolean;
  tasks: Task[];
  members: ProjectMember[];
  currentUserId?: string;
  nowMs: number;
  onStatusChange: (task: Task, status: TaskStatus) => void;
  onStartTimer: (task: Task) => void;
  onStopTimer: (task: Task, entryId?: string) => void;
  onSelectDay: (dateIso: string) => void;
  onCreateOnDate: (dateIso: string) => void;
  onEdit: (task: Task) => void;
}

export function CalendarWeekView({
  anchorDate,
  workWeekOnly,
  tasks,
  members,
  currentUserId,
  nowMs,
  onStatusChange,
  onStartTimer,
  onStopTimer,
  onSelectDay,
  onCreateOnDate,
  onEdit,
}: CalendarWeekViewProps) {
  const clock = getCurrentLocalClock(nowMs);
  const membersById = new Map(members.map((m) => [m.userId, m]));
  const allWeekDates = getWeekDatesIso(anchorDate);
  const dates = workWeekOnly ? allWeekDates.slice(0, 5) : allWeekDates;
  const byDate = groupTasksByDate(tasks);

  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <div
          className={cn(
            'grid divide-x divide-line',
            workWeekOnly
              ? 'min-w-[820px] grid-cols-5'
              : 'min-w-[1040px] grid-cols-7'
          )}
        >
          {dates.map((dateIso) => {
            const isToday = dateIso === clock.todayIso;
            const dayTasks = byDate.get(dateIso) ?? [];
            const phase = extractPhaseSubtitle(dayTasks);
            const doneCount = dayTasks.filter((t) => t.status === 'done').length;
            const cursorIdx = isToday
              ? getNowCursorInsertIndex(dayTasks, clock.currentMinutes)
              : -1;

            return (
              <div
                key={dateIso}
                className={cn(
                  'flex min-h-[260px] flex-col',
                  isToday && 'bg-stone-50/70'
                )}
              >
                {/* En-tête de colonne */}
                <div className="flex items-start justify-between gap-1 border-b border-line bg-canvas px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => onSelectDay(dateIso)}
                    className="min-w-0 text-left group"
                    title="Voir cette journée en détail"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'text-xs font-semibold capitalize group-hover:underline',
                          isToday ? 'text-stone-950' : 'text-ink'
                        )}
                      >
                        {formatFrenchShortDay(dateIso)}
                      </span>
                      {isToday && (
                        <span className="rounded bg-rose-50 px-1 py-0.2 font-mono text-[10px] font-semibold text-rose-600">
                          {clock.formattedTime}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-ink-muted">
                      {phase && <span className="truncate font-medium text-ink-secondary">{phase}</span>}
                      {dayTasks.length > 0 && (
                        <span>
                          {phase ? '· ' : ''}
                          {doneCount}/{dayTasks.length}
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onCreateOnDate(dateIso)}
                    title={`Ajouter une tâche le ${formatFrenchFullDate(dateIso)}`}
                    aria-label={`Ajouter une tâche le ${dateIso}`}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Toutes les tâches du jour (aucune troncature) + curseur d'heure */}
                <div className="flex flex-1 flex-col gap-2 p-2">
                  {dayTasks.length === 0 ? (
                    <>
                      {isToday && <NowCursorLine formattedTime={clock.formattedTime} compact />}
                      <p className="py-4 text-center text-[11px] text-ink-muted">Libre</p>
                    </>
                  ) : (
                    <>
                      {dayTasks.map((task, idx) => {
                        const activeTimers = task.activeTimers ?? [];
                        const myTimer = activeTimers.find((t) => t.userId === currentUserId);
                        const hasAnyTimer = activeTimers.length > 0;
                        const schedule = getTaskScheduleInfo(task, nowMs);

                        return (
                          <Fragment key={task.id}>
                            {isToday && cursorIdx === idx && (
                              <NowCursorLine formattedTime={clock.formattedTime} compact />
                            )}
                            <div
                              className={cn(
                                'group rounded-md border p-2 text-left transition-colors',
                                STATUS_CARD_STYLES[task.status],
                                schedule.pacing === 'late' && !hasAnyTimer && 'border-rose-200 bg-rose-50/40',
                                schedule.pacing === 'current' && 'border-stone-800 ring-1 ring-stone-200',
                                hasAnyTimer && 'border-emerald-300 bg-emerald-50/50'
                              )}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <span className="font-mono text-[10px] text-ink-muted">
                                  {task.startTime}–{task.endTime}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onStatusChange(task, NEXT_STATUS[task.status])}
                                  title="Changer le statut (À faire → En cours → Terminé)"
                                  aria-label={`Changer le statut de ${task.title}`}
                                  className={cn(
                                    'mt-0.5 h-3 w-3 shrink-0 rounded-full border transition-colors',
                                    STATUS_DOT_STYLES[task.status]
                                  )}
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => onEdit(task)}
                                className={cn(
                                  'mt-1 block w-full text-left text-xs font-medium leading-snug hover:underline',
                                  task.status === 'done'
                                    ? 'text-ink-muted line-through'
                                    : 'text-ink'
                                )}
                              >
                                {task.title}
                              </button>

                              {/* Badge avance / retard / en cours */}
                              {schedule.pacing === 'late' && (
                                <span className="mt-1 inline-flex rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9px] font-medium text-rose-700">
                                  Retard
                                </span>
                              )}
                              {schedule.pacing === 'ahead' && (
                                <span className="mt-1 inline-flex rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700">
                                  Avance
                                </span>
                              )}
                              {schedule.temporal === 'current' &&
                                schedule.slotProgressPct !== undefined &&
                                task.status !== 'done' && (
                                  <div className="mt-1.5 space-y-0.5">
                                    <div className="h-1 w-full overflow-hidden rounded-full bg-stone-200">
                                      <div
                                        className="h-full rounded-full bg-rose-500 transition-all"
                                        style={{ width: `${schedule.slotProgressPct}%` }}
                                      />
                                    </div>
                                    {schedule.label && (
                                      <span className="block font-mono text-[9px] text-ink-muted">
                                        {schedule.label}
                                      </span>
                                    )}
                                  </div>
                                )}

                              <div className="mt-2 flex items-center justify-between gap-1">
                                <div className="flex -space-x-1">
                                  {task.assigneeIds.slice(0, 4).map((uid) => {
                                    const m = membersById.get(uid);
                                    if (!m) return null;
                                    return (
                                      <MemberAvatar
                                        key={uid}
                                        initials={m.initials}
                                        color={m.avatarColor}
                                        name={m.displayName}
                                        size="xs"
                                        className="h-5 w-5 text-[9px] ring-1"
                                      />
                                    );
                                  })}
                                  {task.assigneeIds.length > 4 && (
                                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-stone-200 text-[9px] font-semibold text-ink ring-1 ring-surface">
                                      +{task.assigneeIds.length - 4}
                                    </span>
                                  )}
                                </div>

                                {myTimer ? (
                                  <button
                                    type="button"
                                    onClick={() => onStopTimer(task, myTimer.id)}
                                    className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-900 hover:bg-emerald-100"
                                    title="Arrêter mon chronomètre"
                                  >
                                    <Pause className="h-2.5 w-2.5" />
                                    {formatElapsedSeconds(
                                      getTimerElapsedSeconds(myTimer.startedAt, nowMs)
                                    )}
                                  </button>
                                ) : hasAnyTimer ? (
                                  <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800">
                                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                                    Live
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onStartTimer(task)}
                                    title="Démarrer le chronomètre"
                                    aria-label={`Démarrer le chronomètre pour ${task.title}`}
                                    className="rounded p-0.5 text-ink-muted opacity-0 transition-opacity hover:bg-subtle hover:text-ink group-hover:opacity-100"
                                  >
                                    <Play className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </Fragment>
                        );
                      })}
                      {isToday && cursorIdx === dayTasks.length && (
                        <NowCursorLine formattedTime={clock.formattedTime} compact />
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*                                VUE MOIS                                    */
/* -------------------------------------------------------------------------- */

interface CalendarMonthViewProps {
  anchorDate: string;
  tasks: Task[];
  members: ProjectMember[];
  nowMs: number;
  onStatusChange: (task: Task, status: TaskStatus) => void;
  onSelectDay: (dateIso: string) => void;
  onCreateOnDate: (dateIso: string) => void;
  onEdit: (task: Task) => void;
}

export function CalendarMonthView({
  anchorDate,
  tasks,
  members,
  nowMs,
  onStatusChange,
  onSelectDay,
  onCreateOnDate,
  onEdit,
}: CalendarMonthViewProps) {
  const clock = getCurrentLocalClock(nowMs);
  const membersById = new Map(members.map((m) => [m.userId, m]));
  const year = Number(anchorDate.slice(0, 4));
  const monthIndex0 = Number(anchorDate.slice(5, 7)) - 1;
  const cells = getMonthGridDatesIso(year, monthIndex0);
  const byDate = groupTasksByDate(tasks);

  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <div className="min-w-[820px]">
          {/* En-têtes des jours de la semaine */}
          <div className="grid grid-cols-7 border-b border-line bg-canvas">
            {WEEKDAY_HEADERS_7.map((label) => (
              <div
                key={label}
                className="border-r border-line px-2.5 py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-ink-muted last:border-r-0"
              >
                {label}
              </div>
            ))}
          </div>

          {/* Grille mensuelle complète — toutes les tâches visibles sans troncature */}
          <div className="grid grid-cols-7">
            {cells.map((cell, idx) => {
              const dayTasks = byDate.get(cell.date) ?? [];
              const dayNumber = Number(cell.date.slice(8, 10));
              const isToday = cell.date === clock.todayIso;
              const isLastInRow = (idx + 1) % 7 === 0;
              const totalCells = cells.length;
              const isLastRow = idx >= totalCells - 7;

              return (
                <div
                  key={cell.date}
                  className={cn(
                    'group flex min-h-[116px] flex-col p-1.5 transition-colors',
                    !isLastInRow && 'border-r border-line',
                    !isLastRow && 'border-b border-line',
                    cell.inCurrentMonth ? 'bg-surface' : 'bg-canvas/70',
                    isToday && 'bg-stone-50 ring-1 ring-inset ring-rose-200'
                  )}
                >
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectDay(cell.date)}
                        title={`Voir le ${formatFrenchFullDate(cell.date)}`}
                        className={cn(
                          'inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 text-xs font-medium transition-colors',
                          isToday
                            ? 'bg-stone-900 text-white'
                            : cell.inCurrentMonth
                              ? 'text-ink hover:bg-subtle'
                              : 'text-ink-muted hover:bg-subtle hover:text-ink'
                        )}
                      >
                        {dayNumber}
                      </button>
                      {isToday && (
                        <span className="font-mono text-[10px] font-semibold text-rose-600">
                          {clock.formattedTime}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {dayTasks.length > 0 && (
                        <span className="text-[10px] text-ink-muted">{dayTasks.length}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => onCreateOnDate(cell.date)}
                        title={`Ajouter une tâche le ${formatFrenchFullDate(cell.date)}`}
                        aria-label={`Ajouter une tâche le ${cell.date}`}
                        className="flex h-5 w-5 items-center justify-center rounded text-ink-muted opacity-0 transition-opacity hover:bg-subtle hover:text-ink group-hover:opacity-100"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Liste intégrale des tâches du jour */}
                  <div className="flex flex-col gap-1">
                    {dayTasks.map((task) => {
                      const activeTimer = (task.activeTimers ?? [])[0];
                      const assignee = task.assigneeIds[0]
                        ? membersById.get(task.assigneeIds[0])
                        : undefined;
                      const schedule = getTaskScheduleInfo(task, nowMs);

                      return (
                        <div
                          key={task.id}
                          className={cn(
                            'flex items-start gap-1 rounded border px-1.5 py-1 text-[11px] leading-tight transition-colors',
                            STATUS_CARD_STYLES[task.status],
                            schedule.pacing === 'late' && !activeTimer && 'border-rose-200 bg-rose-50/50',
                            schedule.pacing === 'ahead' && 'border-emerald-200 bg-emerald-50/60',
                            schedule.pacing === 'current' && 'border-stone-700',
                            activeTimer && 'border-emerald-300 bg-emerald-50/70'
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => onStatusChange(task, NEXT_STATUS[task.status])}
                            title="Changer le statut"
                            aria-label={`Changer le statut de ${task.title}`}
                            className={cn(
                              'mt-[3px] h-2.5 w-2.5 shrink-0 rounded-full border transition-colors',
                              STATUS_DOT_STYLES[task.status]
                            )}
                          />
                          <button
                            type="button"
                            onClick={() => onEdit(task)}
                            className="min-w-0 flex-1 text-left"
                            title={`${task.startTime}–${task.endTime} · ${task.title}${schedule.label ? ` (${schedule.label})` : ''}`}
                          >
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-[10px] text-ink-muted">
                                {task.startTime}
                              </span>
                              <span
                                className={cn(
                                  'truncate font-medium',
                                  task.status === 'done'
                                    ? 'text-ink-muted line-through'
                                    : 'text-ink'
                                )}
                              >
                                {task.title}
                              </span>
                            </div>
                            {(activeTimer ||
                              assignee ||
                              task.assigneeIds.length > 1 ||
                              schedule.pacing === 'late' ||
                              schedule.pacing === 'ahead') && (
                              <div className="mt-0.5 flex items-center justify-between gap-1 text-[9px] text-ink-muted">
                                <span className="truncate">
                                  {task.assigneeIds
                                    .slice(0, 3)
                                    .map((uid) => membersById.get(uid)?.initials)
                                    .filter(Boolean)
                                    .join(', ')}
                                  {task.assigneeIds.length > 3
                                    ? ` +${task.assigneeIds.length - 3}`
                                    : ''}
                                </span>
                                {activeTimer ? (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-emerald-800">
                                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                                    {formatElapsedSeconds(
                                      getTimerElapsedSeconds(activeTimer.startedAt, nowMs)
                                    )}
                                  </span>
                                ) : schedule.pacing === 'late' ? (
                                  <span className="shrink-0 font-medium text-rose-700">
                                    Retard
                                  </span>
                                ) : schedule.pacing === 'ahead' ? (
                                  <span className="shrink-0 font-medium text-emerald-700">
                                    Avance
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Card>
  );
}
