import type { LinkCategory } from './types';

export const LINK_CATEGORY_LABELS: Record<LinkCategory, string> = {
  figma: 'Figma',
  figjam: 'FigJam',
  drive: 'Google Drive',
  github: 'GitHub',
  other: 'Autre lien',
};

const DRIVE_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
  'sheets.google.com',
  'slides.google.com',
  'forms.google.com',
]);

/**
 * Détecte automatiquement la catégorie d'un lien externe à partir de son URL.
 */
export function detectLinkCategory(rawUrl: string): LinkCategory {
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'other';

  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();

    if (host === 'figma.com' || host.endsWith('.figma.com')) {
      if (
        pathname.startsWith('/board/') ||
        pathname.startsWith('/jam/') ||
        pathname.includes('figjam') ||
        host.includes('figjam')
      ) {
        return 'figjam';
      }
      return 'figma';
    }

    if (DRIVE_HOSTS.has(host)) {
      return 'drive';
    }

    if (host === 'github.com' || host === 'gist.github.com') {
      return 'github';
    }

    return 'other';
  } catch {
    return 'other';
  }
}
