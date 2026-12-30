import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { detectLinkCategory, type LinkCategory, type PinnedLink } from '@atelier/shared';
import { db } from '../db';
import { requireProjectMember } from '../auth/middleware';
import { emitProjectEvent } from '../realtime';

type ProjectParams = { projectId: string };
type LinkParams = { projectId: string; linkId: string };

const router = Router({ mergeParams: true });
router.use(requireProjectMember);

const linkCategoryEnum = z.enum(['figma', 'figjam', 'drive', 'github', 'other', 'auto']);

const createLinkSchema = z.object({
  title: z.string().trim().min(1, 'Le titre est requis.').max(120),
  url: z.string().trim().min(3, "L'URL est requise.").max(2000),
  category: linkCategoryEnum.optional(),
});

const updateLinkSchema = z.object({
  title: z.string().trim().min(1, 'Le titre est requis.').max(120).optional(),
  url: z.string().trim().min(3, "L'URL est requise.").max(2000).optional(),
  category: linkCategoryEnum.optional(),
  position: z.number().int().min(0).optional(),
});

interface PinnedLinkRow {
  id: string;
  project_id: string;
  title: string;
  url: string;
  category: LinkCategory;
  position: number;
}

function mapLinkRow(row: PinnedLinkRow): PinnedLink {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    url: row.url,
    category: row.category,
    position: row.position,
  };
}

function normalizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

router.get<ProjectParams>('/', (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, project_id, title, url, category, position
       FROM pinned_links
       WHERE project_id = ?
       ORDER BY position ASC, title ASC`
    )
    .all(req.params.projectId) as unknown as PinnedLinkRow[];

  res.json({ links: rows.map(mapLinkRow) });
});

router.post<ProjectParams>('/', (req, res) => {
  const parsed = createLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const normalizedUrl = normalizeExternalUrl(parsed.data.url);
  if (!normalizedUrl) {
    res.status(400).json({ error: 'URL invalide. Utilisez un lien http:// ou https:// valide.' });
    return;
  }

  const category: LinkCategory =
    !parsed.data.category || parsed.data.category === 'auto'
      ? detectLinkCategory(normalizedUrl)
      : parsed.data.category;

  const maxRow = db
    .prepare('SELECT COALESCE(MAX(position), -1) AS max_pos FROM pinned_links WHERE project_id = ?')
    .get(req.params.projectId) as { max_pos: number };
  const nextPosition = Number(maxRow.max_pos) + 1;

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO pinned_links (id, project_id, title, url, category, position)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, req.params.projectId, parsed.data.title, normalizedUrl, category, nextPosition);

  const link: PinnedLink = {
    id,
    projectId: req.params.projectId,
    title: parsed.data.title,
    url: normalizedUrl,
    category,
    position: nextPosition,
  };

  emitProjectEvent(req.params.projectId, 'links:updated', {
    actorUserId: req.user!.id,
    reason: 'created',
  });

  res.status(201).json({ link });
});

router.patch<LinkParams>('/:linkId', (req, res) => {
  const parsed = updateLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Données invalides.' });
    return;
  }

  const current = db
    .prepare(
      `SELECT id, project_id, title, url, category, position
       FROM pinned_links
       WHERE id = ? AND project_id = ?`
    )
    .get(req.params.linkId, req.params.projectId) as PinnedLinkRow | undefined;

  if (!current) {
    res.status(404).json({ error: 'Lien introuvable.' });
    return;
  }

  let nextUrl = current.url;
  if (parsed.data.url !== undefined) {
    const normalized = normalizeExternalUrl(parsed.data.url);
    if (!normalized) {
      res.status(400).json({ error: 'URL invalide. Utilisez un lien http:// ou https:// valide.' });
      return;
    }
    nextUrl = normalized;
  }

  const nextCategory: LinkCategory =
    parsed.data.category === 'auto'
      ? detectLinkCategory(nextUrl)
      : parsed.data.category ?? current.category;

  const nextTitle = parsed.data.title ?? current.title;
  const nextPosition = parsed.data.position ?? current.position;

  db.prepare(
    `UPDATE pinned_links
     SET title = ?, url = ?, category = ?, position = ?
     WHERE id = ? AND project_id = ?`
  ).run(nextTitle, nextUrl, nextCategory, nextPosition, req.params.linkId, req.params.projectId);

  const link: PinnedLink = {
    id: current.id,
    projectId: current.project_id,
    title: nextTitle,
    url: nextUrl,
    category: nextCategory,
    position: nextPosition,
  };

  emitProjectEvent(req.params.projectId, 'links:updated', {
    actorUserId: req.user!.id,
    reason: 'updated',
  });

  res.json({ link });
});

router.delete<LinkParams>('/:linkId', (req, res) => {
  const result = db
    .prepare('DELETE FROM pinned_links WHERE id = ? AND project_id = ?')
    .run(req.params.linkId, req.params.projectId);

  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Lien introuvable.' });
    return;
  }

  emitProjectEvent(req.params.projectId, 'links:updated', {
    actorUserId: req.user!.id,
    reason: 'deleted',
  });

  res.json({ ok: true });
});

export default router;
