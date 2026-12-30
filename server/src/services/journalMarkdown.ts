import { APP_CONFIG, ODD_LIST, type AiOutcome, type RseConstraint } from '@atelier/shared';
import { db } from '../db';
import { parseRseData } from './projectBackup';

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

const AI_OUTCOME_LABELS: Record<AiOutcome, string> = {
  kept: 'Gardé',
  modified: 'Modifié',
  rejected: 'Rejeté',
};

function escapeMdCell(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, '<br>')
    .trim();
}

function formatDateFr(value: string): string {
  if (!value) return '—';
  // Format YYYY-MM-DD strictement pour éviter les décalages de fuseau horaire
  const dateOnlyMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const [, year, month, day] = dateOnlyMatch;
    return `${day}/${month}/${year}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatDurationFr(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours} h`;
  return `${hours} h ${String(mins).padStart(2, '0')}`;
}

export function buildProjectJournalMarkdown(
  projectId: string
): { filename: string; markdown: string } | null {
  const project = db
    .prepare(
      `SELECT id, name, description, template_type, rse_enabled, journal_enabled, rse_data_json, created_at
       FROM projects
       WHERE id = ?`
    )
    .get(projectId) as
    | {
        id: string;
        name: string;
        description: string;
        template_type: 'standard' | 'esiea_sprint';
        rse_enabled: number;
        journal_enabled: number;
        rse_data_json: string;
        created_at: string;
      }
    | undefined;

  if (!project) return null;

  const members = db
    .prepare(
      `SELECT u.display_name, pm.role
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ?
       ORDER BY pm.role DESC, pm.joined_at ASC`
    )
    .all(projectId) as Array<{ display_name: string; role: 'owner' | 'member' }>;

  const taskStats = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
         COALESCE(SUM(planned_minutes), 0) AS planned_minutes,
         COALESCE(SUM(logged_minutes), 0) AS logged_minutes
       FROM tasks
       WHERE project_id = ?`
    )
    .get(projectId) as {
    total: number;
    done: number | null;
    planned_minutes: number;
    logged_minutes: number;
  };

  const decisions = db
    .prepare(
      `SELECT d.step_label, d.title, d.context, d.decision, u.display_name AS author_name, d.decided_at
       FROM decision_logs d
       LEFT JOIN users u ON u.id = d.author_id
       WHERE d.project_id = ?
       ORDER BY d.decided_at ASC, d.rowid ASC`
    )
    .all(projectId) as Array<{
    step_label: string;
    title: string;
    context: string;
    decision: string;
    author_name: string | null;
    decided_at: string;
  }>;

  const aiLogs = db
    .prepare(
      `SELECT a.step_label, a.entry_date, u.display_name AS member_name,
              a.prompt_text, a.ai_feedback, a.team_outcome, a.team_decision_note
       FROM ai_transparency_logs a
       LEFT JOIN users u ON u.id = a.member_id
       WHERE a.project_id = ?
       ORDER BY a.entry_date ASC, a.created_at ASC`
    )
    .all(projectId) as Array<{
    step_label: string;
    entry_date: string;
    member_name: string | null;
    prompt_text: string;
    ai_feedback: string;
    team_outcome: AiOutcome;
    team_decision_note: string;
  }>;

  const nowIso = new Date().toISOString();
  const datePart = nowIso.slice(0, 10);
  const templateLabel =
    project.template_type === 'esiea_sprint' ? 'Design Sprint ESIEA' : 'Projet Standard';
  const totalTasks = Number(taskStats.total ?? 0);
  const doneTasks = Number(taskStats.done ?? 0);
  const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const lines: string[] = [
    `# Journal de Sprint & Transparence IA — ${project.name}`,
    '',
    `- **Application** : ${APP_CONFIG.name} (zéro IA intégrée — traçabilité manuelle)`,
    `- **Modèle de projet** : ${templateLabel}`,
    `- **Exporté le** : ${formatDateFr(datePart)}`,
    `- **Équipe (${members.length})** : ${
      members.length > 0 ? members.map((m) => m.display_name).join(', ') : '—'
    }`,
    `- **Avancement des tâches** : ${doneTasks} / ${totalTasks} terminées (${progressPct}%)`,
    `- **Temps suivi** : ${formatDurationFr(Number(taskStats.logged_minutes ?? 0))} / ${formatDurationFr(
      Number(taskStats.planned_minutes ?? 0)
    )} prévu`,
  ];

  if (project.description.trim()) {
    lines.push('', `> ${project.description.trim().replace(/\r?\n/g, '\n> ')}`);
  }

  // Section Cadrage & Impact RSE / ODD
  if (project.rse_enabled === 1) {
    const rse = parseRseData(project.rse_data_json);
    lines.push('', '---', '', '## 1. Cadrage & Impact RSE / ODD', '');

    if (rse.problemStatement.trim()) {
      lines.push('### Problématique', '', rse.problemStatement.trim(), '');
    }

    if (rse.oddIds.length > 0) {
      lines.push('### ODD visés', '');
      for (const id of rse.oddIds) {
        const odd = ODD_LIST.find((o) => o.id === id);
        if (odd) {
          lines.push(`- **ODD ${odd.id}** — ${odd.shortTitle} (${odd.title})`);
        }
      }
      lines.push('');
    }

    if (rse.constraints.length > 0) {
      lines.push(
        '### Contraintes RSE, RGPD & conformité',
        '',
        '| Catégorie | Intitulé | Statut | Détails |',
        '| :--- | :--- | :--- | :--- |'
      );
      for (const c of rse.constraints) {
        lines.push(
          `| ${escapeMdCell(CATEGORY_LABELS[c.category])} | ${escapeMdCell(c.label)} | ${escapeMdCell(
            CONSTRAINT_STATUS_LABELS[c.status]
          )} | ${escapeMdCell(c.details || '—')} |`
        );
      }
      lines.push('');
    }

    if (rse.kpis.length > 0) {
      lines.push(
        '### Indicateurs de succès (KPI)',
        '',
        '| Indicateur | Cible | État actuel |',
        '| :--- | :--- | :--- |'
      );
      for (const k of rse.kpis) {
        const target = [k.target, k.unit].filter(Boolean).join(' ').trim() || '—';
        const current = [k.current, k.unit].filter(Boolean).join(' ').trim() || '—';
        lines.push(`| ${escapeMdCell(k.label)} | ${escapeMdCell(target)} | ${escapeMdCell(current)} |`);
      }
      lines.push('');
    }
  }

  const decisionSectionIndex = project.rse_enabled === 1 ? 2 : 1;
  const aiSectionIndex = decisionSectionIndex + 1;

  // Section Journal chronologique des décisions clés
  lines.push(
    '---',
    '',
    `## ${decisionSectionIndex}. Journal chronologique des décisions clés (${decisions.length})`,
    ''
  );

  if (decisions.length === 0) {
    lines.push('_Aucune décision enregistrée pour le moment._', '');
  } else {
    decisions.forEach((d, idx) => {
      const metaParts = [formatDateFr(d.decided_at)];
      if (d.step_label.trim()) metaParts.push(d.step_label.trim());
      if (d.author_name) metaParts.push(`Auteur : ${d.author_name}`);

      lines.push(`### ${idx + 1}. ${d.title}`, '', `*${metaParts.join(' · ')}*`, '');
      if (d.context.trim()) {
        lines.push(`**Contexte :** ${d.context.trim()}`, '');
      }
      lines.push(`**Décision retenue :** ${d.decision.trim()}`, '');
    });
  }

  // Section Tableau de Transparence IA (exactement 5 colonnes)
  const keptCount = aiLogs.filter((l) => l.team_outcome === 'kept').length;
  const modifiedCount = aiLogs.filter((l) => l.team_outcome === 'modified').length;
  const rejectedCount = aiLogs.filter((l) => l.team_outcome === 'rejected').length;

  lines.push(
    '---',
    '',
    `## ${aiSectionIndex}. Tableau de Transparence IA (${aiLogs.length})`,
    '',
    `> **Rappel méthodologique :** aucune IA n'est intégrée dans ${APP_CONFIG.name}. Ce tableau recense manuellement les usages externes d'outils d'IA à des fins de transparence devant le jury.`,
    '',
    `- **Gardé** : ${keptCount} · **Modifié** : ${modifiedCount} · **Rejeté** : ${rejectedCount}`,
    ''
  );

  if (aiLogs.length === 0) {
    lines.push("_Aucun usage externe d'IA tracé pour le moment._", '');
  } else {
    lines.push(
      "| Date & Étape | Membre | Prompt exact utilisé | Retour / critique de l'IA | Décision réelle de l'équipe (gardé / modifié / rejeté) |",
      '| :--- | :--- | :--- | :--- | :--- |'
    );

    for (const log of aiLogs) {
      const dateAndStep = [formatDateFr(log.entry_date), log.step_label.trim()]
        .filter(Boolean)
        .join('\n');
      const member = log.member_name ?? 'Équipe';
      const outcomeParts = [`**${AI_OUTCOME_LABELS[log.team_outcome]}**`];
      if (log.team_decision_note.trim()) {
        outcomeParts.push(log.team_decision_note.trim());
      }
      const outcomeCell = outcomeParts.join('\n');

      lines.push(
        `| ${escapeMdCell(dateAndStep)} | ${escapeMdCell(member)} | ${escapeMdCell(
          log.prompt_text
        )} | ${escapeMdCell(log.ai_feedback || '—')} | ${escapeMdCell(outcomeCell)} |`
      );
    }
    lines.push('');
  }

  const slug =
    project.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'projet';

  return {
    filename: `atelier-journal-${slug}-${datePart}.md`,
    markdown: lines.join('\n'),
  };
}
