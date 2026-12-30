import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Copy,
  Download,
  FileText,
  LayoutDashboard,
  PenTool,
  RefreshCw,
  ScrollText,
  Settings,
  Share2,
  Trash2,
} from 'lucide-react';
import type { ProjectDetail, WorkspaceTab } from '@atelier/shared';
import { useAuth } from '@/contexts/AuthContext';
import { usePresence } from '@/contexts/PresenceContext';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
  const { connected, onlineMembers, joinProject, leaveProject, updateActivity } = usePresence();

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const loadProject = useCallback(async () => {
    if (!projectId) return;
    setError(null);
    try {
      const res = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${projectId}`);
      setProject(res.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Projet introuvable.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  // Abonnement présence temps réel Socket.IO
  useEffect(() => {
    if (!projectId || !project) return;
    joinProject(projectId, activeTab);
    return () => {
      leaveProject();
    };
  }, [projectId, project?.id, joinProject, leaveProject]);

  // Diffusion du changement d'onglet actif
  useEffect(() => {
    if (!projectId || !project) return;
    updateActivity(activeTab);
  }, [activeTab, projectId, project?.id, updateActivity]);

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
  const onlineById = new Map(onlineMembers.map((m) => [m.userId, m]));
  const progress =
    project.counts.tasksTotal > 0
      ? Math.round((project.counts.tasksDone / project.counts.tasksTotal) * 100)
      : 0;

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: "Vue d'ensemble", icon: LayoutDashboard },
    { id: 'calendar', label: 'Calendrier & Tâches', icon: CalendarDays },
    { id: 'notes', label: 'Notes', icon: FileText },
    { id: 'boards', label: 'Tableaux blancs', icon: PenTool },
    ...(project.journalEnabled
      ? [{ id: 'journal' as const, label: 'Journal & IA', icon: ScrollText }]
      : []),
  ];

  return (
    <div className="min-h-screen bg-canvas">
      {/* Barre supérieure */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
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
            {/* Pile d'avatars en ligne (temps réel) */}
            <div className="hidden items-center gap-2 pr-1 sm:flex">
              <div className="flex -space-x-2">
                {onlineMembers.slice(0, 6).map((member) => (
                  <MemberAvatar
                    key={member.userId}
                    initials={member.initials}
                    color={member.avatarColor}
                    name={`${member.displayName} — ${TAB_LABELS[member.activeTab]}`}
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

      {/* Contenu principal */}
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Résumé & progression */}
              <Card className="lg:col-span-2">
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>Vue d’ensemble du projet</CardTitle>
                      <CardDescription>
                        {project.description ||
                          'Socle Étape 1 opérationnel : authentification, templates, présence temps réel et sauvegarde JSON.'}
                      </CardDescription>
                    </div>
                    <Badge variant="success">Socle prêt</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-secondary">Progression globale</span>
                      <span className="font-semibold text-ink">
                        {project.counts.tasksDone} / {project.counts.tasksTotal} tâches ({progress}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
                      <div
                        className="h-full rounded-full bg-stone-800 transition-all"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-md border border-line bg-canvas p-3">
                      <p className="text-xs text-ink-muted">Créneaux</p>
                      <p className="mt-1 text-xl font-semibold text-ink">
                        {project.counts.tasksTotal}
                      </p>
                    </div>
                    <div className="rounded-md border border-line bg-canvas p-3">
                      <p className="text-xs text-ink-muted">Dossiers notes</p>
                      <p className="mt-1 text-xl font-semibold text-ink">
                        {project.counts.noteFolders}
                      </p>
                    </div>
                    <div className="rounded-md border border-line bg-canvas p-3">
                      <p className="text-xs text-ink-muted">Notes</p>
                      <p className="mt-1 text-xl font-semibold text-ink">{project.counts.notes}</p>
                    </div>
                    <div className="rounded-md border border-line bg-canvas p-3">
                      <p className="text-xs text-ink-muted">Tableaux blancs</p>
                      <p className="mt-1 text-xl font-semibold text-ink">{project.counts.boards}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline" size="sm">
                      <a href={`/api/projects/${project.id}/export-json`} download>
                        <Download className="h-3.5 w-3.5" />
                        Sauvegarder le projet (.json)
                      </a>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}>
                      <Settings className="h-3.5 w-3.5" />
                      Configurer les modules
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* Équipe & présence */}
              <Card>
                <CardHeader>
                  <CardTitle>Équipe ({project.members.length})</CardTitle>
                  <CardDescription>Présence en temps réel sur ce projet.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {project.members.map((member) => {
                    const live = onlineById.get(member.userId);
                    const isSelf = user?.id === member.userId;
                    return (
                      <div key={member.userId} className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <MemberAvatar
                            initials={member.initials}
                            color={member.avatarColor}
                            name={member.displayName}
                            size="sm"
                            online={Boolean(live)}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">
                              {member.displayName}
                              {isSelf && (
                                <span className="ml-1 text-xs font-normal text-ink-muted">
                                  (vous)
                                </span>
                              )}
                            </p>
                            <p className="truncate text-xs text-ink-muted">
                              {live
                                ? `En ligne · ${TAB_LABELS[live.activeTab]}`
                                : member.role === 'owner'
                                  ? 'Créateur · hors ligne'
                                  : 'Hors ligne'}
                            </p>
                          </div>
                        </div>
                        {member.role === 'owner' && <Badge variant="outline">Owner</Badge>}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {activeTab === 'calendar' && (
          <StagePlaceholderCard
            icon={CalendarDays}
            title="Calendrier, Tâches & Suivi du temps"
            stage="Étape 2"
            description={
              project.counts.tasksTotal > 0
                ? `${project.counts.tasksTotal} créneaux horaires ont déjà été pré-remplis dans la base SQLite pour ce projet. L'interface interactive (statuts, filtres par membre et chronomètre temps réel) sera livrée à l'Étape 2.`
                : "Aucune tâche pour l'instant. L'interface de planning, statuts, filtres et chronomètre sera livrée à l'Étape 2."
            }
          />
        )}

        {activeTab === 'notes' && (
          <StagePlaceholderCard
            icon={FileText}
            title="Notes hiérarchisées (Dossiers & Fichiers)"
            stage="Étape 3"
            description={`${project.counts.noteFolders} dossier(s) et ${project.counts.notes} note(s) sont déjà stockés en base. L'arborescence complète et l'éditeur Markdown collaboratif temps réel (Yjs) seront livrés à l'Étape 3.`}
          />
        )}

        {activeTab === 'boards' && (
          <StagePlaceholderCard
            icon={PenTool}
            title="Tableaux blancs & Pense-bêtes"
            stage="Étape 3"
            description={`${project.counts.boardFolders} dossier(s) et ${project.counts.boards} tableau(x) blanc(s) sont déjà initialisés. Excalidraw collaboratif temps réel avec le bouton « + Post-it » aux couleurs des membres sera livré à l'Étape 3.`}
          />
        )}

        {activeTab === 'journal' && (
          <StagePlaceholderCard
            icon={ScrollText}
            title="Journal de Sprint & Transparence IA"
            stage="Étape 4"
            description="Le journal des décisions, le tableau de transparence IA à 5 colonnes et les exports Markdown / PDF propres seront livrés à l'Étape 4."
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

function StagePlaceholderCard({
  icon: Icon,
  title,
  stage,
  description,
}: {
  icon: typeof LayoutDashboard;
  title: string;
  stage: string;
  description: string;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3 py-10">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-line bg-subtle text-ink-secondary">
            <Icon className="h-4 w-4" />
          </div>
          <Badge variant="neutral">{stage}</Badge>
        </div>
        <h2 className="text-lg font-semibold tracking-tight text-ink">{title}</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">{description}</p>
      </CardContent>
    </Card>
  );
}
