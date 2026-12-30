import { Pause, Play, Timer } from 'lucide-react';
import type { PresenceMember, ProjectMember, Task, TaskStatus } from '@atelier/shared';
import {
  cn,
  formatDuration,
  formatElapsedSeconds,
  getTaskLiveLoggedMinutes,
  getTimerElapsedSeconds,
} from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MemberAvatar } from '@/components/ui/avatar';
import { STATUS_LABELS, STATUS_STYLES } from './TaskRow';

interface MemberOverviewViewProps {
  members: ProjectMember[];
  onlineMembers: PresenceMember[];
  tasks: Task[];
  currentUserId?: string;
  nowMs: number;
  onStatusChange: (task: Task, status: TaskStatus) => void;
  onStartTimer: (task: Task) => void;
  onStopTimer: (task: Task, entryId?: string) => void;
  onEdit: (task: Task) => void;
}

export function MemberOverviewView({
  members,
  onlineMembers,
  tasks,
  currentUserId,
  nowMs,
  onStatusChange,
  onStartTimer,
  onStopTimer,
  onEdit,
}: MemberOverviewViewProps) {
  const onlineById = new Map(onlineMembers.map((m) => [m.userId, m]));
  const unassignedTasks = tasks.filter((t) => t.assigneeIds.length === 0);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {members.map((member) => {
        const live = onlineById.get(member.userId);
        const memberTasks = tasks.filter((t) => t.assigneeIds.includes(member.userId));
        const inProgressCount = memberTasks.filter((t) => t.status === 'in_progress').length;
        const doneCount = memberTasks.filter((t) => t.status === 'done').length;
        const plannedTotal = memberTasks.reduce((acc, t) => acc + t.plannedMinutes, 0);
        const liveLoggedTotal = memberTasks.reduce(
          (acc, t) => acc + getTaskLiveLoggedMinutes(t, nowMs),
          0
        );

        let activeTimer: { task: Task; startedAt: string; entryId: string } | null = null;
        for (const t of tasks) {
          const found = (t.activeTimers ?? []).find((e) => e.userId === member.userId);
          if (found) {
            activeTimer = { task: t, startedAt: found.startedAt, entryId: found.id };
            break;
          }
        }

        // Trier : en cours d'abord, puis à faire, puis terminées
        const statusOrder: Record<TaskStatus, number> = { in_progress: 0, todo: 1, done: 2 };
        const sortedTasks = [...memberTasks].sort(
          (a, b) => statusOrder[a.status] - statusOrder[b.status] || a.dayIndex - b.dayIndex
        );

        return (
          <Card key={member.userId} className="flex flex-col">
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <MemberAvatar
                    initials={member.initials}
                    color={member.avatarColor}
                    name={member.displayName}
                    size="md"
                    online={Boolean(live)}
                  />
                  <div className="min-w-0">
                    <CardTitle className="truncate text-sm">
                      {member.displayName}
                      {currentUserId === member.userId && (
                        <span className="ml-1 text-xs font-normal text-ink-muted">(vous)</span>
                      )}
                    </CardTitle>
                    <p className="text-xs text-ink-muted">
                      {memberTasks.length} tâche(s) · {formatDuration(liveLoggedTotal)} /{' '}
                      {formatDuration(plannedTotal)}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {inProgressCount > 0 && <Badge variant="warning">{inProgressCount} en cours</Badge>}
                  <Badge variant="success">{doneCount} fait</Badge>
                </div>
              </div>

              {activeTimer && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Timer className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span className="truncate font-medium">En direct : {activeTimer.task.title}</span>
                  </span>
                  <span className="shrink-0 font-mono font-semibold">
                    {formatElapsedSeconds(getTimerElapsedSeconds(activeTimer.startedAt, nowMs))}
                  </span>
                </div>
              )}
            </CardHeader>

            <CardContent className="flex-1 space-y-1.5 pt-0">
              {sortedTasks.length === 0 ? (
                <p className="rounded-md border border-dashed border-line bg-canvas px-3 py-5 text-center text-xs text-ink-muted">
                  Aucune tâche assignée selon les filtres actuels.
                </p>
              ) : (
                sortedTasks.map((task) => {
                  const myTimer = (task.activeTimers ?? []).find((t) => t.userId === currentUserId);
                  return (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-line bg-canvas/70 px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => onEdit(task)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={cn(
                            'truncate text-xs font-medium',
                            task.status === 'done' ? 'text-ink-muted line-through' : 'text-ink'
                          )}
                        >
                          {task.title}
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          J{task.dayIndex} · {task.startTime}–{task.endTime}
                        </p>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <select
                          aria-label={`Statut de ${task.title}`}
                          value={task.status}
                          onChange={(e) => onStatusChange(task, e.target.value as TaskStatus)}
                          className={cn(
                            'h-6 rounded-full border px-2 text-[10px] font-medium focus:outline-none',
                            STATUS_STYLES[task.status]
                          )}
                        >
                          <option value="todo">{STATUS_LABELS.todo}</option>
                          <option value="in_progress">{STATUS_LABELS.in_progress}</option>
                          <option value="done">{STATUS_LABELS.done}</option>
                        </select>
                        {myTimer ? (
                          <Button
                            variant="outline"
                            size="icon-sm"
                            className="h-6 w-6 border-emerald-300 bg-emerald-50 text-emerald-900"
                            onClick={() => onStopTimer(task, myTimer.id)}
                            title="Arrêter le chrono"
                          >
                            <Pause className="h-3 w-3" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-6 w-6 text-ink-muted hover:text-ink"
                            onClick={() => onStartTimer(task)}
                            title="Démarrer le chrono"
                          >
                            <Play className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        );
      })}

      {unassignedTasks.length > 0 && (
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Non assignées ({unassignedTasks.length})</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {unassignedTasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onEdit(task)}
                className="flex items-center justify-between gap-2 rounded-md border border-dashed border-line bg-canvas px-3 py-2 text-left transition-colors hover:border-line-strong"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-ink">{task.title}</p>
                  <p className="text-[11px] text-ink-muted">
                    J{task.dayIndex} · {task.startTime}–{task.endTime}
                  </p>
                </div>
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  {STATUS_LABELS[task.status]}
                </Badge>
              </button>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
