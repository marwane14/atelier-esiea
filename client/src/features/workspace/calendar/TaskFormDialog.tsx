import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import {
  addDaysIso,
  diffDaysIso,
  formatFrenchDayLabel,
  isValidIsoDate,
  type ProjectMember,
  type Task,
  type TaskStatus,
} from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { MemberAvatar } from '@/components/ui/avatar';

interface DayOption {
  dayIndex: number;
  dayLabel: string;
  taskDate?: string;
}

interface TaskFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  projectStartDate: string;
  members: ProjectMember[];
  existingDays: DayOption[];
  task?: Task | null;
  defaultDay?: DayOption | null;
  defaultDate?: string | null;
  onSaved: (task: Task, isEdit: boolean) => void;
}

function diffTimeMinutes(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if ([sh, sm, eh, em].some((v) => !Number.isFinite(v))) return 60;
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : 60;
}

export function TaskFormDialog({
  open,
  onOpenChange,
  projectId,
  projectStartDate,
  members,
  existingDays,
  task,
  defaultDay,
  defaultDate,
  onSaved,
}: TaskFormDialogProps) {
  const isEdit = Boolean(task);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [taskDate, setTaskDate] = useState(projectStartDate);
  const [dayIndex, setDayIndex] = useState(1);
  const [dayLabel, setDayLabel] = useState('Jour 1');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [plannedMinutes, setPlannedMinutes] = useState(60);
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (task) {
      setTitle(task.title);
      setDescription(task.description);
      setTaskDate(task.taskDate);
      setDayIndex(task.dayIndex);
      setDayLabel(task.dayLabel);
      setStartTime(task.startTime);
      setEndTime(task.endTime);
      setPlannedMinutes(task.plannedMinutes);
      setStatus(task.status);
      setAssigneeIds(task.assigneeIds);
    } else if (defaultDate && isValidIsoDate(defaultDate)) {
      const computedDayIndex = Math.max(1, diffDaysIso(defaultDate, projectStartDate) + 1);
      const match = existingDays.find((d) => d.taskDate === defaultDate);
      setTitle('');
      setDescription('');
      setTaskDate(defaultDate);
      setDayIndex(match?.dayIndex ?? computedDayIndex);
      setDayLabel(match?.dayLabel ?? formatFrenchDayLabel(defaultDate));
      setStartTime('09:00');
      setEndTime('10:00');
      setPlannedMinutes(60);
      setStatus('todo');
      setAssigneeIds([]);
    } else {
      const nextDayIndex =
        defaultDay?.dayIndex ?? existingDays[0]?.dayIndex ?? 1;
      const matchedDay = existingDays.find((d) => d.dayIndex === nextDayIndex);
      const nextDate =
        defaultDay?.taskDate ??
        matchedDay?.taskDate ??
        addDaysIso(projectStartDate, Math.max(0, nextDayIndex - 1));
      const nextDayLabel =
        defaultDay?.dayLabel ?? matchedDay?.dayLabel ?? `Jour ${nextDayIndex}`;
      setTitle('');
      setDescription('');
      setTaskDate(nextDate);
      setDayIndex(nextDayIndex);
      setDayLabel(nextDayLabel);
      setStartTime('09:00');
      setEndTime('10:00');
      setPlannedMinutes(60);
      setStatus('todo');
      setAssigneeIds([]);
    }
  }, [open, task, defaultDay, defaultDate, existingDays, projectStartDate]);

  const handleTimeChange = (kind: 'start' | 'end', value: string) => {
    const nextStart = kind === 'start' ? value : startTime;
    const nextEnd = kind === 'end' ? value : endTime;
    if (kind === 'start') setStartTime(value);
    else setEndTime(value);
    const diff = diffTimeMinutes(nextStart, nextEnd);
    setPlannedMinutes(diff);
  };

  const handleDateChange = (nextDate: string) => {
    setTaskDate(nextDate);
    if (!isValidIsoDate(nextDate)) return;
    const match = existingDays.find((d) => d.taskDate === nextDate);
    if (match) {
      setDayIndex(match.dayIndex);
      setDayLabel(match.dayLabel);
    } else {
      setDayIndex(Math.max(1, diffDaysIso(nextDate, projectStartDate) + 1));
      setDayLabel(formatFrenchDayLabel(nextDate));
    }
  };

  const handleDayIndexChange = (raw: string) => {
    const parsed = Math.max(1, Number.parseInt(raw, 10) || 1);
    setDayIndex(parsed);
    const match = existingDays.find((d) => d.dayIndex === parsed);
    if (match) {
      setDayLabel(match.dayLabel);
      if (match.taskDate) setTaskDate(match.taskDate);
    } else {
      setTaskDate(addDaysIso(projectStartDate, Math.max(0, parsed - 1)));
      if (/^Jour \d+$/.test(dayLabel.trim())) {
        setDayLabel(`Jour ${parsed}`);
      }
    }
  };

  const toggleAssignee = (userId: string) => {
    setAssigneeIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        dayIndex,
        dayLabel: dayLabel.trim() || `Jour ${dayIndex}`,
        taskDate: isValidIsoDate(taskDate) ? taskDate : undefined,
        startTime,
        endTime,
        plannedMinutes: Math.max(0, Number(plannedMinutes) || 0),
        status,
        assigneeIds,
      };

      if (task) {
        const res = await apiRequest<{ task: Task }>(
          `/api/projects/${projectId}/tasks/${task.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        );
        onSaved(res.task, true);
      } else {
        const res = await apiRequest<{ task: Task }>(`/api/projects/${projectId}/tasks`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onSaved(res.task, false);
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'enregistrer la tâche.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Modifier la tâche' : 'Nouvelle tâche / créneau'}</DialogTitle>
          <DialogDescription>
            Définissez l’horaire, la durée prévue et les membres assignés.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="task-title" className="text-xs font-medium text-ink">
              Titre
            </label>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. Synthèse des interviews terrain"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="task-desc" className="text-xs font-medium text-ink">
              Description (optionnel)
            </label>
            <Textarea
              id="task-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Objectif du créneau, livrables attendus…"
              className="min-h-[72px]"
            />
          </div>

          {/* Date & Journée */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="task-date" className="text-xs font-medium text-ink">
                Date
              </label>
              <Input
                id="task-date"
                type="date"
                value={taskDate}
                onChange={(e) => handleDateChange(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="task-day-index" className="text-xs font-medium text-ink">
                N° jour
              </label>
              <Input
                id="task-day-index"
                type="number"
                min={1}
                max={365}
                value={dayIndex}
                onChange={(e) => handleDayIndexChange(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5 sm:col-span-4">
              <label htmlFor="task-day-label" className="text-xs font-medium text-ink">
                Libellé de la journée
              </label>
              <Input
                id="task-day-label"
                value={dayLabel}
                onChange={(e) => setDayLabel(e.target.value)}
                placeholder="Ex. Lundi – Comprendre"
                required
              />
            </div>
          </div>

          {existingDays.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {existingDays.map((day) => (
                <button
                  key={day.dayIndex}
                  type="button"
                  onClick={() => {
                    setDayIndex(day.dayIndex);
                    setDayLabel(day.dayLabel);
                    setTaskDate(
                      day.taskDate ?? addDaysIso(projectStartDate, Math.max(0, day.dayIndex - 1))
                    );
                  }}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                    dayIndex === day.dayIndex
                      ? 'border-stone-800 bg-stone-900 text-white'
                      : 'border-line bg-canvas text-ink-secondary hover:bg-subtle hover:text-ink'
                  )}
                >
                  J{day.dayIndex} · {day.dayLabel}
                </button>
              ))}
            </div>
          )}

          {/* Horaires & durée */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <label htmlFor="task-start" className="text-xs font-medium text-ink">
                Début
              </label>
              <Input
                id="task-start"
                type="time"
                value={startTime}
                onChange={(e) => handleTimeChange('start', e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="task-end" className="text-xs font-medium text-ink">
                Fin
              </label>
              <Input
                id="task-end"
                type="time"
                value={endTime}
                onChange={(e) => handleTimeChange('end', e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="task-planned" className="text-xs font-medium text-ink">
                Prévu (min)
              </label>
              <Input
                id="task-planned"
                type="number"
                min={0}
                max={1440}
                value={plannedMinutes}
                onChange={(e) => setPlannedMinutes(Number(e.target.value))}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="task-status" className="text-xs font-medium text-ink">
                Statut
              </label>
              <select
                id="task-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink focus-visible:border-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-200"
              >
                <option value="todo">À faire</option>
                <option value="in_progress">En cours</option>
                <option value="done">Terminé</option>
              </select>
            </div>
          </div>

          {/* Assignation multi-membres */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-ink">Membres assignés</span>
            <div className="flex flex-wrap gap-2">
              {members.map((member) => {
                const selected = assigneeIds.includes(member.userId);
                return (
                  <button
                    key={member.userId}
                    type="button"
                    onClick={() => toggleAssignee(member.userId)}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                      selected
                        ? 'border-stone-800 bg-stone-900 text-white'
                        : 'border-line bg-canvas text-ink-secondary hover:bg-subtle hover:text-ink'
                    )}
                  >
                    <MemberAvatar
                      initials={member.initials}
                      color={member.avatarColor}
                      size="xs"
                      className="ring-0"
                    />
                    <span>{member.displayName}</span>
                    {selected && <Check className="h-3 w-3" />}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Enregistrement…' : isEdit ? 'Enregistrer' : 'Créer la tâche'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
