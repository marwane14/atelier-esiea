import { Router } from 'express';
import { requireProjectMember } from '../auth/middleware';
import { buildProjectJournalMarkdown } from '../services/journalMarkdown';

type ProjectParams = { projectId: string };

const router = Router({ mergeParams: true });
router.use(requireProjectMember);

router.get<ProjectParams>('/export-md', (req, res) => {
  const result = buildProjectJournalMarkdown(req.params.projectId);
  if (!result) {
    res.status(404).json({ error: 'Projet introuvable.' });
    return;
  }

  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.send(result.markdown);
});

export default router;
