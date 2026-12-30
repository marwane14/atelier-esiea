import { APP_CONFIG, ODD_LIST, type AiTransparencyLog, type DecisionLog, type ProjectDetail, type RseConstraint } from '@atelier/shared';
import { formatDuration } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { AI_OUTCOME_META, formatJournalDate, resolveMemberDisplay } from './journalConstants';

const CATEGORY_LABELS: Record<RseConstraint['category'], string> = {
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

interface JournalPrintViewProps {
  project: ProjectDetail;
  decisions: DecisionLog[];
  aiLogs: AiTransparencyLog[];
}

export function JournalPrintView({ project, decisions, aiLogs }: JournalPrintViewProps) {
  const orderedDecisions = [...decisions].sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));
  const keptCount = aiLogs.filter((l) => l.teamOutcome === 'kept').length;
  const modifiedCount = aiLogs.filter((l) => l.teamOutcome === 'modified').length;
  const rejectedCount = aiLogs.filter((l) => l.teamOutcome === 'rejected').length;

  const totalTasks = project.counts.tasksTotal;
  const doneTasks = project.counts.tasksDone;
  const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  return (
    <article className="hidden print:block bg-white text-stone-900">
      {/* En-tête document A4 */}
      <header className="border-b-2 border-stone-900 pb-4 mb-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-stone-500">
              {APP_CONFIG.name} ·{' '}
              {project.templateType === 'esiea_sprint' ? 'Design Sprint ESIEA' : 'Projet Standard'}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-stone-900">
              {project.name}
            </h1>
            <p className="mt-0.5 text-sm font-medium text-stone-600">
              Journal de Sprint &amp; Transparence IA
            </p>
          </div>
          <div className="text-right text-xs text-stone-600">
            <p>Exporté le {formatJournalDate(new Date().toISOString())}</p>
            <p className="mt-0.5">
              {doneTasks} / {totalTasks} tâches ({progressPct}%)
            </p>
            <p className="mt-0.5">
              {formatDuration(project.counts.loggedMinutesTotal)} /{' '}
              {formatDuration(project.counts.plannedMinutesTotal)}
            </p>
          </div>
        </div>

        {project.description && (
          <p className="mt-3 text-xs leading-relaxed text-stone-700">{project.description}</p>
        )}

        <p className="mt-2 text-xs text-stone-600">
          <span className="font-semibold text-stone-800">Équipe ({project.members.length}) : </span>
          {project.members.map((m) => m.displayName).join(', ')}
        </p>
      </header>

      {/* Cadrage RSE / ODD si actif */}
      {project.rseEnabled && (
        <section className="mb-7">
          <h2 className="mb-3 border-b border-stone-300 pb-1 text-base font-bold text-stone-900">
            1. Cadrage &amp; Impact RSE / ODD
          </h2>

          {project.rseData.problemStatement.trim() && (
            <div className="mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                Problématique
              </h3>
              <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-stone-800">
                {project.rseData.problemStatement}
              </p>
            </div>
          )}

          {project.rseData.oddIds.length > 0 && (
            <div className="mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                ODD visés
              </h3>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {project.rseData.oddIds.map((id) => {
                  const odd = ODD_LIST.find((o) => o.id === id);
                  if (!odd) return null;
                  return (
                    <li
                      key={id}
                      className="rounded border border-stone-300 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-800"
                    >
                      ODD {odd.id} — {odd.shortTitle}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {project.rseData.constraints.length > 0 && (
            <table className="mt-2 w-full border-collapse border border-stone-300 text-[11px]">
              <thead className="bg-stone-100">
                <tr>
                  <th className="border border-stone-300 px-2 py-1 text-left">Catégorie</th>
                  <th className="border border-stone-300 px-2 py-1 text-left">Contrainte</th>
                  <th className="border border-stone-300 px-2 py-1 text-left">Statut</th>
                  <th className="border border-stone-300 px-2 py-1 text-left">Détails</th>
                </tr>
              </thead>
              <tbody>
                {project.rseData.constraints.map((c) => (
                  <tr key={c.id}>
                    <td className="border border-stone-300 px-2 py-1 font-medium">
                      {CATEGORY_LABELS[c.category]}
                    </td>
                    <td className="border border-stone-300 px-2 py-1">{c.label}</td>
                    <td className="border border-stone-300 px-2 py-1">
                      {CONSTRAINT_STATUS_LABELS[c.status]}
                    </td>
                    <td className="border border-stone-300 px-2 py-1 text-stone-700">
                      {c.details || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {project.rseData.kpis.length > 0 && (
            <table className="mt-3 w-full border-collapse border border-stone-300 text-[11px]">
              <thead className="bg-stone-100">
                <tr>
                  <th className="border border-stone-300 px-2 py-1 text-left">Indicateur (KPI)</th>
                  <th className="border border-stone-300 px-2 py-1 text-left">Cible</th>
                  <th className="border border-stone-300 px-2 py-1 text-left">État actuel</th>
                </tr>
              </thead>
              <tbody>
                {project.rseData.kpis.map((k) => (
                  <tr key={k.id}>
                    <td className="border border-stone-300 px-2 py-1 font-medium">{k.label}</td>
                    <td className="border border-stone-300 px-2 py-1">
                      {[k.target, k.unit].filter(Boolean).join(' ') || '—'}
                    </td>
                    <td className="border border-stone-300 px-2 py-1">
                      {[k.current, k.unit].filter(Boolean).join(' ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {/* Section Journal chronologique des décisions clés */}
      <section className="mb-7">
        <h2 className="mb-3 border-b border-stone-300 pb-1 text-base font-bold text-stone-900">
          {project.rseEnabled ? '2' : '1'}. Journal chronologique des décisions clés (
          {orderedDecisions.length})
        </h2>

        {orderedDecisions.length === 0 ? (
          <p className="text-xs italic text-stone-500">Aucune décision enregistrée.</p>
        ) : (
          <div className="space-y-3">
            {orderedDecisions.map((item, index) => {
              const author = resolveMemberDisplay(item.authorId, item.authorName, project.members);
              return (
                <div
                  key={item.id}
                  className="print-avoid-break rounded border border-stone-300 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-stone-900">
                      {index + 1}. {item.title}
                    </p>
                    <p className="text-[11px] text-stone-600">
                      {formatJournalDate(item.decidedAt)}
                      {item.stepLabel.trim() ? ` · ${item.stepLabel.trim()}` : ''}
                    </p>
                  </div>
                  {item.context.trim() && (
                    <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-stone-700">
                      <span className="font-semibold text-stone-900">Contexte : </span>
                      {item.context}
                    </p>
                  )}
                  <p className="mt-1.5 whitespace-pre-wrap rounded bg-stone-50 px-2.5 py-1.5 leading-relaxed text-stone-900">
                    <span className="font-semibold">Décision retenue : </span>
                    {item.decision}
                  </p>
                  <p className="mt-1 text-[10px] text-stone-500">Auteur : {author.displayName}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section Tableau de Transparence IA (5 colonnes exactes, texte intégral) */}
      <section>
        <h2 className="mb-2 border-b border-stone-300 pb-1 text-base font-bold text-stone-900">
          {project.rseEnabled ? '3' : '2'}. Tableau de Transparence IA ({aiLogs.length})
        </h2>
        <p className="mb-3 text-[11px] text-stone-600">
          Gardé : <strong>{keptCount}</strong> · Modifié : <strong>{modifiedCount}</strong> ·
          Rejeté : <strong>{rejectedCount}</strong> — Aucune IA n’est intégrée dans{' '}
          {APP_CONFIG.name} ; ce tableau recense manuellement les usages externes.
        </p>

        {aiLogs.length === 0 ? (
          <p className="text-xs italic text-stone-500">Aucun usage externe d’IA tracé.</p>
        ) : (
          <table className="w-full table-fixed border-collapse border border-stone-300 text-[10.5px]">
            <thead className="bg-stone-100 text-stone-800">
              <tr>
                <th className="w-[14%] border border-stone-300 px-2 py-1.5 text-left align-top">
                  Date &amp; Étape
                </th>
                <th className="w-[12%] border border-stone-300 px-2 py-1.5 text-left align-top">
                  Membre
                </th>
                <th className="w-[27%] border border-stone-300 px-2 py-1.5 text-left align-top">
                  Prompt exact utilisé
                </th>
                <th className="w-[25%] border border-stone-300 px-2 py-1.5 text-left align-top">
                  Retour / critique de l&apos;IA
                </th>
                <th className="w-[22%] border border-stone-300 px-2 py-1.5 text-left align-top">
                  Décision réelle de l&apos;équipe (gardé / modifié / rejeté)
                </th>
              </tr>
            </thead>
            <tbody>
              {aiLogs.map((log) => {
                const member = resolveMemberDisplay(log.memberId, log.memberName, project.members);
                const meta = AI_OUTCOME_META[log.teamOutcome];
                return (
                  <tr key={log.id} className="align-top">
                    <td className="border border-stone-300 px-2 py-1.5">
                      <div className="font-semibold text-stone-900">
                        {formatJournalDate(log.entryDate)}
                      </div>
                      {log.stepLabel.trim() && (
                        <div className="mt-0.5 text-[10px] text-stone-600">{log.stepLabel}</div>
                      )}
                    </td>
                    <td className="border border-stone-300 px-2 py-1.5 font-medium text-stone-900">
                      {member.displayName}
                    </td>
                    <td className="border border-stone-300 px-2 py-1.5 font-mono text-[10px] whitespace-pre-wrap break-words text-stone-900">
                      {log.promptText}
                    </td>
                    <td className="border border-stone-300 px-2 py-1.5 whitespace-pre-wrap break-words text-stone-700">
                      {log.aiFeedback || '—'}
                    </td>
                    <td className="border border-stone-300 px-2 py-1.5">
                      <Badge variant={meta.badgeVariant} className="text-[10px]">
                        {meta.label}
                      </Badge>
                      {log.teamDecisionNote.trim() && (
                        <p className="mt-1 whitespace-pre-wrap break-words text-stone-800">
                          {log.teamDecisionNote}
                        </p>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <footer className="mt-8 border-t border-stone-200 pt-2 text-[10px] text-stone-500">
        Document généré depuis {APP_CONFIG.name} — Démarche de transparence manuelle (zéro IA
        intégrée dans l’application).
      </footer>
    </article>
  );
}
