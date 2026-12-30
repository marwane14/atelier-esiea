import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  addDaysIso,
  addMonthsIso,
  formatFrenchFullDate,
  formatFrenchMonthTitle,
  formatFrenchShortDay,
  formatFrenchWeekRange,
  getMonthGridDatesIso,
  getWeekDatesIso,
  todayIsoDate,
  type CalendarHorizon,
  type CalendarViewMode,
  type PresenceMember,
  type ProjectDetail,
  type Task,
  type TaskStatus,
} from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { cn, formatDuration, getTaskLiveLoggedMinutes } from '@/lib/utils';
import { computeSchedulePacing } from '@/lib/scheduleStatus';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TaskRow } from './TaskRow';
import { MemberOverviewView } from './MemberOverviewView';
import { TaskFormDialog } from './TaskFormDialog';
import { CalendarDayView, CalendarMonthView, CalendarWeekView } from './CalendarGridViews';

interface CalendarTasksTabProps {
  project: ProjectDetail;
  onlineMembers: PresenceMember[];
  tasks: Task[];
  currentUserId?: string;
  nowMs: number;
  initialMemberFilter?: string | null;
  onConsumeInitialMemberFilter?: () => void;
  onTasksChanged: () => void;
  onProjectUpdated: (project: ProjectDetail) => void;
}

