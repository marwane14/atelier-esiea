import React, { useState } from 'react';
import {
  Check,
  Clock,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { ProjectMember, Task, TaskStatus } from '@atelier/shared';
import {
  cn,
  formatDuration,
  formatElapsedSeconds,
  getTaskLiveLoggedMinutes,
  getTimerElapsedSeconds,
} from '@/lib/utils';
import { getTaskScheduleInfo } from '@/lib/scheduleStatus';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MemberAvatar } from '@/components/ui/avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'À faire',
  in_progress: 'En cours',
  done: 'Terminé',
};

export const STATUS_STYLES: Record<TaskStatus, string> = {
  todo: 'border-line bg-subtle text-ink-secondary',
  in_progress: 'border-amber-200 bg-amber-50 text-amber-800',
  done: 'border-emerald-200 bg-emerald-50 text-emerald-800',
};

interface TaskRowProps {
  task: Task;
  members: ProjectMember[];
  currentUserId?: string;
  nowMs: number;
  onStatusChange: (task: Task, status: TaskStatus) => void;
  onToggleAssignee: (task: Task, userId: string) => void;
  onStartTimer: (task: Task) => void;
  onStopTimer: (task: Task, entryId?: string) => void;
  onAddManualTime: (task: Task, minutes: number) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}

