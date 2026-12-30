export interface PostItColorPreset {
  id: string;
  label: string;
  avatarHex: string;
  fill: string;
  stroke: string;
}

export const POST_IT_PALETTE: readonly PostItColorPreset[] = [
  { id: 'amber', label: 'Ambre', avatarHex: '#B45309', fill: '#FEF3C7', stroke: '#D97706' },
  { id: 'teal', label: 'Sarcelle', avatarHex: '#0F766E', fill: '#CCFBF1', stroke: '#0D9488' },
  { id: 'cobalt', label: 'Cobalt', avatarHex: '#1D4ED8', fill: '#DBEAFE', stroke: '#2563EB' },
  { id: 'crimson', label: 'Carmin', avatarHex: '#BE123C', fill: '#FFE4E6', stroke: '#E11D48' },
  { id: 'sage', label: 'Sauge', avatarHex: '#4D7C0F', fill: '#ECFCCB', stroke: '#65A30D' },
  { id: 'plum', label: 'Prune', avatarHex: '#6D28D9', fill: '#EDE9FE', stroke: '#7C3AED' },
  { id: 'terracotta', label: 'Terracotta', avatarHex: '#C2410C', fill: '#FFEDD5', stroke: '#EA580C' },
  { id: 'slate', label: 'Ardoise', avatarHex: '#334155', fill: '#F1F5F9', stroke: '#475569' },
] as const;

export function getPostItColorForAvatar(avatarColor?: string): PostItColorPreset {
  if (!avatarColor) return POST_IT_PALETTE[0];
  const normalized = avatarColor.trim().toLowerCase();
  return (
    POST_IT_PALETTE.find((preset) => preset.avatarHex.toLowerCase() === normalized) ??
    POST_IT_PALETTE[0]
  );
}
