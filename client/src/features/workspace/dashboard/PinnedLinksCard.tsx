import React, { useState } from 'react';
import {
  ExternalLink,
  Figma,
  FolderOpen,
  Github,
  Globe,
  LayoutGrid,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  LINK_CATEGORY_LABELS,
  detectLinkCategory,
  type LinkCategory,
  type PinnedLink,
} from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { getDomainFromUrl } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const CATEGORY_META: Record<
  LinkCategory,
  { icon: typeof Globe; badgeClass: string; iconBg: string }
> = {
  figma: {
    icon: Figma,
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
    iconBg: 'bg-rose-50 text-rose-700 border-rose-200/80',
  },
  figjam: {
    icon: LayoutGrid,
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    iconBg: 'bg-amber-50 text-amber-700 border-amber-200/80',
  },
  drive: {
    icon: FolderOpen,
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
    iconBg: 'bg-sky-50 text-sky-700 border-sky-200/80',
  },
  github: {
    icon: Github,
    badgeClass: 'border-stone-300 bg-stone-100 text-stone-800',
    iconBg: 'bg-stone-100 text-stone-800 border-stone-200',
  },
  other: {
    icon: Globe,
    badgeClass: 'border-line bg-subtle text-ink-secondary',
    iconBg: 'bg-subtle text-ink-secondary border-line',
  },
};

interface PinnedLinksCardProps {
  projectId: string;
  links: PinnedLink[];
  onLinksChanged: (links: PinnedLink[]) => void;
}

export function PinnedLinksCard({ projectId, links, onLinksChanged }: PinnedLinksCardProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<PinnedLink | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [categoryChoice, setCategoryChoice] = useState<LinkCategory | 'auto'>('auto');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detectedCategory = detectLinkCategory(url);
  const effectiveCategory = categoryChoice === 'auto' ? detectedCategory : categoryChoice;

  const openCreate = () => {
    setEditingLink(null);
    setTitle('');
    setUrl('');
    setCategoryChoice('auto');
    setError(null);
    setDialogOpen(true);
  };

  const openEdit = (link: PinnedLink) => {
    setEditingLink(link);
    setTitle(link.title);
    setUrl(link.url);
    setCategoryChoice(link.category);
    setError(null);
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (editingLink) {
        const res = await apiRequest<{ link: PinnedLink }>(
          `/api/projects/${projectId}/links/${editingLink.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              title: title.trim(),
              url: url.trim(),
              category: categoryChoice,
            }),
          }
        );
        onLinksChanged(links.map((item) => (item.id === res.link.id ? res.link : item)));
      } else {
        const res = await apiRequest<{ link: PinnedLink }>(`/api/projects/${projectId}/links`, {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            url: url.trim(),
            category: categoryChoice,
          }),
        });
        onLinksChanged([...links, res.link]);
      }
      setDialogOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'enregistrer le lien.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (link: PinnedLink) => {
    if (!window.confirm(`Supprimer le lien « ${link.title} » ?`)) return;
    try {
      await apiRequest(`/api/projects/${projectId}/links/${link.id}`, { method: 'DELETE' });
      onLinksChanged(links.filter((item) => item.id !== link.id));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
    }
  };

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Liens externes épinglés</CardTitle>
            <CardDescription>
              Centralisez les accès rapides vers Figma, FigJam, Google Drive, GitHub ou toute autre
              ressource.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Ajouter un lien
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {links.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-line bg-canvas px-4 py-8 text-center">
            <Globe className="h-6 w-6 text-ink-muted" />
            <p className="mt-2 text-sm font-medium text-ink">Aucun lien épinglé pour l’instant</p>
            <p className="mt-1 max-w-md text-xs text-ink-secondary">
              Ajoutez votre fichier Figma, votre board FigJam, votre dossier Drive ou votre dépôt
              GitHub pour y accéder en un clic.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              Ajouter le premier lien
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {links.map((link) => {
              const meta = CATEGORY_META[link.category];
              const Icon = meta.icon;
              return (
                <div
                  key={link.id}
                  className="group flex flex-col justify-between rounded-md border border-line bg-surface p-3.5 transition-colors hover:border-line-strong"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${meta.iconBg}`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-full items-center gap-1 text-sm font-medium text-ink hover:underline"
                        >
                          <span className="truncate">{link.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-ink-muted" />
                        </a>
                        <p className="truncate text-xs text-ink-muted">
                          {getDomainFromUrl(link.url)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5">
                    <Badge className={meta.badgeClass}>{LINK_CATEGORY_LABELS[link.category]}</Badge>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7 text-ink-muted hover:text-ink"
                        onClick={() => openEdit(link)}
                        aria-label={`Modifier ${link.title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7 text-ink-muted hover:bg-red-50 hover:text-red-700"
                        onClick={() => void handleDelete(link)}
                        aria-label={`Supprimer ${link.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingLink ? 'Modifier le lien' : 'Ajouter un lien externe'}</DialogTitle>
            <DialogDescription>
              La catégorie est détectée automatiquement depuis l’URL (modifiable si besoin).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="link-url" className="text-xs font-medium text-ink">
                URL
              </label>
              <Input
                id="link-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.figma.com/design/..."
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="link-title" className="text-xs font-medium text-ink">
                Titre affiché
              </label>
              <Input
                id="link-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex. Prototype interactif v1"
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="link-category" className="text-xs font-medium text-ink">
                  Catégorie
                </label>
                {url.trim() && categoryChoice === 'auto' && (
                  <span className="text-[11px] text-ink-muted">
                    Détectée : {LINK_CATEGORY_LABELS[detectedCategory]}
                  </span>
                )}
              </div>
              <select
                id="link-category"
                value={categoryChoice}
                onChange={(e) => setCategoryChoice(e.target.value as LinkCategory | 'auto')}
                className="flex h-9 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink focus-visible:border-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-200"
              >
                <option value="auto">
                  Automatique ({LINK_CATEGORY_LABELS[effectiveCategory]})
                </option>
                <option value="figma">Figma</option>
                <option value="figjam">FigJam</option>
                <option value="drive">Google Drive</option>
                <option value="github">GitHub</option>
                <option value="other">Autre lien</option>
              </select>
            </div>

            {error && (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Enregistrement…' : editingLink ? 'Enregistrer' : 'Ajouter'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
