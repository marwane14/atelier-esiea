import React, { useEffect, useRef, useState } from 'react';
import { Check, Leaf, Pencil, Plus, Trash2 } from 'lucide-react';
import { ODD_LIST, type RseConstraint, type RseData, type RseKpi } from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const CONSTRAINT_CATEGORY_LABELS: Record<RseConstraint['category'], string> = {
  rgpd: 'RGPD',
  sobriete: 'Sobriété',
  accessibilite: 'Accessibilité',
  securite: 'Sécurité',
  autre: 'Autre',
};

const CONSTRAINT_STATUS_LABELS: Record<RseConstraint['status'], string> = {
  to_check: 'À vérifier',
  in_progress: 'En cours',
  validated: 'Validé',
};

const CONSTRAINT_STATUS_STYLES: Record<RseConstraint['status'], string> = {
  to_check: 'border-line bg-subtle text-ink-secondary',
  in_progress: 'border-amber-200 bg-amber-50 text-amber-800',
  validated: 'border-emerald-200 bg-emerald-50 text-emerald-800',
};

interface RseSectionProps {
  projectId: string;
  rseData: RseData;
  onRseUpdated: (rseData: RseData) => void;
}

export function RseSection({ projectId, rseData, onRseUpdated }: RseSectionProps) {
  const [problemDraft, setProblemDraft] = useState(rseData.problemStatement);
  const [problemFocused, setProblemFocused] = useState(false);
  const [problemSaveState, setProblemSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle'
  );
  const debounceRef = useRef<number | null>(null);
  const lastSavedProblemRef = useRef(rseData.problemStatement);

  // Modale Contrainte
  const [constraintDialogOpen, setConstraintDialogOpen] = useState(false);
  const [editingConstraint, setEditingConstraint] = useState<RseConstraint | null>(null);
  const [cCategory, setCCategory] = useState<RseConstraint['category']>('rgpd');
  const [cLabel, setCLabel] = useState('');
  const [cDetails, setCDetails] = useState('');
  const [cStatus, setCStatus] = useState<RseConstraint['status']>('to_check');
  const [cSaving, setCSaving] = useState(false);

  // Modale KPI
  const [kpiDialogOpen, setKpiDialogOpen] = useState(false);
  const [editingKpi, setEditingKpi] = useState<RseKpi | null>(null);
  const [kLabel, setKLabel] = useState('');
  const [kTarget, setKTarget] = useState('');
  const [kCurrent, setKCurrent] = useState('');
  const [kUnit, setKUnit] = useState('');
  const [kSaving, setKSaving] = useState(false);

  // Resynchroniser la problématique si mise à jour distante et non en cours d'édition locale
  useEffect(() => {
    if (!problemFocused) {
      setProblemDraft(rseData.problemStatement);
      lastSavedProblemRef.current = rseData.problemStatement;
    }
  }, [rseData.problemStatement, problemFocused]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const patchRse = async (patch: Partial<RseData>) => {
    const res = await apiRequest<{ rseData: RseData }>(`/api/projects/${projectId}/rse`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    onRseUpdated(res.rseData);
    return res.rseData;
  };

  const persistProblem = async (value: string) => {
    if (value === lastSavedProblemRef.current) return;
    setProblemSaveState('saving');
    try {
      const updated = await patchRse({ problemStatement: value });
      lastSavedProblemRef.current = updated.problemStatement;
      setProblemSaveState('saved');
      window.setTimeout(() => setProblemSaveState((s) => (s === 'saved' ? 'idle' : s)), 1800);
    } catch {
      setProblemSaveState('error');
    }
  };

  const handleProblemChange = (nextValue: string) => {
    setProblemDraft(nextValue);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void persistProblem(nextValue);
    }, 700);
  };

  const handleProblemBlur = () => {
    setProblemFocused(false);
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    void persistProblem(problemDraft);
  };

  const toggleOdd = async (oddId: number) => {
    const exists = rseData.oddIds.includes(oddId);
    const nextOddIds = exists
      ? rseData.oddIds.filter((id) => id !== oddId)
      : [...rseData.oddIds, oddId].sort((a, b) => a - b);
    await patchRse({ oddIds: nextOddIds });
  };

  // Contraintes CRUD
  const openAddConstraint = () => {
    setEditingConstraint(null);
    setCCategory('rgpd');
    setCLabel('');
    setCDetails('');
    setCStatus('to_check');
    setConstraintDialogOpen(true);
  };

  const openEditConstraint = (constraint: RseConstraint) => {
    setEditingConstraint(constraint);
    setCCategory(constraint.category);
    setCLabel(constraint.label);
    setCDetails(constraint.details);
    setCStatus(constraint.status);
    setConstraintDialogOpen(true);
  };

  const handleSaveConstraint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cLabel.trim()) return;
    setCSaving(true);
    try {
      const nextConstraints = editingConstraint
        ? rseData.constraints.map((c) =>
            c.id === editingConstraint.id
              ? {
                  ...c,
                  category: cCategory,
                  label: cLabel.trim(),
                  details: cDetails.trim(),
                  status: cStatus,
                }
              : c
          )
        : [
            ...rseData.constraints,
            {
              id: '',
              category: cCategory,
              label: cLabel.trim(),
              details: cDetails.trim(),
              status: cStatus,
            },
          ];
      await patchRse({ constraints: nextConstraints });
      setConstraintDialogOpen(false);
    } finally {
      setCSaving(false);
    }
  };

  const handleConstraintStatusChange = async (
    constraintId: string,
    status: RseConstraint['status']
  ) => {
    const nextConstraints = rseData.constraints.map((c) =>
      c.id === constraintId ? { ...c, status } : c
    );
    await patchRse({ constraints: nextConstraints });
  };

  const handleDeleteConstraint = async (constraint: RseConstraint) => {
    if (!window.confirm(`Supprimer la contrainte « ${constraint.label} » ?`)) return;
    const nextConstraints = rseData.constraints.filter((c) => c.id !== constraint.id);
    await patchRse({ constraints: nextConstraints });
  };

  // KPI CRUD
  const openAddKpi = () => {
    setEditingKpi(null);
    setKLabel('');
    setKTarget('');
    setKCurrent('');
    setKUnit('');
    setKpiDialogOpen(true);
  };

  const openEditKpi = (kpi: RseKpi) => {
    setEditingKpi(kpi);
    setKLabel(kpi.label);
    setKTarget(kpi.target);
    setKCurrent(kpi.current);
    setKUnit(kpi.unit ?? '');
    setKpiDialogOpen(true);
  };

  const handleSaveKpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kLabel.trim()) return;
    setKSaving(true);
    try {
      const nextKpis = editingKpi
        ? rseData.kpis.map((k) =>
            k.id === editingKpi.id
              ? {
                  ...k,
                  label: kLabel.trim(),
                  target: kTarget.trim(),
                  current: kCurrent.trim(),
                  unit: kUnit.trim() || undefined,
                }
              : k
          )
        : [
            ...rseData.kpis,
            {
              id: '',
              label: kLabel.trim(),
              target: kTarget.trim(),
              current: kCurrent.trim(),
              unit: kUnit.trim() || undefined,
            },
          ];
      await patchRse({ kpis: nextKpis });
      setKpiDialogOpen(false);
    } finally {
      setKSaving(false);
    }
  };

  const handleDeleteKpi = async (kpi: RseKpi) => {
    if (!window.confirm(`Supprimer l’indicateur « ${kpi.label} » ?`)) return;
    const nextKpis = rseData.kpis.filter((k) => k.id !== kpi.id);
    await patchRse({ kpis: nextKpis });
  };

  const selectedOdds = ODD_LIST.filter((odd) => rseData.oddIds.includes(odd.id));

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700">
              <Leaf className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Cadrage & Impact RSE</CardTitle>
              <CardDescription>
                Problématique validée, 17 ODD, conformité réglementaire et indicateurs d’impact.
              </CardDescription>
            </div>
          </div>
          {selectedOdds.length > 0 && (
            <Badge variant="success">{selectedOdds.length} ODD sélectionné(s)</Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-8">
        {/* 1. Problématique validée */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="rse-problem" className="text-sm font-semibold text-ink">
              Problématique validée
            </label>
            <span className="text-xs text-ink-muted">
              {problemSaveState === 'saving' && 'Enregistrement…'}
              {problemSaveState === 'saved' && (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <Check className="h-3 w-3" /> Synchronisé
                </span>
              )}
              {problemSaveState === 'error' && (
                <span className="text-red-700">Erreur de sauvegarde</span>
              )}
            </span>
          </div>
          <Textarea
            id="rse-problem"
            value={problemDraft}
            onFocus={() => setProblemFocused(true)}
            onBlur={handleProblemBlur}
            onChange={(e) => handleProblemChange(e.target.value)}
            placeholder="Comment pourrions-nous … ? Formulez ici la problématique validée avec l’équipe et les porteurs."
            className="min-h-[88px] resize-y"
          />
        </section>

        {/* 2. Sélecteur interactif des 17 ODD */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">
              Objectifs de Développement Durable (17 ODD)
            </h3>
            <span className="text-xs text-ink-muted">Cliquez pour activer ou désactiver</span>
          </div>

          {selectedOdds.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-1">
              {selectedOdds.map((odd) => (
                <span
                  key={odd.id}
                  title={odd.title}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium text-white"
                  style={{ backgroundColor: odd.color }}
                >
                  <span className="font-semibold">{odd.id}</span>
                  <span>{odd.shortTitle}</span>
                </span>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {ODD_LIST.map((odd) => {
              const selected = rseData.oddIds.includes(odd.id);
              return (
                <button
                  key={odd.id}
                  type="button"
                  onClick={() => void toggleOdd(odd.id)}
                  title={`${odd.id}. ${odd.title}`}
                  className={cn(
                    'flex items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-all',
                    selected
                      ? 'border-transparent text-white shadow-xs'
                      : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:bg-surface hover:text-ink'
                  )}
                  style={selected ? { backgroundColor: odd.color } : undefined}
                >
                  <span
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold',
                      selected ? 'bg-black/20 text-white' : 'text-white'
                    )}
                    style={!selected ? { backgroundColor: odd.color } : undefined}
                  >
                    {odd.id}
                  </span>
                  <span className="truncate text-xs font-medium">{odd.shortTitle}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Contraintes réglementaires & techniques */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Contraintes réglementaires & techniques
              </h3>
              <p className="text-xs text-ink-muted">
                RGPD, sobriété numérique, accessibilité, sécurité et exigences spécifiques.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={openAddConstraint}>
              <Plus className="h-3.5 w-3.5" />
              Ajouter une contrainte
            </Button>
          </div>

          {rseData.constraints.length === 0 ? (
            <p className="rounded-md border border-dashed border-line bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
              Aucune contrainte ajoutée pour l’instant.
            </p>
          ) : (
            <div className="divide-y divide-line rounded-md border border-line">
              {rseData.constraints.map((constraint) => (
                <div
                  key={constraint.id}
                  className="flex flex-col gap-3 bg-surface p-3.5 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {CONSTRAINT_CATEGORY_LABELS[constraint.category]}
                      </Badge>
                      <span className="text-sm font-medium text-ink">{constraint.label}</span>
                    </div>
                    {constraint.details && (
                      <p className="text-xs leading-relaxed text-ink-secondary">
                        {constraint.details}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <select
                      aria-label={`Statut de ${constraint.label}`}
                      value={constraint.status}
                      onChange={(e) =>
                        void handleConstraintStatusChange(
                          constraint.id,
                          e.target.value as RseConstraint['status']
                        )
                      }
                      className={cn(
                        'h-7 rounded-full border px-2.5 text-[11px] font-medium focus:outline-none focus:ring-2 focus:ring-stone-300',
                        CONSTRAINT_STATUS_STYLES[constraint.status]
                      )}
                    >
                      <option value="to_check">{CONSTRAINT_STATUS_LABELS.to_check}</option>
                      <option value="in_progress">{CONSTRAINT_STATUS_LABELS.in_progress}</option>
                      <option value="validated">{CONSTRAINT_STATUS_LABELS.validated}</option>
                    </select>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 text-ink-muted hover:text-ink"
                      onClick={() => openEditConstraint(constraint)}
                      aria-label={`Modifier ${constraint.label}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 text-ink-muted hover:bg-red-50 hover:text-red-700"
                      onClick={() => void handleDeleteConstraint(constraint)}
                      aria-label={`Supprimer ${constraint.label}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. Indicateurs d'impact (KPI) */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-ink">Indicateurs d’impact (KPI)</h3>
              <p className="text-xs text-ink-muted">
                Définissez comment mesurer concrètement la réussite et l’impact de votre solution.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={openAddKpi}>
              <Plus className="h-3.5 w-3.5" />
              Ajouter un KPI
            </Button>
          </div>

          {rseData.kpis.length === 0 ? (
            <p className="rounded-md border border-dashed border-line bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
              Aucun indicateur d’impact défini pour l’instant.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-line">
              <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                <thead className="border-b border-line bg-canvas text-xs text-ink-muted">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Indicateur</th>
                    <th className="px-3.5 py-2.5 font-medium">Cible</th>
                    <th className="px-3.5 py-2.5 font-medium">Actuel / Mesure</th>
                    <th className="px-3.5 py-2.5 font-medium">Unité</th>
                    <th className="w-20 px-3.5 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {rseData.kpis.map((kpi) => (
                    <tr key={kpi.id}>
                      <td className="px-3.5 py-2.5 font-medium text-ink">{kpi.label}</td>
                      <td className="px-3.5 py-2.5 text-ink-secondary">{kpi.target || '—'}</td>
                      <td className="px-3.5 py-2.5 text-ink-secondary">{kpi.current || '—'}</td>
                      <td className="px-3.5 py-2.5 text-ink-muted">{kpi.unit || '—'}</td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-7 w-7 text-ink-muted hover:text-ink"
                            onClick={() => openEditKpi(kpi)}
                            aria-label={`Modifier ${kpi.label}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-7 w-7 text-ink-muted hover:bg-red-50 hover:text-red-700"
                            onClick={() => void handleDeleteKpi(kpi)}
                            aria-label={`Supprimer ${kpi.label}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </CardContent>

      {/* Modale Contrainte */}
      <Dialog open={constraintDialogOpen} onOpenChange={setConstraintDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingConstraint ? 'Modifier la contrainte' : 'Ajouter une contrainte'}
            </DialogTitle>
            <DialogDescription>
              Documentez les exigences réglementaires, éthiques ou techniques à vérifier.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveConstraint} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="c-category" className="text-xs font-medium text-ink">
                  Catégorie
                </label>
                <select
                  id="c-category"
                  value={cCategory}
                  onChange={(e) => setCCategory(e.target.value as RseConstraint['category'])}
                  className="flex h-9 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink focus-visible:border-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-200"
                >
                  <option value="rgpd">RGPD</option>
                  <option value="sobriete">Sobriété numérique</option>
                  <option value="accessibilite">Accessibilité</option>
                  <option value="securite">Sécurité</option>
                  <option value="autre">Autre</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="c-status" className="text-xs font-medium text-ink">
                  Statut
                </label>
                <select
                  id="c-status"
                  value={cStatus}
                  onChange={(e) => setCStatus(e.target.value as RseConstraint['status'])}
                  className="flex h-9 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink focus-visible:border-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-200"
                >
                  <option value="to_check">À vérifier</option>
                  <option value="in_progress">En cours</option>
                  <option value="validated">Validé</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="c-label" className="text-xs font-medium text-ink">
                Intitulé
              </label>
              <Input
                id="c-label"
                value={cLabel}
                onChange={(e) => setCLabel(e.target.value)}
                placeholder="Ex. Durée de conservation des données"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="c-details" className="text-xs font-medium text-ink">
                Détails / vérification prévue
              </label>
              <Textarea
                id="c-details"
                value={cDetails}
                onChange={(e) => setCDetails(e.target.value)}
                placeholder="Ex. Purge automatique après 30 jours, pas de données sensibles collectées."
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConstraintDialogOpen(false)}
              >
                Annuler
              </Button>
              <Button type="submit" disabled={cSaving}>
                {cSaving ? 'Enregistrement…' : editingConstraint ? 'Enregistrer' : 'Ajouter'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modale KPI */}
      <Dialog open={kpiDialogOpen} onOpenChange={setKpiDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingKpi ? 'Modifier le KPI' : 'Ajouter un indicateur (KPI)'}</DialogTitle>
            <DialogDescription>
              Suivez un indicateur chiffré ou qualitatif pour démontrer l’impact devant le jury.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveKpi} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="k-label" className="text-xs font-medium text-ink">
                Libellé
              </label>
              <Input
                id="k-label"
                value={kLabel}
                onChange={(e) => setKLabel(e.target.value)}
                placeholder="Ex. Taux de réussite du parcours test"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="k-target" className="text-xs font-medium text-ink">
                  Cible
                </label>
                <Input
                  id="k-target"
                  value={kTarget}
                  onChange={(e) => setKTarget(e.target.value)}
                  placeholder="Ex. 85"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="k-unit" className="text-xs font-medium text-ink">
                  Unité (optionnel)
                </label>
                <Input
                  id="k-unit"
                  value={kUnit}
                  onChange={(e) => setKUnit(e.target.value)}
                  placeholder="Ex. %, min, kgCO2e"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="k-current" className="text-xs font-medium text-ink">
                Valeur actuelle / méthode de mesure
              </label>
              <Input
                id="k-current"
                value={kCurrent}
                onChange={(e) => setKCurrent(e.target.value)}
                placeholder="Ex. 4/5 testeurs · grille d’observation"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setKpiDialogOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={kSaving}>
                {kSaving ? 'Enregistrement…' : editingKpi ? 'Enregistrer' : 'Ajouter'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
