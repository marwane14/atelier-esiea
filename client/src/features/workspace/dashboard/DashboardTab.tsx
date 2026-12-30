import React, { useState } from 'react';
import { Check, Copy, Download, Pencil, Settings } from 'lucide-react';
import type {
  PinnedLink,
  PresenceMember,
  ProjectDetail,
  RseData,
  Task,
} from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { formatDuration, getTaskLiveLoggedMinutes } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { LiveTeamCard } from './LiveTeamCard';
import { PinnedLinksCard } from './PinnedLinksCard';
import { RseSection } from './RseSection';

interface DashboardTabProps {
  project: ProjectDetail;
  tasks: Task[];
  links: PinnedLink[];
  onlineMembers: PresenceMember[];
  currentUserId?: string;
  nowMs: number;
  inviteLink: string;
  onProjectUpdated: (project: ProjectDetail) => void;
  onLinksChanged: (links: PinnedLink[]) => void;
  onOpenSettings: () => void;
  onJumpToCalendar: () => void;
  onJumpToNotes: () => void;
  onJumpToBoards: () => void;
  onJumpToJournal?: () => void;
  onJumpToMemberTasks: (memberId: string) => void;
}

export function DashboardTab({
  project,
  tasks,
  links,
  onlineMembers,
  currentUserId,
  nowMs,
  inviteLink,
  onProjectUpdated,
  onLinksChanged,
  onOpenSettings,
  onJumpToCalendar,
  onJumpToNotes,
  onJumpToBoards,
  onJumpToJournal,
  onJumpToMemberTasks,
}: DashboardTabProps) {
  const [editingHeader, setEditingHeader] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);
  const [descDraft, setDescDraft] = useState(project.description);
  const [savingHeader, setSavingHeader] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((t) => t.status === 'done').length;
  const inProgressTasks = tasks.filter((t) => t.status === 'in_progress').length;
  const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const plannedMinutesTotal = tasks.reduce((acc, t) => acc + t.plannedMinutes, 0);
  const liveLoggedMinutesTotal = tasks.reduce(
    (acc, t) => acc + getTaskLiveLoggedMinutes(t, nowMs),
    0
  );
  const activeTimersCount = tasks.reduce(
    (acc, t) => acc + (t.activeTimers?.length ?? 0),
    0
  );
  const timePct =
    plannedMinutesTotal > 0
      ? Math.min(100, Math.round((liveLoggedMinutesTotal / plannedMinutesTotal) * 100))
      : 0;

  const startEditingHeader = () => {
    setNameDraft(project.name);
    setDescDraft(project.description);
    setEditingHeader(true);
  };

  const handleSaveHeader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) return;
    setSavingHeader(true);
    try {
      const res = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: nameDraft.trim(),
          description: descDraft.trim(),
        }),
      });
      onProjectUpdated(res.project);
      setEditingHeader(false);
    } finally {
      setSavingHeader(false);
    }
  };

  const handleCopyInvite = async () => {
    await navigator.clipboard.writeText(inviteLink);
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 1800);
  };

  const handleRseUpdated = (rseData: RseData) => {
    onProjectUpdated({ ...project, rseData });
  };

  return (
    <div className="space-y-6">
      {/* Ligne supérieure : Résumé + Équipe en direct */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-4">
            {editingHeader ? (
              <form onSubmit={handleSaveHeader} className="space-y-3">
                <Input
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Nom du projet"
                  required
                  className="text-base font-semibold"
                />
                <Textarea
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  placeholder="Description ou objectif court du projet…"
                  className="min-h-[72px]"
                />
                <div className="flex items-center gap-2">
                  <Button type="submit" size="sm" disabled={savingHeader}>
                    {savingHeader ? 'Enregistrement…' : 'Enregistrer'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingHeader(false)}
                  >
                    Annuler
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-lg">{project.name}</CardTitle>
                    {inProgressTasks > 0 && (
                      <Badge variant="warning">{inProgressTasks} en cours</Badge>
                    )}
                    {activeTimersCount > 0 && (
                      <Badge variant="success">
                        {activeTimersCount} chrono{activeTimersCount > 1 ? 's' : ''} actif
                        {activeTimersCount > 1 ? 's' : ''}
                      </Badge>
                    )}
                  </div>
                  <CardDescription className="leading-relaxed">
                    {project.description ||
                      'Aucune description pour l’instant. Cliquez sur Modifier pour préciser le contexte du projet.'}
                  </CardDescription>
                </div>
                <Button variant="ghost" size="sm" onClick={startEditingHeader}>
                  <Pencil className="h-3.5 w-3.5" />
                  Modifier
                </Button>
              </div>
            )}
          </CardHeader>

          <CardContent className="space-y-6">
            {/* Barres de progression : tâches & temps */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-md border border-line bg-canvas p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-ink-secondary">Tâches terminées</span>
                  <span className="font-semibold text-ink">
                    {doneTasks} / {totalTasks} ({progressPct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200/80">
                  <div
                    className="h-full rounded-full bg-stone-800 transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-md border border-line bg-canvas p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-ink-secondary">Temps réel vs prévu</span>
                  <span className="font-semibold text-ink">
                    {formatDuration(liveLoggedMinutesTotal)} / {formatDuration(plannedMinutesTotal)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200/80">
                  <div
                    className={
                      liveLoggedMinutesTotal > plannedMinutesTotal && plannedMinutesTotal > 0
                        ? 'h-full rounded-full bg-amber-600 transition-all'
                        : 'h-full rounded-full bg-emerald-600 transition-all'
                    }
                    style={{ width: `${timePct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Indicateurs synthétiques */}
            <div
              className={
                project.journalEnabled && onJumpToJournal
                  ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5'
                  : 'grid grid-cols-2 gap-3 sm:grid-cols-4'
              }
            >
              <button
                type="button"
                onClick={onJumpToCalendar}
                className="rounded-md border border-line bg-canvas p-3 text-left transition-colors hover:border-line-strong"
              >
                <p className="text-xs text-ink-muted">Créneaux / tâches</p>
                <p className="mt-1 text-xl font-semibold text-ink">{totalTasks}</p>
              </button>
              <div className="rounded-md border border-line bg-canvas p-3">
                <p className="text-xs text-ink-muted">Liens épinglés</p>
                <p className="mt-1 text-xl font-semibold text-ink">{links.length}</p>
              </div>
              <button
                type="button"
                onClick={onJumpToNotes}
                className="rounded-md border border-line bg-canvas p-3 text-left transition-colors hover:border-line-strong"
              >
                <p className="text-xs text-ink-muted">Notes</p>
                <p className="mt-1 text-xl font-semibold text-ink">{project.counts.notes}</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {project.counts.noteFolders} dossier{project.counts.noteFolders > 1 ? 's' : ''}
                </p>
              </button>
              <button
                type="button"
                onClick={onJumpToBoards}
                className="rounded-md border border-line bg-canvas p-3 text-left transition-colors hover:border-line-strong"
              >
                <p className="text-xs text-ink-muted">Tableaux blancs</p>
                <p className="mt-1 text-xl font-semibold text-ink">{project.counts.boards}</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {project.counts.boardFolders} dossier{project.counts.boardFolders > 1 ? 's' : ''}
                </p>
              </button>
              {project.journalEnabled && onJumpToJournal && (
                <button
                  type="button"
                  onClick={onJumpToJournal}
                  className="col-span-2 rounded-md border border-line bg-canvas p-3 text-left transition-colors hover:border-line-strong sm:col-span-1"
                >
                  <p className="text-xs text-ink-muted">Journal & IA</p>
                  <p className="mt-1 text-xl font-semibold text-ink">
                    {project.counts.decisions}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    décision{project.counts.decisions > 1 ? 's' : ''} · {project.counts.aiLogs} IA
                  </p>
                </button>
              )}
            </div>

            {/* Actions rapides */}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void handleCopyInvite()}>
                {copiedInvite ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    Lien d’invitation copié
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copier le lien d’invitation
                  </>
                )}
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href={`/api/projects/${project.id}/export-json`} download>
                  <Download className="h-3.5 w-3.5" />
                  Sauvegarder (.json)
                </a>
              </Button>
              <Button variant="ghost" size="sm" onClick={onOpenSettings}>
                <Settings className="h-3.5 w-3.5" />
                Modules
              </Button>
            </div>
          </CardContent>
        </Card>

        <LiveTeamCard
          members={project.members}
          onlineMembers={onlineMembers}
          tasks={tasks}
          currentUserId={currentUserId}
          nowMs={nowMs}
          onJumpToMemberTasks={onJumpToMemberTasks}
        />
      </div>

      {/* Liens externes épinglés */}
      <PinnedLinksCard projectId={project.id} links={links} onLinksChanged={onLinksChanged} />

      {/* Cadrage & Impact RSE (affiché lorsque le module est actif) */}
      {project.rseEnabled && (
        <RseSection
          projectId={project.id}
          rseData={project.rseData}
          onRseUpdated={handleRseUpdated}
        />
      )}
    </div>
  );
}
