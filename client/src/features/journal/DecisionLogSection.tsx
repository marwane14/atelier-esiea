import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Calendar, Milestone, Pencil, Plus, Trash2 } from 'lucide-react';
import type { DecisionLog, ProjectMember } from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { MemberAvatar } from '@/components/ui/avatar';
import {
  SPRINT_STEP_SUGGESTIONS,
  formatJournalDate,
  resolveMemberDisplay,
  toDateInputValue,
  todayDateInputValue,
} from './journalConstants';

interface DecisionLogSectionProps {
  projectId: string;
  decisions: DecisionLog[];
  members: ProjectMember[];
  currentUserId?: string;
  onChanged: () => void;
}

export function DecisionLogSection({
  projectId,
  decisions,
  members,
  currentUserId,
  onChanged,
}: DecisionLogSectionProps) {
  const [stepFilter, setStepFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Modale ajout / édition
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DecisionLog | null>(null);
  const [title, setTitle] = useState('');
  const [stepLabel, setStepLabel] = useState('');
  const [dateValue, setDateValue] = useState(todayDateInputValue());
  const [authorId, setAuthorId] = useState<string>(currentUserId ?? '');
  const [context, setContext] = useState('');
  const [decision, setDecision] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modale confirmation suppression
  const [deleteTarget, setDeleteTarget] = useState<DecisionLog | null>(null);
  const [deleting, setDeleting] = useState(false);

  const availableSteps = useMemo(() => {
    const set = new Set<string>();
    for (const d of decisions) {
      if (d.stepLabel.trim()) set.add(d.stepLabel.trim());
    }
    return Array.from(set);
  }, [decisions]);

  const filteredDecisions = useMemo(() => {
    const list =
      stepFilter === 'all'
        ? [...decisions]
        : decisions.filter((d) => d.stepLabel.trim() === stepFilter);

    list.sort((a, b) => {
      const cmp = a.decidedAt.localeCompare(b.decidedAt);
      return sortOrder === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [decisions, stepFilter, sortOrder]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setStepLabel(SPRINT_STEP_SUGGESTIONS[0]);
    setDateValue(todayDateInputValue());
    setAuthorId(currentUserId ?? members[0]?.userId ?? '');
    setContext('');
    setDecision('');
    setFormError(null);
    setDialogOpen(true);
  };

  const openEdit = (item: DecisionLog) => {
    setEditing(item);
    setTitle(item.title);
    setStepLabel(item.stepLabel);
    setDateValue(toDateInputValue(item.decidedAt));
    setAuthorId(item.authorId ?? '');
    setContext(item.context);
    setDecision(item.decision);
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !decision.trim()) {
      setFormError('Le titre et la décision prise sont obligatoires.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        title: title.trim(),
        stepLabel: stepLabel.trim(),
        decidedAt: dateValue ? `${dateValue}T12:00:00.000Z` : new Date().toISOString(),
        authorId: authorId || null,
        context: context.trim(),
        decision: decision.trim(),
      };

      if (editing) {
        await apiRequest(`/api/projects/${projectId}/decisions/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest(`/api/projects/${projectId}/decisions`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setDialogOpen(false);
      onChanged();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Impossible d'enregistrer la décision."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/projects/${projectId}/decisions/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      onChanged();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle>Journal chronologique des décisions clés</CardTitle>
              <Badge variant="neutral">{decisions.length}</Badge>
            </div>
            <CardDescription>
              Tracez chaque arbitrage important (problématique, cible, pivot technique ou choix
              d’expérience) pour expliquer votre cheminement au jury.
            </CardDescription>
          </div>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Ajouter une décision
          </Button>
        </div>

        {decisions.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
            <div className="flex flex-wrap items-center gap-2">
              {availableSteps.length > 1 && (
                <select
                  value={stepFilter}
                  onChange={(e) => setStepFilter(e.target.value)}
                  aria-label="Filtrer les décisions par étape"
                  className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-ink focus:border-line-strong focus:outline-none"
                >
                  <option value="all">Toutes les étapes</option>
                  {availableSteps.map((step) => (
                    <option key={step} value={step}>
                      {step}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-ink-secondary" />
              {sortOrder === 'asc' ? 'Chronologique' : 'Plus récentes'}
            </Button>
          </div>
        )}
      </CardHeader>

      <CardContent>
        {decisions.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-line bg-canvas px-4 py-10 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-ink-muted">
              <Milestone className="h-4 w-4" />
            </div>
            <p className="text-sm font-medium text-ink">Aucune décision enregistrée</p>
            <p className="mt-1 max-w-md text-xs text-ink-secondary">
              Ajoutez votre premier arbitrage d’équipe dès le cadrage du projet pour construire un
              fil conducteur clair jusqu’à la soutenance.
            </p>
            <Button size="sm" variant="outline" className="mt-4" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              Ajouter la première décision
            </Button>
          </div>
        ) : filteredDecisions.length === 0 ? (
          <div className="rounded-md border border-dashed border-line bg-canvas px-4 py-8 text-center text-sm text-ink-secondary">
            Aucune décision pour cette étape.{' '}
            <button
              type="button"
              onClick={() => setStepFilter('all')}
              className="font-medium text-ink underline underline-offset-2"
            >
              Tout afficher
            </button>
          </div>
        ) : (
          <ol className="relative space-y-4 sm:border-l-2 sm:border-line sm:pl-6 sm:ml-2">
            {filteredDecisions.map((item) => {
              const author = resolveMemberDisplay(item.authorId, item.authorName, members);
              return (
                <li
                  key={item.id}
                  className="relative rounded-lg border border-line bg-surface p-4 shadow-xs transition-colors hover:border-line-strong"
                >
                  <span
                    aria-hidden="true"
                    className="hidden h-2.5 w-2.5 rounded-full border-2 border-surface bg-stone-800 sm:block sm:absolute sm:-left-[31px] sm:top-5"
                  />

                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        <span className="inline-flex items-center gap-1 font-medium text-ink-secondary">
                          <Calendar className="h-3 w-3" />
                          {formatJournalDate(item.decidedAt)}
                        </span>
                        {item.stepLabel.trim() && (
                          <Badge variant="outline">{item.stepLabel.trim()}</Badge>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold tracking-tight text-ink sm:text-base">
                        {item.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => openEdit(item)}
                        aria-label={`Modifier « ${item.title} »`}
                        title="Modifier"
                      >
                        <Pencil className="h-3.5 w-3.5 text-ink-secondary" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`Supprimer « ${item.title} »`}
                        title="Supprimer"
                        className="hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-ink-muted hover:text-red-700" />
                      </Button>
                    </div>
                  </div>

                  {item.context.trim() && (
                    <div className="mt-3 text-xs leading-relaxed text-ink-secondary sm:text-sm">
                      <span className="font-medium text-ink">Contexte : </span>
                      <span className="whitespace-pre-wrap">{item.context}</span>
                    </div>
                  )}

                  <div className="mt-3 rounded-md border border-line bg-canvas px-3 py-2.5 text-xs leading-relaxed text-ink sm:text-sm">
                    <span className="font-semibold">Décision prise : </span>
                    <span className="whitespace-pre-wrap">{item.decision}</span>
                  </div>

                  <div className="mt-3 flex items-center gap-2 text-xs text-ink-muted">
                    <MemberAvatar
                      initials={author.initials}
                      color={author.avatarColor}
                      name={author.displayName}
                      size="xs"
                    />
                    <span>Enregistrée par {author.displayName}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>

      {/* Modale Ajout / Édition */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? 'Modifier la décision' : 'Ajouter une décision clé'}
            </DialogTitle>
            <DialogDescription>
              Documentez le contexte et l’arbitrage final retenu par l’équipe.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="decision-title" className="text-xs font-medium text-ink-secondary">
                Titre de la décision <span className="text-red-600">*</span>
              </label>
              <Input
                id="decision-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex. Recentrer le MVP sur le parcours d’alerte terrain"
                required
                maxLength={200}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="decision-date" className="text-xs font-medium text-ink-secondary">
                  Date
                </label>
                <Input
                  id="decision-date"
                  type="date"
                  value={dateValue}
                  onChange={(e) => setDateValue(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="decision-step" className="text-xs font-medium text-ink-secondary">
                  Étape du sprint
                </label>
                <Input
                  id="decision-step"
                  list="decision-step-suggestions"
                  value={stepLabel}
                  onChange={(e) => setStepLabel(e.target.value)}
                  placeholder="Ex. Mardi – Diverger"
                  maxLength={120}
                />
                <datalist id="decision-step-suggestions">
                  {SPRINT_STEP_SUGGESTIONS.map((step) => (
                    <option key={step} value={step} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="decision-author" className="text-xs font-medium text-ink-secondary">
                Auteur
              </label>
              <select
                id="decision-author"
                value={authorId}
                onChange={(e) => setAuthorId(e.target.value)}
                className={cn(
                  'flex h-9 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink focus:border-line-strong focus:outline-none focus:ring-2 focus:ring-stone-300/60'
                )}
              >
                <option value="">Équipe (non attribué)</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="decision-context" className="text-xs font-medium text-ink-secondary">
                Contexte & alternatives envisagées
              </label>
              <Textarea
                id="decision-context"
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder="Quelles observations terrain, contraintes RSE ou limites techniques ont motivé cet arbitrage ?"
                className="min-h-[84px]"
                maxLength={4000}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="decision-text" className="text-xs font-medium text-ink-secondary">
                Décision prise <span className="text-red-600">*</span>
              </label>
              <Textarea
                id="decision-text"
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
                placeholder="Décrivez précisément le choix validé et ses conséquences pour la suite."
                className="min-h-[96px]"
                required
                maxLength={4000}
              />
            </div>

            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {formError}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? 'Enregistrement…'
                  : editing
                    ? 'Enregistrer les modifications'
                    : 'Ajouter la décision'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmation suppression */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer cette décision ?</DialogTitle>
            <DialogDescription>
              « {deleteTarget?.title} » sera retirée du journal pour toute l’équipe.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Annuler
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={() => void handleConfirmDelete()}>
              {deleting ? 'Suppression…' : 'Supprimer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
