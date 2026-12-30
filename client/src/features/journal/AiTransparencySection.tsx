import React, { useMemo, useState } from 'react';
import { Check, Copy, FilterX, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { AiOutcome, AiTransparencyLog, ProjectMember } from '@atelier/shared';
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
  AI_OUTCOME_META,
  SPRINT_STEP_SUGGESTIONS,
  formatJournalDate,
  resolveMemberDisplay,
  toDateInputValue,
  todayDateInputValue,
} from './journalConstants';

const COLLAPSE_THRESHOLD = 350;

interface AiTransparencySectionProps {
  projectId: string;
  aiLogs: AiTransparencyLog[];
  members: ProjectMember[];
  currentUserId?: string;
  onChanged: () => void;
}

export function AiTransparencySection({
  projectId,
  aiLogs,
  members,
  currentUserId,
  onChanged,
}: AiTransparencySectionProps) {
  const [stepFilter, setStepFilter] = useState<string>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | AiOutcome>('all');
  const [expandedCells, setExpandedCells] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modale ajout / édition
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AiTransparencyLog | null>(null);
  const [entryDate, setEntryDate] = useState(todayDateInputValue());
  const [stepLabel, setStepLabel] = useState('');
  const [memberId, setMemberId] = useState<string>(currentUserId ?? '');
  const [promptText, setPromptText] = useState('');
  const [aiFeedback, setAiFeedback] = useState('');
  const [teamOutcome, setTeamOutcome] = useState<AiOutcome>('modified');
  const [teamDecisionNote, setTeamDecisionNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modale suppression
  const [deleteTarget, setDeleteTarget] = useState<AiTransparencyLog | null>(null);
  const [deleting, setDeleting] = useState(false);

  const counts = useMemo(() => {
    let kept = 0;
    let modified = 0;
    let rejected = 0;
    for (const log of aiLogs) {
      if (log.teamOutcome === 'kept') kept += 1;
      else if (log.teamOutcome === 'modified') modified += 1;
      else rejected += 1;
    }
    return { kept, modified, rejected };
  }, [aiLogs]);

  const availableSteps = useMemo(() => {
    const set = new Set<string>();
    for (const log of aiLogs) {
      if (log.stepLabel.trim()) set.add(log.stepLabel.trim());
    }
    return Array.from(set);
  }, [aiLogs]);

  const filteredLogs = useMemo(() => {
    return aiLogs.filter((log) => {
      if (stepFilter !== 'all' && log.stepLabel.trim() !== stepFilter) return false;
      if (memberFilter === 'unassigned' && log.memberId !== null) return false;
      if (memberFilter !== 'all' && memberFilter !== 'unassigned' && log.memberId !== memberFilter) {
        return false;
      }
      if (outcomeFilter !== 'all' && log.teamOutcome !== outcomeFilter) return false;
      return true;
    });
  }, [aiLogs, stepFilter, memberFilter, outcomeFilter]);

  const hasActiveFilters =
    stepFilter !== 'all' || memberFilter !== 'all' || outcomeFilter !== 'all';

  const resetFilters = () => {
    setStepFilter('all');
    setMemberFilter('all');
    setOutcomeFilter('all');
  };

  const toggleExpanded = (key: string) => {
    setExpandedCells((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleCopyPrompt = async (logId: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(logId);
    window.setTimeout(() => setCopiedId((prev) => (prev === logId ? null : prev)), 1800);
  };

  const openCreate = () => {
    setEditing(null);
    setEntryDate(todayDateInputValue());
    setStepLabel(SPRINT_STEP_SUGGESTIONS[0]);
    setMemberId(currentUserId ?? members[0]?.userId ?? '');
    setPromptText('');
    setAiFeedback('');
    setTeamOutcome('modified');
    setTeamDecisionNote('');
    setFormError(null);
    setDialogOpen(true);
  };

  const openEdit = (item: AiTransparencyLog) => {
    setEditing(item);
    setEntryDate(toDateInputValue(item.entryDate));
    setStepLabel(item.stepLabel);
    setMemberId(item.memberId ?? '');
    setPromptText(item.promptText);
    setAiFeedback(item.aiFeedback);
    setTeamOutcome(item.teamOutcome);
    setTeamDecisionNote(item.teamDecisionNote);
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptText.trim()) {
      setFormError('Le prompt exact utilisé est obligatoire.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        entryDate: entryDate || todayDateInputValue(),
        stepLabel: stepLabel.trim(),
        memberId: memberId || null,
        promptText: promptText.trim(),
        aiFeedback: aiFeedback.trim(),
        teamOutcome,
        teamDecisionNote: teamDecisionNote.trim(),
      };

      if (editing) {
        await apiRequest(`/api/projects/${projectId}/ai-logs/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest(`/api/projects/${projectId}/ai-logs`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setDialogOpen(false);
      onChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Impossible d'enregistrer l'entrée.");
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/projects/${projectId}/ai-logs/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      onChanged();
    } finally {
      setDeleting(false);
    }
  };

  const renderExpandableText = (
    text: string,
    cellKey: string,
    className: string,
    emptyFallback?: string
  ) => {
    if (!text.trim()) {
      return <span className="text-xs italic text-ink-muted">{emptyFallback ?? '—'}</span>;
    }
    const isLong = text.length > COLLAPSE_THRESHOLD;
    const isExpanded = expandedCells.has(cellKey);
    const displayed = isLong && !isExpanded ? `${text.slice(0, COLLAPSE_THRESHOLD)}…` : text;

    return (
      <div className="space-y-1.5">
        <p className={cn('whitespace-pre-wrap break-words leading-relaxed', className)}>
          {displayed}
        </p>
        {isLong && (
          <button
            type="button"
            onClick={() => toggleExpanded(cellKey)}
            className="text-[11px] font-medium text-ink-secondary underline underline-offset-2 hover:text-ink"
          >
            {isExpanded ? 'Réduire' : 'Voir tout'}
          </button>
        )}
      </div>
    );
  };

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Tableau de Transparence IA</CardTitle>
              <Badge variant="neutral">{aiLogs.length}</Badge>
            </div>
            <CardDescription className="flex flex-wrap items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span>
                Aucune IA n’est intégrée dans Atelier. Tracez ici manuellement les usages externes
                pour la soutenance et le jury.
              </span>
            </CardDescription>
          </div>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Tracer un usage IA
          </Button>
        </div>

        {/* Synthèse des verdicts & filtres */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Gardé : {counts.kept}</Badge>
            <Badge variant="warning">Modifié : {counts.modified}</Badge>
            <Badge variant="danger">Rejeté : {counts.rejected}</Badge>
          </div>

          {aiLogs.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={stepFilter}
                onChange={(e) => setStepFilter(e.target.value)}
                aria-label="Filtrer par étape"
                className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-ink focus:border-line-strong focus:outline-none"
              >
                <option value="all">Toutes les étapes</option>
                {availableSteps.map((step) => (
                  <option key={step} value={step}>
                    {step}
                  </option>
                ))}
              </select>

              <select
                value={memberFilter}
                onChange={(e) => setMemberFilter(e.target.value)}
                aria-label="Filtrer par membre"
                className="h-8 rounded-md border border-line bg-surface px-2.5 text-xs text-ink focus:border-line-strong focus:outline-none"
              >
                <option value="all">Tous les membres</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
                {aiLogs.some((l) => l.memberId === null) && (
                  <option value="unassigned">Non attribué</option>
                )}
              </select>

              <div
                className="flex items-center rounded-md border border-line bg-subtle p-0.5"
                role="group"
                aria-label="Filtrer par verdict"
              >
                {(
                  [
                    { id: 'all', label: 'Tous' },
                    { id: 'kept', label: 'Gardé' },
                    { id: 'modified', label: 'Modifié' },
                    { id: 'rejected', label: 'Rejeté' },
                  ] as const
                ).map((opt) => {
                  const active = outcomeFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOutcomeFilter(opt.id)}
                      className={cn(
                        'rounded px-2 py-1 text-[11px] font-medium transition-colors',
                        active ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary hover:text-ink'
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {hasActiveFilters && (
                <Button variant="ghost" size="sm" onClick={resetFilters} className="h-8 px-2 text-xs">
                  <FilterX className="h-3.5 w-3.5" />
                  Réinitialiser
                </Button>
              )}
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent>
        {aiLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-line bg-canvas px-4 py-10 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-ink-muted">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <p className="text-sm font-medium text-ink">Aucun usage externe d’IA tracé</p>
            <p className="mt-1 max-w-md text-xs text-ink-secondary">
              Si un membre utilise un outil externe d’IA (recherche, critique de formulation,
              reformulation), consignez ici le prompt exact, la réponse obtenue et la décision
              réelle de l’équipe.
            </p>
            <Button size="sm" variant="outline" className="mt-4" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              Tracer un premier usage IA
            </Button>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="rounded-md border border-dashed border-line bg-canvas px-4 py-8 text-center text-sm text-ink-secondary">
            Aucune entrée ne correspond aux filtres sélectionnés.{' '}
            <button
              type="button"
              onClick={resetFilters}
              className="font-medium text-ink underline underline-offset-2"
            >
              Réinitialiser les filtres
            </button>
          </div>
        ) : (
          <>
            {/* Vue desktop : tableau structuré avec EXACTEMENT 5 colonnes */}
            <div className="hidden overflow-x-auto rounded-md border border-line md:block">
              <table className="w-full min-w-[820px] table-fixed border-collapse text-left text-xs">
                <thead className="bg-subtle text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">
                  <tr>
                    <th className="w-[14%] border-b border-r border-line px-3 py-2.5 align-top">
                      Date &amp; Étape
                    </th>
                    <th className="w-[12%] border-b border-r border-line px-3 py-2.5 align-top">
                      Membre
                    </th>
                    <th className="w-[27%] border-b border-r border-line px-3 py-2.5 align-top">
                      Prompt exact utilisé
                    </th>
                    <th className="w-[25%] border-b border-r border-line px-3 py-2.5 align-top">
                      Retour / critique de l&apos;IA
                    </th>
                    <th className="w-[22%] border-b border-line px-3 py-2.5 align-top">
                      Décision réelle de l&apos;équipe (gardé / modifié / rejeté)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {filteredLogs.map((log) => {
                    const member = resolveMemberDisplay(log.memberId, log.memberName, members);
                    const outcomeMeta = AI_OUTCOME_META[log.teamOutcome];

                    return (
                      <tr key={log.id} className="align-top transition-colors hover:bg-canvas/60">
                        <td className="border-r border-line px-3 py-3">
                          <div className="font-medium text-ink">
                            {formatJournalDate(log.entryDate)}
                          </div>
                          {log.stepLabel.trim() && (
                            <div className="mt-1">
                              <Badge variant="outline" className="whitespace-normal text-[10px]">
                                {log.stepLabel.trim()}
                              </Badge>
                            </div>
                          )}
                        </td>

                        <td className="border-r border-line px-3 py-3">
                          <div className="flex items-center gap-2">
                            <MemberAvatar
                              initials={member.initials}
                              color={member.avatarColor}
                              name={member.displayName}
                              size="xs"
                            />
                            <span className="truncate font-medium text-ink">
                              {member.displayName}
                            </span>
                          </div>
                        </td>

                        <td className="border-r border-line px-3 py-3">
                          <div className="rounded border border-line bg-canvas p-2">
                            <div className="mb-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() => void handleCopyPrompt(log.id, log.promptText)}
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-ink-muted hover:bg-subtle hover:text-ink"
                                title="Copier le prompt exact"
                              >
                                {copiedId === log.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-700" />
                                    Copié
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copier
                                  </>
                                )}
                              </button>
                            </div>
                            {renderExpandableText(
                              log.promptText,
                              `${log.id}-prompt`,
                              'font-mono text-[11.5px] text-ink'
                            )}
                          </div>
                        </td>

                        <td className="border-r border-line px-3 py-3">
                          {renderExpandableText(
                            log.aiFeedback,
                            `${log.id}-feedback`,
                            'text-xs text-ink-secondary',
                            'Non renseigné'
                          )}
                        </td>

                        <td className="px-3 py-3">
                          <div className="flex flex-col gap-2">
                            <div className="flex items-start justify-between gap-2">
                              <Badge variant={outcomeMeta.badgeVariant}>{outcomeMeta.label}</Badge>
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => openEdit(log)}
                                  aria-label="Modifier cette entrée IA"
                                  title="Modifier"
                                  className="rounded p-1 text-ink-muted hover:bg-subtle hover:text-ink"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(log)}
                                  aria-label="Supprimer cette entrée IA"
                                  title="Supprimer"
                                  className="rounded p-1 text-ink-muted hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            {log.teamDecisionNote.trim() ? (
                              <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">
                                {log.teamDecisionNote}
                              </p>
                            ) : (
                              <p className="text-[11px] italic text-ink-muted">
                                {outcomeMeta.description}
                              </p>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Vue mobile / tablette étroite : cartes empilées lisibles */}
            <div className="space-y-3 md:hidden">
              {filteredLogs.map((log) => {
                const member = resolveMemberDisplay(log.memberId, log.memberName, members);
                const outcomeMeta = AI_OUTCOME_META[log.teamOutcome];

                return (
                  <article
                    key={log.id}
                    className="space-y-3 rounded-lg border border-line bg-surface p-3.5 shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-ink">
                          {formatJournalDate(log.entryDate)}
                        </span>
                        {log.stepLabel.trim() && (
                          <Badge variant="outline">{log.stepLabel.trim()}</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openEdit(log)}
                          aria-label="Modifier cette entrée IA"
                        >
                          <Pencil className="h-3.5 w-3.5 text-ink-secondary" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => setDeleteTarget(log)}
                          aria-label="Supprimer cette entrée IA"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-ink-muted" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <MemberAvatar
                        initials={member.initials}
                        color={member.avatarColor}
                        name={member.displayName}
                        size="xs"
                      />
                      <span className="font-medium text-ink">{member.displayName}</span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                          Prompt exact utilisé
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyPrompt(log.id, log.promptText)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-secondary"
                        >
                          {copiedId === log.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-700" />
                              Copié
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copier
                            </>
                          )}
                        </button>
                      </div>
                      <div className="rounded border border-line bg-canvas p-2.5">
                        {renderExpandableText(
                          log.promptText,
                          `${log.id}-m-prompt`,
                          'font-mono text-xs text-ink'
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                        Retour / critique de l&apos;IA
                      </span>
                      {renderExpandableText(
                        log.aiFeedback,
                        `${log.id}-m-feedback`,
                        'text-xs text-ink-secondary',
                        'Non renseigné'
                      )}
                    </div>

                    <div className="space-y-1.5 rounded-md border border-line bg-canvas p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                          Décision réelle de l&apos;équipe
                        </span>
                        <Badge variant={outcomeMeta.badgeVariant}>{outcomeMeta.label}</Badge>
                      </div>
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink">
                        {log.teamDecisionNote.trim() || outcomeMeta.description}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </CardContent>

      {/* Modale Ajout / Édition */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Modifier l'entrée IA" : "Tracer un usage externe d'IA"}
            </DialogTitle>
            <DialogDescription>
              Recopiez le prompt exact envoyé à l’outil externe, le retour reçu et ce que l’équipe
              en a réellement fait.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="ai-date" className="text-xs font-medium text-ink-secondary">
                  Date
                </label>
                <Input
                  id="ai-date"
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ai-step" className="text-xs font-medium text-ink-secondary">
                  Étape du sprint
                </label>
                <Input
                  id="ai-step"
                  list="ai-step-suggestions"
                  value={stepLabel}
                  onChange={(e) => setStepLabel(e.target.value)}
                  placeholder="Ex. Mercredi – Prototyper"
                  maxLength={120}
                />
                <datalist id="ai-step-suggestions">
                  {SPRINT_STEP_SUGGESTIONS.map((step) => (
                    <option key={step} value={step} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ai-member" className="text-xs font-medium text-ink-secondary">
                  Membre
                </label>
                <select
                  id="ai-member"
                  value={memberId}
                  onChange={(e) => setMemberId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink focus:border-line-strong focus:outline-none focus:ring-2 focus:ring-stone-300/60"
                >
                  <option value="">Équipe (non attribué)</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ai-prompt" className="text-xs font-medium text-ink-secondary">
                Prompt exact utilisé <span className="text-red-600">*</span>
              </label>
              <Textarea
                id="ai-prompt"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Collez ici le prompt exact envoyé (les retours à la ligne sont conservés)…"
                className="min-h-[120px] font-mono text-xs leading-relaxed"
                required
                maxLength={15000}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ai-feedback" className="text-xs font-medium text-ink-secondary">
                Retour / critique de l&apos;IA
              </label>
              <Textarea
                id="ai-feedback"
                value={aiFeedback}
                onChange={(e) => setAiFeedback(e.target.value)}
                placeholder="Résumez ou collez la réponse, les pistes ou les limites relevées par l’IA…"
                className="min-h-[100px] text-xs leading-relaxed"
                maxLength={15000}
              />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium text-ink-secondary">
                Décision réelle de l&apos;équipe <span className="text-red-600">*</span>
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(['kept', 'modified', 'rejected'] as const).map((outcome) => {
                  const meta = AI_OUTCOME_META[outcome];
                  const selected = teamOutcome === outcome;
                  return (
                    <button
                      key={outcome}
                      type="button"
                      onClick={() => setTeamOutcome(outcome)}
                      className={cn(
                        'rounded-md border p-2.5 text-left transition-colors',
                        selected
                          ? outcome === 'kept'
                            ? 'border-emerald-500 bg-emerald-50'
                            : outcome === 'modified'
                              ? 'border-amber-500 bg-amber-50'
                              : 'border-red-500 bg-red-50'
                          : 'border-line bg-surface hover:border-line-strong'
                      )}
                    >
                      <Badge variant={meta.badgeVariant}>{meta.label}</Badge>
                      <p className="mt-1 text-[11px] text-ink-secondary">{meta.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ai-note" className="text-xs font-medium text-ink-secondary">
                Note explicative de la décision d&apos;équipe
              </label>
              <Textarea
                id="ai-note"
                value={teamDecisionNote}
                onChange={(e) => setTeamDecisionNote(e.target.value)}
                placeholder="Expliquez concrètement ce qui a été gardé, ajusté ou rejeté et pourquoi…"
                className="min-h-[76px]"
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
                    : "Ajouter au tableau IA"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmation suppression */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer cette entrée de transparence IA ?</DialogTitle>
            <DialogDescription>
              Cette entrée sera définitivement supprimée du tableau de transparence et des prochains
              exports.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Annuler
            </Button>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {deleting ? 'Suppression…' : 'Supprimer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
