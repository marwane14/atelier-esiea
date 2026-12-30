export const APP_CONFIG = {
  name: 'Atelier',
  tagline: 'Espace collaboratif de projet étudiant',
  version: '0.1.0',
} as const;

export interface AvatarColorOption {
  id: string;
  label: string;
  hex: string;
}

export const AVATAR_COLORS: readonly AvatarColorOption[] = [
  { id: 'amber', label: 'Ambre', hex: '#B45309' },
  { id: 'teal', label: 'Sarcelle', hex: '#0F766E' },
  { id: 'cobalt', label: 'Cobalt', hex: '#1D4ED8' },
  { id: 'crimson', label: 'Carmin', hex: '#BE123C' },
  { id: 'sage', label: 'Sauge', hex: '#4D7C0F' },
  { id: 'plum', label: 'Prune', hex: '#6D28D9' },
  { id: 'terracotta', label: 'Terracotta', hex: '#C2410C' },
  { id: 'slate', label: 'Ardoise', hex: '#334155' },
] as const;

export const DEFAULT_AVATAR_COLOR = AVATAR_COLORS[1].hex;