export function CalendarTasksTab({
  project,
  onlineMembers,
  tasks,
  currentUserId,
  nowMs,
  initialMemberFilter,
  onConsumeInitialMemberFilter,
  onTasksChanged,
  onProjectUpdated,
}: CalendarTasksTabProps) {
  const projectId = project.id;
  const members = project.members;

  // Vue initiale pilotée par la configuration du projet ('week' -> Semaine, 'month' -> Mois)
  const [viewMode, setViewMode] = useState<CalendarViewMode>(project.calendarHorizon);
  const [workWeekOnly, setWorkWeekOnly] = useState(
    project.templateType === 'esiea_sprint'
  );
  const [anchorDate, setAnchorDate] = useState<string>(() => {
    const today = todayIsoDate();
    if (tasks.some((t) => t.taskDate === today)) return today;
    return project.calendarStartDate;
  });

  const [memberFilter, setMemberFilter] = useState<string>('all'); // 'all' | 'me' | 'unassigned' | userId
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all');
  const [dayFilter, setDayFilter] = useState<number | 'all'>('all');

  // Popover de configuration calendrier (1 semaine / 1 mois + date de début)
  const [configOpen, setConfigOpen] = useState(false);
  const [draftStartDate, setDraftStartDate] = useState(project.calendarStartDate);
  const [shiftTaskDates, setShiftTaskDates] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [defaultDay, setDefaultDay] = useState<{
    dayIndex: number;
    dayLabel: string;
    taskDate?: string;
  } | null>(null);
  const [defaultDate, setDefaultDate] = useState<string | null>(null);

  useEffect(() => {
    setDraftStartDate(project.calendarStartDate);
  }, [project.calendarStartDate]);

  useEffect(() => {
    if (initialMemberFilter) {
      setMemberFilter(initialMemberFilter);
      setViewMode('members');
      onConsumeInitialMemberFilter?.();
    }
  }, [initialMemberFilter, onConsumeInitialMemberFilter]);

  // Liste dynamique des journées existantes
  const existingDays = useMemo(() => {
    const map = new Map<number, { dayIndex: number; dayLabel: string; taskDate?: string }>();
    for (const t of tasks) {
      if (!map.has(t.dayIndex)) {
        map.set(t.dayIndex, {
          dayIndex: t.dayIndex,
          dayLabel: t.dayLabel,
          taskDate: t.taskDate,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.dayIndex - b.dayIndex);
  }, [tasks]);

  // Application des filtres
  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (statusFilter !== 'all' && task.status !== statusFilter) return false;
      if (viewMode === 'list' && dayFilter !== 'all' && task.dayIndex !== dayFilter) return false;
      if (memberFilter === 'me') {
        if (!currentUserId || !task.assigneeIds.includes(currentUserId)) return false;
      } else if (memberFilter === 'unassigned') {
        if (task.assigneeIds.length > 0) return false;
      } else if (memberFilter !== 'all') {
        if (!task.assigneeIds.includes(memberFilter)) return false;
      }
      return true;
    });
  }, [tasks, statusFilter, dayFilter, memberFilter, currentUserId, viewMode]);

  // Groupement par journée (pour la vue Liste)
  const tasksByDay = useMemo(() => {
    const groups = new Map<
      number,
      { dayIndex: number; dayLabel: string; taskDate?: string; tasks: Task[] }
    >();
    for (const task of filteredTasks) {
      const existing = groups.get(task.dayIndex);
      if (existing) {
        existing.tasks.push(task);
      } else {
        groups.set(task.dayIndex, {
          dayIndex: task.dayIndex,
          dayLabel: task.dayLabel,
          taskDate: task.taskDate,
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
  const pacing = useMemo(() => computeSchedulePacing(tasks, nowMs), [tasks, nowMs]);

  // Synthèse de la période affichée (vues Jour / Semaine / Mois)
  const periodInfo = useMemo(() => {
    if (viewMode === 'day') {
      const list = filteredTasks.filter((t) => t.taskDate === anchorDate);
      return {
        label: formatFrenchFullDate(anchorDate),
        tasksCount: list.length,
        doneCount: list.filter((t) => t.status === 'done').length,
        plannedMinutes: list.reduce((acc, t) => acc + t.plannedMinutes, 0),
      };
    }
    if (viewMode === 'week') {
      const weekDates = getWeekDatesIso(anchorDate);
      const visibleDates = workWeekOnly ? weekDates.slice(0, 5) : weekDates;
      const dateSet = new Set(visibleDates);
      const list = filteredTasks.filter((t) => dateSet.has(t.taskDate));
      return {
        label: formatFrenchWeekRange(anchorDate, workWeekOnly),
        tasksCount: list.length,
        doneCount: list.filter((t) => t.status === 'done').length,
        plannedMinutes: list.reduce((acc, t) => acc + t.plannedMinutes, 0),
      };
    }
    if (viewMode === 'month') {
      const y = Number(anchorDate.slice(0, 4));
      const m0 = Number(anchorDate.slice(5, 7)) - 1;
      const monthPrefix = `${y}-${String(m0 + 1).padStart(2, '0')}-`;
      const cells = getMonthGridDatesIso(y, m0);
      const gridSet = new Set(cells.map((c) => c.date));
      const list = filteredTasks.filter((t) => t.taskDate.startsWith(monthPrefix));
      const gridCount = filteredTasks.filter((t) => gridSet.has(t.taskDate)).length;
      return {
        label: formatFrenchMonthTitle(anchorDate),
        tasksCount: list.length,
        gridCount,
        doneCount: list.filter((t) => t.status === 'done').length,
        plannedMinutes: list.reduce((acc, t) => acc + t.plannedMinutes, 0),
      };
    }
    return null;
  }, [viewMode, anchorDate, workWeekOnly, filteredTasks]);

  const hasActiveFilters =
    memberFilter !== 'all' || statusFilter !== 'all' || dayFilter !== 'all';

  const resetFilters = () => {
    setMemberFilter('all');
    setStatusFilter('all');
    setDayFilter('all');
  };

  const handleNavigatePeriod = (direction: -1 | 1) => {
    if (viewMode === 'day') {
      setAnchorDate((prev) => addDaysIso(prev, direction));
    } else if (viewMode === 'week') {
      setAnchorDate((prev) => addDaysIso(prev, direction * 7));
    } else if (viewMode === 'month') {
      setAnchorDate((prev) => addMonthsIso(prev, direction));
    }
  };

  const handleSaveHorizon = async (horizon: CalendarHorizon) => {
    setSavingConfig(true);
    try {
      const res = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({ calendarHorizon: horizon }),
      });
      onProjectUpdated(res.project);
      setViewMode(horizon);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveStartDate = async () => {
    if (!draftStartDate || draftStartDate === project.calendarStartDate) {
      setConfigOpen(false);
      return;
    }
    setSavingConfig(true);
    try {
      const res = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          calendarStartDate: draftStartDate,
          shiftTaskDates,
        }),
      });
      onProjectUpdated(res.project);
      setAnchorDate(draftStartDate);
      if (shiftTaskDates) {
        onTasksChanged();
      }
      setConfigOpen(false);
    } finally {
      setSavingConfig(false);
    }
  };

  const openCreateTask = (day?: { dayIndex: number; dayLabel: string; taskDate?: string }) => {
    setEditingTask(null);
    setDefaultDay(day ?? null);
    setDefaultDate(null);
    setDialogOpen(true);
  };

  const openCreateOnDate = (dateIso: string) => {
    setEditingTask(null);
    setDefaultDay(null);
    setDefaultDate(dateIso);
    setDialogOpen(true);
  };

  const openEditTask = (task: Task) => {
    setEditingTask(task);
    setDefaultDay(null);
    setDefaultDate(null);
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

  const handleSelectDay = (dateIso: string) => {
    setAnchorDate(dateIso);
    setViewMode('day');
  };

  const isCalendarGridMode = viewMode === 'day' || viewMode === 'week' || viewMode === 'month';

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

      {/* Bandeau de rythme en temps réel (curseur d'heure + avance / retard) */}
      {tasks.length > 0 && (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs shadow-xs',
            pacing.status === 'late' && 'border-rose-200 bg-rose-50/70 text-rose-900',
            pacing.status === 'mixed' && 'border-amber-200 bg-amber-50/70 text-amber-900',
            pacing.status === 'ahead' && 'border-emerald-200 bg-emerald-50/70 text-emerald-900',
            pacing.status === 'on_track' && 'border-line bg-surface text-ink',
            pacing.status === 'upcoming' && 'border-line bg-surface text-ink-secondary'
          )}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-current/15 bg-white/80 px-2.5 py-0.5 font-mono text-[11px] font-semibold">
              <Clock className="h-3 w-3" />
              {pacing.clock.formattedTime}
            </span>

            {pacing.status === 'late' && (
              <span className="inline-flex items-center gap-1.5 font-medium">
                <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
                En retard · {pacing.lateTasks.length} tâche(s) dépassée(s) (
                {formatDuration(pacing.lateMinutes)} prévu)
              </span>
            )}

            {pacing.status === 'mixed' && (
              <span className="inline-flex items-center gap-1.5 font-medium">
                <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                {pacing.lateTasks.length} en retard ({formatDuration(pacing.lateMinutes)}) ·{' '}
                {pacing.aheadTasks.length} en avance
              </span>
            )}

            {pacing.status === 'ahead' && (
              <span className="inline-flex items-center gap-1.5 font-medium">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                En avance · +{pacing.aheadTasks.length} tâche(s)
                {pacing.aheadMinutes > 0
                  ? ` (+${formatDuration(pacing.aheadMinutes)})`
                  : ''}
              </span>
            )}

            {pacing.status === 'on_track' && (
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Dans les temps
                {pacing.currentTasks[0] && (
                  <span className="font-normal text-ink-secondary">
                    · en cours : {pacing.currentTasks[0].title}
                  </span>
                )}
              </span>
            )}

            {pacing.status === 'upcoming' && pacing.nextTask && (
              <span className="inline-flex items-center gap-1.5">
                Prochain créneau :{' '}
                <strong className="font-medium text-ink">
                  {formatFrenchShortDay(pacing.nextTask.taskDate)} {pacing.nextTask.startTime} —{' '}
                  {pacing.nextTask.title}
                </strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {pacing.lateTasks.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 border-rose-200 bg-white px-2.5 text-[11px] text-rose-800 hover:bg-rose-50"
                onClick={() => handleSelectDay(pacing.lateTasks[0].taskDate)}
              >
                Aller au retard
              </Button>
            )}
            {pacing.currentTasks.length > 0 && pacing.lateTasks.length === 0 && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 bg-white px-2.5 text-[11px]"
                onClick={() => handleSelectDay(pacing.clock.todayIso)}
              >
                Voir maintenant
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Barre de mode, filtres, configuration et création */}
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Sélecteur de vue : Jour / Semaine / Mois / Liste / Par membre */}
          <div className="inline-flex flex-wrap rounded-md border border-line bg-canvas p-0.5">
            {(
              [
                { id: 'day', label: 'Jour', icon: CalendarDays },
                { id: 'week', label: 'Semaine', icon: CalendarRange },
                { id: 'month', label: 'Mois', icon: CalendarDays },
                { id: 'list', label: 'Liste', icon: List },
                { id: 'members', label: 'Par membre', icon: Users },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setViewMode(opt.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors',
                    viewMode === opt.id
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Actions droite : Configurer calendrier + Nouvelle tâche */}
          <div className="flex items-center gap-2">
            <Popover open={configOpen} onOpenChange={setConfigOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>
                    Configurer ({project.calendarHorizon === 'month' ? '1 mois' : '1 semaine'})
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Configuration du calendrier</h3>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Partagée en temps réel avec toute l’équipe.
                  </p>
                </div>

                {/* Horizon par défaut : 1 semaine / 1 mois */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                    Affichage par défaut
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 rounded-md border border-line bg-canvas p-1">
                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={() => void handleSaveHorizon('week')}
                      className={cn(
                        'rounded py-1.5 text-xs font-medium transition-colors',
                        project.calendarHorizon === 'week'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-secondary hover:text-ink'
                      )}
                    >
                      1 semaine
                    </button>
                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={() => void handleSaveHorizon('month')}
                      className={cn(
                        'rounded py-1.5 text-xs font-medium transition-colors',
                        project.calendarHorizon === 'month'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-secondary hover:text-ink'
                      )}
                    >
                      1 mois
                    </button>
                  </div>
                </div>

                {/* Date de début du projet */}
                <div className="space-y-2 border-t border-line pt-3">
                  <label
                    htmlFor="cal-start-date"
                    className="block text-[11px] font-medium uppercase tracking-wide text-ink-muted"
                  >
                    Date de début du projet
                  </label>
                  <Input
                    id="cal-start-date"
                    type="date"
                    value={draftStartDate}
                    onChange={(e) => setDraftStartDate(e.target.value)}
                    className="h-8 text-xs"
                  />
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
                    <input
                      type="checkbox"
                      checked={shiftTaskDates}
                      onChange={(e) => setShiftTaskDates(e.target.checked)}
                      className="rounded border-line accent-stone-900"
                    />
                    Décaler les dates des tâches existantes
                  </label>
                  <Button
                    size="sm"
                    className="h-8 w-full text-xs"
                    disabled={savingConfig || !draftStartDate}
                    onClick={() => void handleSaveStartDate()}
                  >
                    {savingConfig ? 'Enregistrement…' : 'Appliquer la date de début'}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>

            <Button
              size="sm"
              className="h-8"
              onClick={() =>
                isCalendarGridMode ? openCreateOnDate(anchorDate) : openCreateTask()
              }
            >
              <Plus className="h-3.5 w-3.5" />
              Nouvelle tâche
            </Button>
          </div>
        </div>

        {/* Ligne de filtres */}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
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

          {/* Filtre par journée (pertinent en vue Liste) */}
          {viewMode === 'list' && existingDays.length > 0 && (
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

          {/* Toggle 5j / 7j en vue Semaine */}
          {viewMode === 'week' && (
            <div className="ml-auto inline-flex rounded-md border border-line bg-canvas p-0.5">
              <button
                type="button"
                onClick={() => setWorkWeekOnly(true)}
                className={cn(
                  'rounded px-2 py-1 text-[11px] font-medium transition-colors',
                  workWeekOnly ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary hover:text-ink'
                )}
              >
                Lun–Ven (5j)
              </button>
              <button
                type="button"
                onClick={() => setWorkWeekOnly(false)}
                className={cn(
                  'rounded px-2 py-1 text-[11px] font-medium transition-colors',
                  !workWeekOnly ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary hover:text-ink'
                )}
              >
                Lun–Dim (7j)
              </button>
            </div>
          )}

          {hasActiveFilters && (
            <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={resetFilters}>
              <RotateCcw className="h-3 w-3" />
              Réinitialiser
            </Button>
          )}
        </div>
      </div>

      {/* Barre de navigation temporelle pour Jour / Semaine / Mois */}
      {isCalendarGridMode && periodInfo && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-md border border-line bg-surface">
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-8 w-8 rounded-r-none"
                onClick={() => handleNavigatePeriod(-1)}
                aria-label="Période précédente"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-none border-x border-line px-2.5 text-xs"
                onClick={() => setAnchorDate(todayIsoDate())}
              >
                Aujourd’hui
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-8 w-8 rounded-l-none"
                onClick={() => handleNavigatePeriod(1)}
                aria-label="Période suivante"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs text-ink-secondary"
              onClick={() => setAnchorDate(project.calendarStartDate)}
            >
              Début projet
            </Button>

            <h2 className="text-sm font-semibold capitalize text-ink sm:text-base">
              {periodInfo.label}
            </h2>
          </div>

          <Badge variant="outline" className="text-xs font-normal text-ink-secondary">
            {periodInfo.tasksCount} tâche(s) · {periodInfo.doneCount} terminée(s) ·{' '}
            {formatDuration(periodInfo.plannedMinutes)} prévu
          </Badge>
        </div>
      )}

      {/* Contenu principal selon la vue */}
      {viewMode === 'day' && (
        <CalendarDayView
          dateIso={anchorDate}
          tasks={filteredTasks}
          members={members}
          currentUserId={currentUserId}
          nowMs={nowMs}
          onStatusChange={(t, s) => void handleStatusChange(t, s)}
          onToggleAssignee={(t, uid) => void handleToggleAssignee(t, uid)}
          onStartTimer={(t) => void handleStartTimer(t)}
          onStopTimer={(t, id) => void handleStopTimer(t, id)}
          onAddManualTime={(t, mins) => void handleAddManualTime(t, mins)}
          onCreateOnDate={openCreateOnDate}
          onEdit={openEditTask}
          onDelete={(t) => void handleDeleteTask(t)}
        />
      )}

      {viewMode === 'week' && (
        <CalendarWeekView
          anchorDate={anchorDate}
          workWeekOnly={workWeekOnly}
          tasks={filteredTasks}
          members={members}
          currentUserId={currentUserId}
          nowMs={nowMs}
          onStatusChange={(t, s) => void handleStatusChange(t, s)}
          onStartTimer={(t) => void handleStartTimer(t)}
          onStopTimer={(t, id) => void handleStopTimer(t, id)}
          onSelectDay={handleSelectDay}
          onCreateOnDate={openCreateOnDate}
          onEdit={openEditTask}
        />
      )}

      {viewMode === 'month' && (
        <CalendarMonthView
          anchorDate={anchorDate}
          tasks={filteredTasks}
          members={members}
          nowMs={nowMs}
          onStatusChange={(t, s) => void handleStatusChange(t, s)}
          onSelectDay={handleSelectDay}
          onCreateOnDate={openCreateOnDate}
          onEdit={openEditTask}
        />
      )}

      {viewMode === 'members' && (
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
      )}

      {viewMode === 'list' &&
        (tasksByDay.length === 0 ? (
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
                      {group.taskDate && (
                        <span className="font-mono text-[11px] text-ink-muted">
                          {group.taskDate}
                        </span>
                      )}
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
                        openCreateTask({
                          dayIndex: group.dayIndex,
                          dayLabel: group.dayLabel,
                          taskDate: group.taskDate,
                        })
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
        ))}

      <TaskFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        projectStartDate={project.calendarStartDate}
        members={members}
        existingDays={existingDays}
        task={editingTask}
        defaultDay={defaultDay}
        defaultDate={defaultDate}
        onSaved={() => onTasksChanged()}
      />
    </div>
  );
}
