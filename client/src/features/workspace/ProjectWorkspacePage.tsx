import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Copy,
  Download,
  FileText,
  LayoutDashboard,
  Pause,
  PenTool,
  RefreshCw,
  ScrollText,
  Settings,
  Share2,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  PinnedLink,
  ProjectDetail,
  ProjectRealtimePayload,
  Task,
  WorkspaceTab,
} from '@atelier/shared';
import { useAuth } from '@/contexts/AuthContext';
import { usePresence } from '@/contexts/PresenceContext';
import { apiRequest } from '@/lib/api';
import { formatElapsedSeconds, getTimerElapsedSeconds } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { MemberAvatar } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { DashboardTab } from './dashboard/DashboardTab';
import { CalendarTasksTab } from './calendar/CalendarTasksTab';
import { NotesTab } from './notes/NotesTab';
import { BoardsTab } from './boards/BoardsTab';
import { JournalTab } from '../journal/JournalTab';

const TAB_LABELS: Record<WorkspaceTab, string> = {
  dashboard: "Vue d'ensemble",
  calendar: 'Calendrier & Tâches',
  notes: 'Notes',
  boards: 'Tableaux blancs',
  journal: 'Journal & IA',
};

export function ProjectWorkspacePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    socket,
    connected,
    connectionState,
    reconnectSeq,
    onlineMembers,
    joinProject,
    leaveProject,
    updateActivity,
    reconnectNow,
  } = usePresence();

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [links, setLinks] = useState<PinnedLink[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [activeNoteTitle, setActiveNoteTitle] = useState<string | undefined>(undefined);
  const [activeBoardTitle, setActiveBoardTitle] = useState<string | undefined>(undefined);
  const [pendingMemberFilter, setPendingMemberFilter] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [reconnectedNotice, setReconnectedNotice] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadProject = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${projectId}`);
      setProject(res.project);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Projet introuvable.');
    }
  }, [projectId]);

  const loadLinks = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await apiRequest<{ links: PinnedLink[] }>(`/api/projects/${projectId}/links`);
      setLinks(res.links);
    } catch {
      // Erreur gérée silencieusement lors d'un rafraîchissement temps réel
    }
  }, [projectId]);

  const loadTasks = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await apiRequest<{ tasks: Task[] }>(`/api/projects/${projectId}/tasks`);
      setTasks(res.tasks);
    } catch {
      // Erreur gérée silencieusement lors d'un rafraîchissement temps réel
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([loadProject(), loadLinks(), loadTasks()]).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [projectId, loadProject, loadLinks, loadTasks]);

  // Abonnement présence temps réel Socket.IO
  useEffect(() => {
    if (!projectId || !project) return;
    joinProject(projectId, activeTab);
    return () => {
      leaveProject();
    };
  }, [projectId, project?.id, joinProject, leaveProject]);

  // Abonnement aux événements de synchronisation temps réel du projet
  useEffect(() => {
    if (!socket || !projectId) return;

    const handleProjectUpdated = (payload: ProjectRealtimePayload) => {
      if (payload.projectId !== projectId) return;
      void loadProject();
    };

    const handleLinksUpdated = (payload: ProjectRealtimePayload) => {
      if (payload.projectId !== projectId) return;
      void loadLinks();
      void loadProject();
    };

    const handleTasksOrTimersUpdated = (payload: ProjectRealtimePayload) => {
      if (payload.projectId !== projectId) return;
      void loadTasks();
      void loadProject();
    };

    socket.on('project:updated', handleProjectUpdated);
    socket.on('links:updated', handleLinksUpdated);
    socket.on('tasks:updated', handleTasksOrTimersUpdated);
    socket.on('timers:updated', handleTasksOrTimersUpdated);
    socket.on('folders:updated', handleProjectUpdated);
    socket.on('notes:updated', handleProjectUpdated);
    socket.on('boards:updated', handleProjectUpdated);
    socket.on('decisions:updated', handleProjectUpdated);
    socket.on('aiLogs:updated', handleProjectUpdated);

    return () => {
      socket.off('project:updated', handleProjectUpdated);
      socket.off('links:updated', handleLinksUpdated);
      socket.off('tasks:updated', handleTasksOrTimersUpdated);
      socket.off('timers:updated', handleTasksOrTimersUpdated);
      socket.off('folders:updated', handleProjectUpdated);
      socket.off('notes:updated', handleProjectUpdated);
      socket.off('boards:updated', handleProjectUpdated);
      socket.off('decisions:updated', handleProjectUpdated);
      socket.off('aiLogs:updated', handleProjectUpdated);
    };
  }, [socket, projectId, loadProject, loadLinks, loadTasks]);

  // Resynchronisation complète après reconnexion Socket.IO
  useEffect(() => {
    if (reconnectSeq === 0 || !projectId) return;
    void Promise.all([loadProject(), loadLinks(), loadTasks()]);
    setReconnectedNotice(true);
    const timer = window.setTimeout(() => setReconnectedNotice(false), 2600);
    return () => window.clearTimeout(timer);
  }, [reconnectSeq, projectId, loadProject, loadLinks, loadTasks]);

  // Horloge unique : 1s si un chrono tourne, sinon 15s pour le curseur d'heure temps réel
  const hasAnyActiveTimer = useMemo(
    () => tasks.some((t) => (t.activeTimers?.length ?? 0) > 0),
    [tasks]
  );

  useEffect(() => {
    setNowMs(Date.now());
    const intervalMs = hasAnyActiveTimer ? 1000 : 15000;
    const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [hasAnyActiveTimer]);

  // Chrono actif de l'utilisateur courant
  const myActiveTimerInfo = useMemo(() => {
    if (!user?.id) return null;
    for (const task of tasks) {
      const entry = (task.activeTimers ?? []).find((t) => t.userId === user.id);
      if (entry) {
        return { task, entry };
      }
    }
    return null;
  }, [tasks, user?.id]);

  // Diffusion enrichie de l'activité temps réel (onglet + note/tableau/chrono en cours)
  useEffect(() => {
    if (!projectId || !project) return;
    if (activeTab === 'notes' && activeNoteTitle) {
      updateActivity('notes', activeNoteTitle, myActiveTimerInfo?.task.id);
    } else if (activeTab === 'boards' && activeBoardTitle) {
      updateActivity('boards', activeBoardTitle, myActiveTimerInfo?.task.id);
    } else if (myActiveTimerInfo) {
      updateActivity(
        activeTab,
        `Chrono : ${myActiveTimerInfo.task.title}`,
        myActiveTimerInfo.task.id
      );
    } else {
      updateActivity(activeTab);
    }
  }, [
    activeTab,
    activeNoteTitle,
    activeBoardTitle,
    projectId,
    project?.id,
    myActiveTimerInfo?.task.id,
    myActiveTimerInfo?.task.title,
    updateActivity,
  ]);

  // Si l'onglet Journal est désactivé pendant qu'on y est, revenir au dashboard
  useEffect(() => {
    if (project && !project.journalEnabled && activeTab === 'journal') {
      setActiveTab('dashboard');
    }
  }, [project, activeTab]);

  const handleCopy = async (value: string, key: 'code' | 'link') => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleRegenerateInvite = async () => {
    if (!project) return;
    const res = await apiRequest<{ inviteCode: string }>(
      `/api/projects/${project.id}/regenerate-invite`,
      { method: 'POST' }
    );
    setProject((prev) => (prev ? { ...prev, inviteCode: res.inviteCode } : prev));
  };

  const handleToggleSetting = async (field: 'rseEnabled' | 'journalEnabled', checked: boolean) => {
    if (!project) return;
    const res = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${project.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ [field]: checked }),
    });
    setProject(res.project);
  };

  const handleDeleteProject = async () => {
    if (!project) return;
    await apiRequest(`/api/projects/${project.id}`, { method: 'DELETE' });
    navigate('/', { replace: true });
  };

  const handleStopMyActiveTimer = async () => {
    if (!project || !myActiveTimerInfo) return;
    await apiRequest(`/api/projects/${project.id}/tasks/${myActiveTimerInfo.task.id}/timer/stop`, {
      method: 'POST',
      body: JSON.stringify({ entryId: myActiveTimerInfo.entry.id }),
    });
    void loadTasks();
    void loadProject();
  };

  const handleJumpToMemberTasks = useCallback((memberId: string) => {
    setPendingMemberFilter(memberId);
    setActiveTab('calendar');
  }, []);

  const handleConsumeMemberFilter = useCallback(() => {
    setPendingMemberFilter(null);
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-secondary">
        Chargement du projet…
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas px-4 text-center">
        <p className="text-sm text-ink-secondary">{error ?? 'Projet introuvable.'}</p>
        <Button asChild variant="outline">
          <Link to="/">Retour à mes projets</Link>
        </Button>
      </div>
    );
  }

  const inviteLink = `${window.location.origin}/join/${project.inviteCode}`;

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: "Vue d'ensemble", icon: LayoutDashboard },
    { id: 'calendar', label: 'Calendrier & Tâches', icon: CalendarDays },
    { id: 'notes', label: 'Notes', icon: FileText },
    { id: 'boards', label: 'Tableaux blancs', icon: PenTool },
    ...(project.journalEnabled
      ? [{ id: 'journal' as const, label: 'Journal & IA', icon: ScrollText }]
      : []),
  ];

  const showOfflineBanner =
    connectionState === 'reconnecting' || connectionState === 'offline';

  return (
    <div className="min-h-screen bg-canvas print:bg-white">
      {/* Barre supérieure */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface print:hidden">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button asChild variant="ghost" size="icon-sm" aria-label="Retour aux projets">
              <Link to="/">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-semibold tracking-tight text-ink sm:text-base">
                  {project.name}
                </h1>
                {project.templateType === 'esiea_sprint' && (
                  <Badge variant="info" className="hidden sm:inline-flex">
                    ESIEA Sprint
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Indicateur discret du chrono personnel actif */}
            {myActiveTimerInfo && (
              <div className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 pl-2.5 pr-1 py-0.5 text-xs text-emerald-900 md:flex">
                <button
                  type="button"
                  onClick={() => setActiveTab('calendar')}
                  className="flex items-center gap-1.5"
                  title={`Aller à : ${myActiveTimerInfo.task.title}`}
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  <span className="max-w-[140px] truncate font-medium">
                    {myActiveTimerInfo.task.title}
                  </span>
                  <span className="font-mono font-semibold">
                    {formatElapsedSeconds(
                      getTimerElapsedSeconds(myActiveTimerInfo.entry.startedAt, nowMs)
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleStopMyActiveTimer()}
                  aria-label="Arrêter mon chronomètre"
                  className="flex h-5 w-5 items-center justify-center rounded-full text-emerald-800 hover:bg-emerald-200/70"
                >
                  <Pause className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* Point d'état de connexion visible sur mobile */}
            <span
              className={cn(
                'h-2 w-2 rounded-full sm:hidden',
                connected
                  ? 'bg-emerald-500'
                  : showOfflineBanner
                    ? 'animate-pulse bg-amber-500'
                    : 'bg-stone-300'
              )}
              title={connected ? 'Synchronisation temps réel active' : 'Hors ligne — reconnexion en cours…'}
              aria-label={connected ? 'Connecté' : 'Hors ligne'}
            />

            {/* Pile d'avatars en ligne (temps réel) */}
            <div className="hidden items-center gap-2 pr-1 sm:flex">
              <div className="flex -space-x-2">
                {onlineMembers.slice(0, 6).map((member) => (
                  <MemberAvatar
                    key={member.userId}
                    initials={member.initials}
                    color={member.avatarColor}
                    name={`${member.displayName} — ${TAB_LABELS[member.activeTab]}${member.activeItemTitle ? ` (${member.activeItemTitle})` : ''}`}
                    size="sm"
                    online
                  />
                ))}
              </div>
              <span
                className="text-xs text-ink-muted"
                title={connected ? 'Synchronisation temps réel active' : 'Reconnexion en cours…'}
              >
                {connected ? `${onlineMembers.length} en ligne` : 'Hors ligne'}
              </span>
            </div>

            {/* Popover d'invitation */}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm">
                  <Share2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Inviter</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Inviter votre équipe</h2>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Partagez le lien ou le code pour rejoindre immédiatement ce projet.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                    Code d’invitation
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 rounded-md border border-line bg-canvas px-3 py-1.5 font-mono text-sm font-medium tracking-wider text-ink">
                      {project.inviteCode}
                    </div>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      onClick={() => void handleCopy(project.inviteCode, 'code')}
                      aria-label="Copier le code"
                    >
                      {copiedKey === 'code' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                    Lien direct
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 truncate rounded-md border border-line bg-canvas px-3 py-1.5 text-xs text-ink-secondary">
                      {inviteLink}
                    </div>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      onClick={() => void handleCopy(inviteLink, 'link')}
                      aria-label="Copier le lien"
                    >
                      {copiedKey === 'link' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                {project.role === 'owner' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start text-xs text-ink-secondary"
                    onClick={() => void handleRegenerateInvite()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Régénérer le code d’invitation
                  </Button>
                )}
              </PopoverContent>
            </Popover>

            {/* Menu Paramètres / Export */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Paramètres du projet">
                  <Settings className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setSettingsOpen(true)}>
                  <Settings className="h-4 w-4 text-ink-secondary" />
                  Modules & paramètres
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href={`/api/projects/${project.id}/export-json`} download>
                    <Download className="h-4 w-4 text-ink-secondary" />
                    Exporter sauvegarde (.json)
                  </a>
                </DropdownMenuItem>
                {project.role === 'owner' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-red-700 focus:bg-red-50 focus:text-red-800"
                      onSelect={() => setConfirmDeleteOpen(true)}
                    >
                      <Trash2 className="h-4 w-4" />
                      Supprimer le projet
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Navigation par onglets */}
        <div className="mx-auto max-w-7xl overflow-x-auto px-4 sm:px-6">
          <nav className="flex gap-1" aria-label="Sections du projet">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'relative inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'border-stone-900 text-ink'
                      : 'border-transparent text-ink-secondary hover:text-ink'
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Bandeau discret de résilience réseau (masqué à l'impression) */}
      {showOfflineBanner && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-amber-200 bg-amber-50 print:hidden"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-amber-900 sm:px-6">
            <span className="inline-flex items-center gap-2 font-medium">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              Hors ligne — reconnexion en cours…
            </span>
            <button
              type="button"
              onClick={reconnectNow}
              className="rounded border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-amber-900 transition-colors hover:bg-amber-100"
            >
              Réessayer
            </button>
          </div>
        </div>
      )}

      {!showOfflineBanner && reconnectedNotice && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-emerald-200 bg-emerald-50 print:hidden"
        >
          <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5 text-xs font-medium text-emerald-900 sm:px-6">
            <Wifi className="h-3.5 w-3.5 shrink-0" />
            Connexion rétablie — données synchronisées
          </div>
        </div>
      )}

      {/* Contenu principal */}
      <main
        className={cn(
          'mx-auto px-4 sm:px-6 print:max-w-none print:p-0',
          activeTab === 'notes' || activeTab === 'boards'
            ? 'max-w-[1440px] py-5'
            : 'max-w-7xl py-8'
        )}
      >
        {activeTab === 'dashboard' && (
          <DashboardTab
            project={project}
            tasks={tasks}
            links={links}
            onlineMembers={onlineMembers}
            currentUserId={user?.id}
            nowMs={nowMs}
            inviteLink={inviteLink}
            onProjectUpdated={setProject}
            onLinksChanged={setLinks}
            onOpenSettings={() => setSettingsOpen(true)}
            onJumpToCalendar={() => setActiveTab('calendar')}
            onJumpToNotes={() => setActiveTab('notes')}
            onJumpToBoards={() => setActiveTab('boards')}
            onJumpToJournal={
              project.journalEnabled ? () => setActiveTab('journal') : undefined
            }
            onJumpToMemberTasks={handleJumpToMemberTasks}
          />
        )}

        {activeTab === 'calendar' && (
          <CalendarTasksTab
            project={project}
            onlineMembers={onlineMembers}
            tasks={tasks}
            currentUserId={user?.id}
            nowMs={nowMs}
            initialMemberFilter={pendingMemberFilter}
            onConsumeInitialMemberFilter={handleConsumeMemberFilter}
            onTasksChanged={() => {
              void loadTasks();
              void loadProject();
            }}
            onProjectUpdated={setProject}
          />
        )}

        {activeTab === 'notes' && (
          <NotesTab
            projectId={project.id}
            socket={socket}
            connected={connected}
            reconnectSeq={reconnectSeq}
            onActiveNoteTitleChange={setActiveNoteTitle}
          />
        )}

        {activeTab === 'boards' && user && (
          <BoardsTab
            projectId={project.id}
            socket={socket}
            connected={connected}
            reconnectSeq={reconnectSeq}
            currentUser={user}
            onActiveBoardTitleChange={setActiveBoardTitle}
          />
        )}

        {activeTab === 'journal' && (
          <JournalTab
            project={project}
            socket={socket}
            currentUserId={user?.id}
            reconnectSeq={reconnectSeq}
            onCountsChanged={() => {
              void loadProject();
            }}
          />
        )}
      </main>

      {/* Modale Paramètres */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Modules du projet</DialogTitle>
            <DialogDescription>
              Activez ou masquez les sections avancées selon le type de projet.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-md border border-line bg-canvas p-3.5">
              <div>
                <p className="text-sm font-medium text-ink">Cadrage & Impact RSE / ODD</p>
                <p className="text-xs text-ink-secondary">
                  Problématique, 17 ODD, contraintes RGPD/sobriété et KPI.
                </p>
              </div>
              <Switch
                checked={project.rseEnabled}
                onCheckedChange={(checked) => void handleToggleSetting('rseEnabled', checked)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-md border border-line bg-canvas p-3.5">
              <div>
                <p className="text-sm font-medium text-ink">Journal & Transparence IA</p>
                <p className="text-xs text-ink-secondary">
                  Active l’onglet de décisions et de traçabilité des prompts externes.
                </p>
              </div>
              <Switch
                checked={project.journalEnabled}
                onCheckedChange={(checked) => void handleToggleSetting('journalEnabled', checked)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsOpen(false)}>
              Fermer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modale Suppression */}
      <Dialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer « {project.name} » ?</DialogTitle>
            <DialogDescription>
              Toutes les tâches, notes, tableaux blancs et journaux associés seront supprimés
              définitivement. Exportez une sauvegarde JSON avant si besoin.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDeleteOpen(false)}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={() => void handleDeleteProject()}>
              Supprimer définitivement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
