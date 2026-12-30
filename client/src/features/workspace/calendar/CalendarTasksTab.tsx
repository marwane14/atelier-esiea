import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus, RotateCcw, Users } from 'lucide-react';
import type { PresenceMember, ProjectMember, Task, TaskStatus } from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { cn, formatDuration, getTaskLiveLoggedMinutes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { TaskRow } from './TaskRow';
import { MemberOverviewView } from './MemberOverviewView';
import { TaskFormDialog } from './TaskFormDialog';

interface CalendarTasksTabProps {
  projectId: string;
  members: ProjectMember[];
  onlineMembers: PresenceMember[];
  tasks: Task[];
  currentUserId?: string;
  nowMs: number;
  initialMemberFilter?: string | null;
  onConsumeInitialMemberFilter?: () => void;
  onTasksChanged: () => void;
}

export function CalendarTasksTab({
  projectId,
  members,
  onlineMembers,
  tasks,
  currentUserId,
  nowMs,
  initialMemberFilter,
  onConsumeInitialMemberFilter,
  onTasksChanged,
}: CalendarTasksTabProps) {
  const [viewMode, setViewMode] = useState<'days' | 'members'>('days');
  const [memberFilter, setMemberFilter] = useState<string>('all'); // 'all' | 'me' | 'unassigned' | userId
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all');
  const [dayFilter, setDayFilter] = useState<number | 'all'>('all');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [defaultDay, setDefaultDay] = useState<{ dayIndex: number; dayLabel: string } | null>(null);

  useEffect(() => {
    if (initialMemberFilter) {
      setMemberFilter(initialMemberFilter);
      setViewMode('members');
      onConsumeInitialMemberFilter?.();
    }
  }, [initialMemberFilter, onConsumeInitialMemberFilter]);

  // Liste dynamique des journées existantes
  const existingDays = useMemo(() => {
    const map = new Map<number, string>();
    for (const t of tasks) {
      if (!map.has(t.dayIndex)) {
        map.set(t.dayIndex, t.dayLabel);
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([dayIndex, dayLabel]) => ({ dayIndex, dayLabel }));
  }, [tasks]);

  // Application des filtres
  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (statusFilter !== 'all' && task.status !== statusFilter) return false;
      if (dayFilter !== 'all' && task.dayIndex !== dayFilter) return false;
      if (memberFilter === 'me') {
        if (!currentUserId || !task.assigneeIds.includes(currentUserId)) return false;
      } else if (memberFilter === 'unassigned') {
        if (task.assigneeIds.length > 0) return false;
      } else if (memberFilter !== 'all') {
        if (!task.assigneeIds.includes(memberFilter)) return false;
      }
      return true;
    });
  }, [tasks, statusFilter, dayFilter, memberFilter, currentUserId]);

  // Groupement par journée
  const tasksByDay = useMemo(() => {
    const groups = new Map<number, { dayIndex: number; dayLabel: string; tasks: Task[] }>();
    for (const task of filteredTasks) {
      const existing = groups.get(task.dayIndex);
      if (existing) {
        existing.tasks.push(task);
      } else {
        groups.set(task.dayIndex, {
          dayIndex: task.dayIndex,
          dayLabel: task.dayLabel,
          tasks: [task],
        });
      }
    }
    return Array.from(groups.values()).sort((a, b) => a.dayIndex - b.dayIndex);
  }, [filteredTasks]);

  // Métriques globales (non filtrées)
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((t) => t.status === 'done').length;
  const inProgressTasks = tasks.filter((t) => t.status === 'in_progress').length;
  const plannedTotal = tasks.reduce((acc, t) => acc + t.plannedMinutes, 0);
  const liveLoggedTotal = tasks.reduce((acc, t) => acc + getTaskLiveLoggedMinutes(t, nowMs), 0);
  const activeTimersCount = tasks.reduce((acc, t) => acc + (t.activeTimers?.length ?? 0), 0);
  const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const hasActiveFilters =
    memberFilter !== 'all' || statusFilter !== 'all' || dayFilter !== 'all';

  const resetFilters = () => {
    setMemberFilter('all');
    setStatusFilter('all');
    setDayFilter('all');
  };

  const openCreateTask = (day?: { dayIndex: number; dayLabel: string }) => {
    setEditingTask(null);
    setDefaultDay(day ?? null);
    setDialogOpen(true);
  };

  const openEditTask = (task: Task) => {
    setEditingTask(task);
    setDefaultDay(null);
    setDialogOpen(true);
  };

  const handleStatusChange = async (task: Task, status: TaskStatus) => {
    await apiRequest(`/api/projects/${projectId}/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    onTasksChanged();
  };

  const handleToggleAssignee = async (task: Task, userId: string) => {
    const next = task.assigneeIds.includes(userId)
      ? task.assigneeIds.filter((id) => id !== userId)
      : [...task.assigneeIds, userId];
    await apiRequest(`/api/projects/${projectId}/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ assigneeIds: next }),
    });
    onTasksChanged();
  };

  const handleStartTimer = async (task: Task) => {
    await apiRequest(`/api/projects/${projectId}/tasks/${task.id}/timer/start`, {
      method: 'POST',
    });
    onTasksChanged();
  };

  const handleStopTimer = async (task: Task, entryId?: string) => {
    await apiRequest(`/api/projects/${projectId}/tasks/${task.id}/timer/stop`, {
      method: 'POST',
      body: JSON.stringify(entryId ? { entryId } : {}),
    });
    onTasksChanged();
  };

  const handleAddManualTime = async (task: Task, durationMinutes: number) => {
    await apiRequest(`/api/projects/${projectId}/tasks/${task.id}/time-entries`, {
      method: 'POST',
      body: JSON.stringify({ durationMinutes }),
    });
    onTasksChanged();
  };

  const handleDeleteTask = async (task: Task) => {
    if (!window.confirm(`Supprimer la tâche « ${task.title} » ?`)) return;
    await apiRequest(`/api/projects/${projectId}/tasks/${task.id}`, { method: 'DELETE' });
    onTasksChanged();
  };

  return (
    <div className="space-y-5">
      {/* Bandeau de synthèse */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-ink-muted">Avancement</p>
            <p className="mt-1 text-xl font-semibold text-ink">{progressPct}%</p>
            <p className="text-xs text-ink-secondary">
              {doneTasks} / {totalTasks} terminées
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-ink-muted">En cours</p>
            <p className="mt-1 text-xl font-semibold text-ink">{inProgressTasks}</p>
            <p className="text-xs text-ink-secondary">tâche(s) active(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-ink-muted">Temps cumulé</p>
            <p className="mt-1 text-xl font-semibold text-ink">
              {formatDuration(liveLoggedTotal)}
            </p>
            <p className="text-xs text-ink-secondary">
              sur {formatDuration(plannedTotal)} prévu
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-ink-muted">Chronos actifs</p>
            <div className="mt-1 flex items-center gap-2">
              <p className="text-xl font-semibold text-ink">{activeTimersCount}</p>
              {activeTimersCount > 0 && (
                <Badge variant="success" className="text-[10px]">
                  En direct
                </Badge>
              )}
            </div>
            <p className="text-xs text-ink-secondary">synchronisés</p>
          </CardContent>
        </Card>
      </div>

      {/* Barre de mode, filtres et action */}
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-3 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {/* Sélecteur de vue */}
          <div className="inline-flex rounded-md border border-line bg-canvas p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('days')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors',
                viewMode === 'days'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Planning
            </button>
            <button
              type="button"
              onClick={() => setViewMode('members')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors',
                viewMode === 'members'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              )}
            >
              <Users className="h-3.5 w-3.5" />
              Par membre
            </button>
          </div>

          {/* Raccourci Tous / Mes tâches */}
          <div className="inline-flex rounded-md border border-line bg-canvas p-0.5">
            <button
              type="button"
              onClick={() => setMemberFilter('all')}
              className={cn(
                'rounded px-2.5 py-1 text-xs font-medium transition-colors',
                memberFilter === 'all'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              )}
            >
              Tous
            </button>
            <button
              type="button"
              onClick={() => setMemberFilter('me')}
              className={cn(
                'rounded px-2.5 py-1 text-xs font-medium transition-colors',
                memberFilter === 'me'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              )}
            >
              Mes tâches
            </button>
          </div>

          {/* Filtre par membre */}
          <select
            aria-label="Filtrer par membre"
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
            className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-stone-200"
          >
            <option value="all">Tous les membres</option>
            <option value="me">Mes tâches</option>
            <option value="unassigned">Non assignées</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.displayName}
              </option>
            ))}
          </select>

          {/* Filtre par statut */}
          <select
            aria-label="Filtrer par statut"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
            className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-stone-200"
          >
            <option value="all">Tous les statuts</option>
            <option value="todo">À faire</option>
            <option value="in_progress">En cours</option>
            <option value="done">Terminé</option>
          </select>

          {/* Filtre par journée */}
          {existingDays.length > 0 && (
            <select
              aria-label="Filtrer par journée"
              value={dayFilter === 'all' ? 'all' : String(dayFilter)}
              onChange={(e) =>
                setDayFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-stone-200"
            >
              <option value="all">Toutes les journées</option>
              {existingDays.map((d) => (
                <option key={d.dayIndex} value={d.dayIndex}>
                  J{d.dayIndex} · {d.dayLabel}
                </option>
              ))}
            </select>
          )}

          {hasActiveFilters && (
            <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={resetFilters}>
              <RotateCcw className="h-3 w-3" />
              Réinitialiser
            </Button>
          )}
        </div>

        <Button size="sm" onClick={() => openCreateTask()}>
          <Plus className="h-3.5 w-3.5" />
          Nouvelle tâche
        </Button>
      </div>

      {/* Contenu principal : Planning par journées OU Vue par membre */}
      {viewMode === 'members' ? (
        <MemberOverviewView
          members={members}
          onlineMembers={onlineMembers}
          tasks={filteredTasks}
          currentUserId={currentUserId}
          nowMs={nowMs}
          onStatusChange={(t, s) => void handleStatusChange(t, s)}
          onStartTimer={(t) => void handleStartTimer(t)}
          onStopTimer={(t, id) => void handleStopTimer(t, id)}
          onEdit={openEditTask}
        />
      ) : tasksByDay.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <CalendarDays className="h-7 w-7 text-ink-muted" />
            <p className="mt-2 text-sm font-medium text-ink">
              {tasks.length === 0
                ? 'Aucune tâche pour ce projet'
                : 'Aucune tâche ne correspond aux filtres sélectionnés'}
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              {tasks.length === 0
                ? 'Ajoutez un premier créneau ou une tâche libre pour démarrer le suivi.'
                : 'Modifiez ou réinitialisez les filtres pour afficher les créneaux.'}
            </p>
            <div className="mt-4 flex gap-2">
              {hasActiveFilters && (
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  Réinitialiser les filtres
                </Button>
              )}
              <Button size="sm" onClick={() => openCreateTask()}>
                <Plus className="h-3.5 w-3.5" />
                Créer une tâche
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {tasksByDay.map((group) => {
            const dayDone = group.tasks.filter((t) => t.status === 'done').length;
            const dayPlanned = group.tasks.reduce((acc, t) => acc + t.plannedMinutes, 0);
            const dayLogged = group.tasks.reduce(
              (acc, t) => acc + getTaskLiveLoggedMinutes(t, nowMs),
              0
            );
            return (
              <Card key={group.dayIndex} className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="font-mono text-[10px]">
                      Jour {group.dayIndex}
                    </Badge>
                    <h2 className="text-sm font-semibold text-ink">{group.dayLabel}</h2>
                    <span className="text-xs text-ink-muted">
                      {dayDone}/{group.tasks.length} terminée(s) · {formatDuration(dayLogged)} /{' '}
                      {formatDuration(dayPlanned)}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-ink-secondary"
                    onClick={() =>
                      openCreateTask({ dayIndex: group.dayIndex, dayLabel: group.dayLabel })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ajouter
                  </Button>
                </div>

                <div className="divide-y divide-line">
                  {group.tasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      members={members}
                      currentUserId={currentUserId}
                      nowMs={nowMs}
                      onStatusChange={(t, s) => void handleStatusChange(t, s)}
                      onToggleAssignee={(t, uid) => void handleToggleAssignee(t, uid)}
                      onStartTimer={(t) => void handleStartTimer(t)}
                      onStopTimer={(t, id) => void handleStopTimer(t, id)}
                      onAddManualTime={(t, mins) => void handleAddManualTime(t, mins)}
                      onEdit={openEditTask}
                      onDelete={(t) => void handleDeleteTask(t)}
                    />
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <TaskFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        members={members}
        existingDays={existingDays}
        task={editingTask}
        defaultDay={defaultDay}
        onSaved={() => onTasksChanged()}
      />
    </div>
  );
}
