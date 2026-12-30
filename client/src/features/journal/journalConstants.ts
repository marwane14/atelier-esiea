import type { AiOutcome, ProjectMember } from '@atelier/shared';

export const SPRINT_STEP_SUGGESTIONS: readonly string[] = [
  'Lundi – Comprendre',
  'Mardi – Diverger',
  'Mercredi – Prototyper',
  'Jeudi – Tester',
  'Vendredi – Restitution',
  'Transverse / Hors planning',
] as const;

export interface AiOutcomeMeta {
  label: string;
  badgeVariant: 'success' | 'warning' | 'danger';
  description: string;
}

export const AI_OUTCOME_META: Record<AiOutcome, AiOutcomeMeta> = {
  kept: {
    label: 'Gardé',
    badgeVariant: 'success',
    description: 'Proposition conservée telle quelle',
  },
  modified: {
    label: 'Modifié',
    badgeVariant: 'warning',
    description: 'Adapté ou retravaillé par l’équipe',
  },
  rejected: {
    label: 'Rejeté',
    badgeVariant: 'danger',
    description: 'Écarté après analyse critique',
  },
};

export function formatJournalDate(value: string): string {
  if (!value) return '—';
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

export function todayDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toDateInputValue(value: string): string {
  if (!value) return todayDateInputValue();
  const dateOnlyMatch = value.match(/^(\d{4}-\d{2}-\d{2})/);
  if (dateOnlyMatch) return dateOnlyMatch[1];
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return todayDateInputValue();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function resolveMemberDisplay(
  memberId: string | null,
  fallbackName: string | null | undefined,
  members: ProjectMember[]
): { displayName: string; initials: string; avatarColor: string } {
  if (memberId) {
    const found = members.find((m) => m.userId === memberId);
    if (found) {
      return {
        displayName: found.displayName,
        initials: found.initials,
        avatarColor: found.avatarColor,
      };
    }
  }
  const name = fallbackName?.trim() || 'Équipe';
  const parts = name.split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : name.slice(0, 2).toUpperCase();
  return {
    displayName: name,
    initials: initials || 'EQ',
    avatarColor: '#57534E',
  };
}