export function TaskRow({
  task,
  members,
  currentUserId,
  nowMs,
  onStatusChange,
  onToggleAssignee,
  onStartTimer,
  onStopTimer,
  onAddManualTime,
  onEdit,
  onDelete,
}: TaskRowProps) {
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('');

  const membersById = new Map(members.map((m) => [m.userId, m]));
  const activeTimers = task.activeTimers ?? [];
  const myTimer = activeTimers.find((t) => t.userId === currentUserId);
  const liveLoggedMinutes = getTaskLiveLoggedMinutes(task, nowMs);
  const isOvertime = task.plannedMinutes > 0 && liveLoggedMinutes > task.plannedMinutes;
  const schedule = getTaskScheduleInfo(task, nowMs);

  const handleCustomTimeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number.parseInt(customMinutes, 10);
    if (!Number.isFinite(mins) || mins < 1 || mins > 1440) return;
    onAddManualTime(task, mins);
    setCustomMinutes('');
    setQuickAddOpen(false);
  };

  const handleQuickAdd = (minutes: number) => {
    onAddManualTime(task, minutes);
    setQuickAddOpen(false);
  };

  return (
    <div
      className={cn(
        'flex flex-col gap-3 border-l-2 border-l-transparent px-4 py-3.5 transition-colors hover:bg-canvas/60 lg:flex-row lg:items-center lg:gap-4',
        myTimer && 'bg-emerald-50/40 hover:bg-emerald-50/60',
        schedule.pacing === 'late' && !myTimer && 'border-l-rose-400 bg-rose-50/20',
        schedule.pacing === 'current' && 'border-l-stone-900 bg-stone-50/60'
      )}
    >
      {/* Horaire + Titre + Description */}
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div className="w-[88px] shrink-0 pt-0.5 font-mono text-xs text-ink-muted">
          {task.startTime}–{task.endTime}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'text-sm font-medium',
                task.status === 'done' ? 'text-ink-muted line-through' : 'text-ink'
              )}
            >
              {task.title}
            </span>

            {schedule.pacing === 'late' && schedule.label && (
              <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700">
                {schedule.label}
              </span>
            )}

            {schedule.pacing === 'ahead' && schedule.label && (
              <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                {schedule.label}
              </span>
            )}

            {schedule.pacing === 'current' && schedule.label && (
              <span className="inline-flex items-center gap-1 rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-800">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                Maintenant · {schedule.label}
              </span>
            )}

            {/* Pastilles des membres avec un chrono actif sur cette tâche */}
            {activeTimers.map((timer) => {
              const timerMember = timer.userId ? membersById.get(timer.userId) : undefined;
              return (
                <span
                  key={timer.id}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800"
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  <span>{timerMember ? timerMember.initials : '…'}</span>
                  <span className="font-mono">
                    {formatElapsedSeconds(getTimerElapsedSeconds(timer.startedAt, nowMs))}
                  </span>
                </span>
              );
            })}
          </div>

          {task.description && (
            <p className="line-clamp-2 text-xs leading-relaxed text-ink-secondary">
              {task.description}
            </p>
          )}

          {schedule.temporal === 'current' &&
            schedule.slotProgressPct !== undefined &&
            task.status !== 'done' && (
              <div className="pt-1">
                <div className="h-1 w-full max-w-[260px] overflow-hidden rounded-full bg-stone-200">
                  <div
                    className="h-full rounded-full bg-rose-500 transition-all"
                    style={{ width: `${schedule.slotProgressPct}%` }}
                  />
                </div>
              </div>
            )}
        </div>
      </div>

      {/* Contrôles droite : Statut, Assignés, Temps, Chrono, Menu */}
      <div className="flex flex-wrap items-center gap-2 pl-[100px] lg:shrink-0 lg:flex-nowrap lg:pl-0">
        {/* Sélecteur de statut rapide */}
        <select
          aria-label={`Statut de ${task.title}`}
          value={task.status}
          onChange={(e) => onStatusChange(task, e.target.value as TaskStatus)}
          className={cn(
            'h-7 rounded-full border px-2.5 text-[11px] font-medium focus:outline-none focus:ring-2 focus:ring-stone-300',
            STATUS_STYLES[task.status]
          )}
        >
          <option value="todo">{STATUS_LABELS.todo}</option>
          <option value="in_progress">{STATUS_LABELS.in_progress}</option>
          <option value="done">{STATUS_LABELS.done}</option>
        </select>

        {/* Assignation multi-membres */}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              title="Assigner des membres"
              className="inline-flex h-8 items-center rounded-md border border-transparent px-1.5 transition-colors hover:border-line hover:bg-subtle"
            >
              {task.assigneeIds.length === 0 ? (
                <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                  <UserPlus className="h-3.5 w-3.5" />
                </span>
              ) : (
                <span className="flex -space-x-1.5">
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
                      />
                    );
                  })}
                  {task.assigneeIds.length > 4 && (
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-stone-200 text-[10px] font-semibold text-ink ring-2 ring-surface">
                      +{task.assigneeIds.length - 4}
                    </span>
                  )}
                </span>
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-60 p-2">
            <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-ink-muted">
              Assigner à
            </p>
            <div className="mt-1 space-y-0.5">
              {members.map((member) => {
                const assigned = task.assigneeIds.includes(member.userId);
                return (
                  <button
                    key={member.userId}
                    type="button"
                    onClick={() => onToggleAssignee(task, member.userId)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                      assigned ? 'bg-subtle font-medium text-ink' : 'text-ink-secondary hover:bg-canvas'
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <MemberAvatar
                        initials={member.initials}
                        color={member.avatarColor}
                        size="xs"
                        className="ring-0"
                      />
                      <span className="truncate">{member.displayName}</span>
                    </span>
                    {assigned && <Check className="h-3.5 w-3.5 shrink-0 text-stone-800" />}
                  </button>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>

        {/* Temps réel vs prévu */}
        <div
          className={cn(
            'inline-flex min-w-[96px] items-center justify-end gap-1 font-mono text-[11px]',
            isOvertime ? 'font-semibold text-amber-700' : 'text-ink-secondary'
          )}
          title="Temps réel cumulé / temps prévu"
        >
          <Clock className="h-3 w-3 shrink-0 text-ink-muted" />
          <span>{formatDuration(liveLoggedMinutes)}</span>
          <span className="text-ink-muted">/ {formatDuration(task.plannedMinutes)}</span>
        </div>

        {/* Bouton Start / Pause chrono */}
        {myTimer ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onStopTimer(task, myTimer.id)}
            className="h-7 gap-1 border-emerald-300 bg-emerald-50 px-2.5 text-xs text-emerald-900 hover:bg-emerald-100"
            title="Arrêter mon chronomètre"
          >
            <Pause className="h-3 w-3" />
            <span className="font-mono">
              {formatElapsedSeconds(getTimerElapsedSeconds(myTimer.startedAt, nowMs))}
            </span>
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onStartTimer(task)}
            className="h-7 gap-1 px-2 text-xs text-ink-secondary hover:text-ink"
            title="Démarrer le chronomètre"
          >
            <Play className="h-3 w-3" />
            <span>Start</span>
          </Button>
        )}

        {/* Saisie rapide de temps */}
        <Popover open={quickAddOpen} onOpenChange={setQuickAddOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7 text-ink-muted hover:text-ink"
              title="Ajouter du temps manuellement"
              aria-label={`Ajouter du temps sur ${task.title}`}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56 space-y-2.5 p-3">
            <p className="text-xs font-medium text-ink">Saisie rapide</p>
            <div className="grid grid-cols-3 gap-1.5">
              <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => handleQuickAdd(15)}>
                +15m
              </Button>
              <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => handleQuickAdd(30)}>
                +30m
              </Button>
              <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => handleQuickAdd(60)}>
                +1h
              </Button>
            </div>
            <form onSubmit={handleCustomTimeSubmit} className="flex items-center gap-1.5">
              <Input
                type="number"
                min={1}
                max={1440}
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                placeholder="min"
                className="h-8 text-xs"
              />
              <Button type="submit" size="sm" className="h-8 px-2.5 text-xs">
                Ajouter
              </Button>
            </form>
          </PopoverContent>
        </Popover>

        {/* Actions Modifier / Supprimer */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7 text-ink-muted hover:text-ink"
              aria-label={`Actions pour ${task.title}`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onEdit(task)}>
              <Pencil className="h-4 w-4 text-ink-secondary" />
              Modifier la tâche
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-red-700 focus:bg-red-50 focus:text-red-800"
              onSelect={() => onDelete(task)}
            >
              <Trash2 className="h-4 w-4" />
              Supprimer
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
