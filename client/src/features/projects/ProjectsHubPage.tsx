import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  FolderKanban,
  Layers,
  LogOut,
  Plus,
  Upload,
  UserCog,
  UserPlus,
} from 'lucide-react';
import {
  AVATAR_COLORS,
  type ProjectDetail,
  type ProjectSummary,
  type TemplateType,
} from '@atelier/shared';
import { useAuth } from '@/contexts/AuthContext';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { MemberAvatar } from '@/components/ui/avatar';
import { cn, formatRelativeDate } from '@/lib/utils';

export function ProjectsHubPage() {
  const { user, authConfig, logout, updateProfile } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modale Nouveau Projet
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTemplate, setNewTemplate] = useState<TemplateType>('esiea_sprint');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Modale Rejoindre
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Modale Profil
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileInitials, setProfileInitials] = useState('');
  const [profileColor, setProfileColor] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const loadProjects = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<{ projects: ProjectSummary[] }>('/api/projects');
      setProjects(res.projects);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les projets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const openProfileDialog = () => {
    if (!user) return;
    setProfileName(user.displayName);
    setProfileInitials(user.initials);
    setProfileColor(user.avatarColor);
    setProfileOpen(true);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await apiRequest<{ project: ProjectDetail }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          description: newDesc.trim(),
          templateType: newTemplate,
        }),
      });
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
      navigate(`/projects/${res.project.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    setJoining(true);
    try {
      const res = await apiRequest<{ project: ProjectDetail }>('/api/projects/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: joinCode.trim() }),
      });
      setJoinOpen(false);
      setJoinCode('');
      navigate(`/projects/${res.project.id}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Code invalide.');
    } finally {
      setJoining(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setError(null);

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      const res = await apiRequest<{ project: ProjectDetail }>('/api/projects/import-json', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      navigate(`/projects/${res.project.id}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Import impossible : ${err.message}`
          : 'Le fichier JSON est invalide.'
      );
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateProfile({
        displayName: profileName.trim(),
        initials: profileInitials.trim().toUpperCase().slice(0, 2),
        avatarColor: profileColor,
      });
      setProfileOpen(false);
      void loadProjects();
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-canvas text-xs font-semibold text-ink">
              {authConfig.appName.slice(0, 1).toUpperCase()}
            </div>
            <span className="text-sm font-semibold tracking-tight text-ink">
              {authConfig.appName}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleImportJson}
            />
            <Button
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              Importer (.json)
            </Button>
            <Button variant="outline" size="sm" onClick={() => setJoinOpen(true)}>
              <UserPlus className="h-3.5 w-3.5" />
              Rejoindre
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Nouveau projet
            </Button>

            {user && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="ml-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                    aria-label="Menu du compte"
                  >
                    <MemberAvatar
                      initials={user.initials}
                      color={user.avatarColor}
                      name={user.displayName}
                      size="sm"
                    />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>
                    <div className="font-medium text-ink">{user.displayName}</div>
                    <div className="truncate text-[11px] font-normal text-ink-muted">
                      {user.email}
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={openProfileDialog}>
                    <UserCog className="h-4 w-4 text-ink-secondary" />
                    Modifier mon profil
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="sm:hidden"
                    onSelect={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-4 w-4 text-ink-secondary" />
                    Importer (.json)
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => {
                      void logout().then(() => navigate('/login'));
                    }}
                  >
                    <LogOut className="h-4 w-4 text-ink-secondary" />
                    Déconnexion
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="mb-8 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">Mes projets</h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Créez un espace structuré ou rejoignez votre équipe avec un code d’invitation.
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-44 animate-pulse rounded-lg border border-line bg-surface" />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <Card className="border-dashed bg-surface/60">
            <CardContent className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-subtle text-ink-secondary">
                <FolderKanban className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-ink">Aucun projet pour le moment</h2>
              <p className="mt-1 max-w-md text-sm text-ink-secondary">
                Lancez votre <strong>Design Sprint ESIEA</strong> avec le planning des 5 jours déjà
                prêt, ou démarrez un projet standard vierge.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Créer un projet
                </Button>
                <Button variant="outline" onClick={() => setJoinOpen(true)}>
                  <UserPlus className="h-4 w-4" />
                  Rejoindre avec un code
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => {
              const progress =
                project.counts.tasksTotal > 0
                  ? Math.round((project.counts.tasksDone / project.counts.tasksTotal) * 100)
                  : 0;

              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => navigate(`/projects/${project.id}`)}
                  className="group flex flex-col justify-between rounded-lg border border-line bg-surface p-5 text-left shadow-xs transition-colors hover:border-line-strong"
                >
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <Badge variant={project.templateType === 'esiea_sprint' ? 'info' : 'neutral'}>
                        {project.templateType === 'esiea_sprint'
                          ? 'Design Sprint ESIEA'
                          : 'Projet Standard'}
                      </Badge>
                      <span className="text-[11px] text-ink-muted">
                        {formatRelativeDate(project.createdAt)}
                      </span>
                    </div>

                    <h2 className="text-base font-semibold tracking-tight text-ink group-hover:text-stone-950">
                      {project.name}
                    </h2>
                    {project.description && (
                      <p className="mt-1 line-clamp-2 text-sm text-ink-secondary">
                        {project.description}
                      </p>
                    )}
                  </div>

                  <div className="mt-6 space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-ink-muted">
                        <span>
                          {project.counts.tasksDone} / {project.counts.tasksTotal} tâches terminées
                        </span>
                        <span className="font-medium text-ink-secondary">{progress}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                        <div
                          className="h-full rounded-full bg-stone-800 transition-all"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div className="flex -space-x-2">
                        {project.members.slice(0, 5).map((m) => (
                          <MemberAvatar
                            key={m.userId}
                            initials={m.initials}
                            color={m.avatarColor}
                            name={m.displayName}
                            size="xs"
                          />
                        ))}
                        {project.members.length > 5 && (
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-subtle text-[10px] font-medium text-ink-secondary ring-2 ring-surface">
                            +{project.members.length - 5}
                          </span>
                        )}
                      </div>

                      <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary transition-transform group-hover:translate-x-0.5 group-hover:text-ink">
                        Ouvrir
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Modale : Nouveau projet */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Créer un nouveau projet</DialogTitle>
            <DialogDescription>
              Choisissez un modèle de départ pour structurer votre espace dès la création.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateProject} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setNewTemplate('esiea_sprint')}
                className={cn(
                  'rounded-lg border p-3.5 text-left transition-colors',
                  newTemplate === 'esiea_sprint'
                    ? 'border-stone-900 bg-subtle/70'
                    : 'border-line bg-surface hover:border-line-strong'
                )}
              >
                <div className="mb-2 flex items-center justify-between">
                  <CalendarDays className="h-4 w-4 text-ink" />
                  <Badge variant="info">Recommandé</Badge>
                </div>
                <p className="text-sm font-semibold text-ink">Design Sprint ESIEA</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  Pré-remplit les 5 jours (18 créneaux), les 5 dossiers de notes, 2 dossiers
                  tableaux blancs, le bloc RSE/ODD et le Journal IA.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setNewTemplate('standard')}
                className={cn(
                  'rounded-lg border p-3.5 text-left transition-colors',
                  newTemplate === 'standard'
                    ? 'border-stone-900 bg-subtle/70'
                    : 'border-line bg-surface hover:border-line-strong'
                )}
              >
                <div className="mb-2 flex items-center">
                  <Layers className="h-4 w-4 text-ink-secondary" />
                </div>
                <p className="text-sm font-semibold text-ink">Projet Standard</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  Espace vierge et organisé (tâches, notes, tableaux blancs). Les modules RSE et
                  Journal restent activables à tout moment.
                </p>
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="projectName" className="text-xs font-medium text-ink-secondary">
                Nom du projet
              </label>
              <Input
                id="projectName"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  newTemplate === 'esiea_sprint'
                    ? 'Ex. Design Sprint ESIEA — Équipe 4'
                    : 'Ex. Projet Web S5'
                }
                required
                minLength={2}
                maxLength={120}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="projectDesc" className="text-xs font-medium text-ink-secondary">
                Description (optionnel)
              </label>
              <Textarea
                id="projectDesc"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Objectif principal, nom du porteur de projet ou contexte…"
                maxLength={1000}
              />
            </div>

            {createError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {createError}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? 'Création…' : 'Créer le projet'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modale : Rejoindre un projet */}
      <Dialog open={joinOpen} onOpenChange={setJoinOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Rejoindre un projet</DialogTitle>
            <DialogDescription>
              Saisissez le code d’invitation (ex. ESIEA-7K4M) ou collez le lien partagé.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleJoinProject} className="space-y-4">
            <Input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="ESIEA-7K4M ou https://.../join/ESIEA-7K4M"
              required
            />

            {joinError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {joinError}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setJoinOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={joining}>
                {joining ? 'Connexion…' : 'Rejoindre'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modale : Profil */}
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Mon profil</DialogTitle>
            <DialogDescription>
              Ces informations permettent à votre équipe de vous identifier rapidement.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="flex items-center gap-3">
              <MemberAvatar
                initials={profileInitials || 'U'}
                color={profileColor}
                name={profileName}
                size="lg"
              />
              <div className="grid flex-1 grid-cols-3 gap-2">
                <Input
                  className="col-span-2"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Prénom / pseudo"
                  required
                  minLength={2}
                />
                <Input
                  value={profileInitials}
                  onChange={(e) => setProfileInitials(e.target.value.toUpperCase().slice(0, 2))}
                  placeholder="AB"
                  maxLength={2}
                  required
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {AVATAR_COLORS.map((color) => (
                <button
                  key={color.id}
                  type="button"
                  title={color.label}
                  onClick={() => setProfileColor(color.hex)}
                  className={cn(
                    'h-7 w-7 rounded-full border-2 transition-transform',
                    profileColor === color.hex
                      ? 'scale-110 border-stone-900 ring-2 ring-stone-200'
                      : 'border-transparent hover:scale-105'
                  )}
                  style={{ backgroundColor: color.hex }}
                />
              ))}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setProfileOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={savingProfile}>
                {savingProfile ? 'Enregistrement…' : 'Enregistrer'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
