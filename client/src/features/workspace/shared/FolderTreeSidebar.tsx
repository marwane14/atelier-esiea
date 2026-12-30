import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Folder as FolderIcon,
  FolderInput,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Folder } from '@atelier/shared';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface TreeSidebarItem {
  id: string;
  folderId: string | null;
  title: string;
  subtitle?: string;
}

export interface TreeItemTemplateOption {
  id: string;
  label: string;
  description?: string;
}

interface FolderTreeSidebarProps {
  title: string;
  folders: Folder[];
  items: TreeSidebarItem[];
  selectedItemId: string | null;
  selectedFolderId?: string | null;
  itemIcon: React.ReactNode;
  emptyLabel: string;
  headerActions?: React.ReactNode;
  searchPlaceholder?: string;
  createItemLabel?: string;
  itemTemplates?: readonly TreeItemTemplateOption[];
  onSelectItem: (itemId: string) => void;
  onSelectFolder?: (folderId: string | null) => void;
  onQuickCreateItem?: (folderId: string | null) => Promise<void>;
  onCreateItemFromTemplate?: (templateId: string, folderId: string | null) => Promise<void>;
  onCreateFolder: (name: string, parentId: string | null) => Promise<void>;
  onRenameFolder: (folderId: string, name: string) => Promise<void>;
  onMoveFolder: (folderId: string, parentId: string | null) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onRenameItem: (itemId: string, title: string) => Promise<void>;
  onMoveItem: (itemId: string, folderId: string | null) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onCollapse?: () => void;
  className?: string;
}

type ModalState =
  | { kind: 'create-folder'; parentId: string | null }
  | { kind: 'rename-folder'; folder: Folder }
  | { kind: 'delete-folder'; folder: Folder }
  | { kind: 'rename-item'; item: TreeSidebarItem }
  | { kind: 'delete-item'; item: TreeSidebarItem }
  | null;

export function FolderTreeSidebar({
  title,
  folders,
  items,
  selectedItemId,
  selectedFolderId = null,
  itemIcon,
  emptyLabel,
  headerActions,
  searchPlaceholder = 'Rechercher…',
  createItemLabel = 'Nouvel élément',
  itemTemplates,
  onSelectItem,
  onSelectFolder,
  onQuickCreateItem,
  onCreateItemFromTemplate,
  onCreateFolder,
  onRenameFolder,
  onMoveFolder,
  onDeleteFolder,
  onRenameItem,
  onMoveItem,
  onDeleteItem,
  onCollapse,
  className,
}: FolderTreeSidebarProps) {
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(folders.map((f) => f.id)));
  const [hasInitializedExpansion, setHasInitializedExpansion] = useState(folders.length > 0);
  const [modal, setModal] = useState<ModalState>(null);
  const [nameInput, setNameInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [quickCreatingFolderId, setQuickCreatingFolderId] = useState<string | null>(null);

  // Renommage inline d'une page/note
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const cancelInlineEditRef = useRef(false);

  // Déplier automatiquement les dossiers racine lors du premier chargement
  if (!hasInitializedExpansion && folders.length > 0) {
    setHasInitializedExpansion(true);
    setExpandedIds(new Set(folders.filter((f) => f.parentId === null).map((f) => f.id)));
  }

  const normalizedQuery = search.trim().toLowerCase();

  const { childrenByParent, itemsByFolder, folderById } = useMemo(() => {
    const childMap = new Map<string | null, Folder[]>();
    const byId = new Map<string, Folder>();

    for (const folder of folders) {
      byId.set(folder.id, folder);
      const key = folder.parentId ?? null;
      const list = childMap.get(key) ?? [];
      list.push(folder);
      childMap.set(key, list);
    }

    for (const list of childMap.values()) {
      list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'fr'));
    }

    const itemMap = new Map<string | null, TreeSidebarItem[]>();
    for (const item of items) {
      const key = item.folderId && byId.has(item.folderId) ? item.folderId : null;
      const list = itemMap.get(key) ?? [];
      list.push(item);
      itemMap.set(key, list);
    }

    return { childrenByParent: childMap, itemsByFolder: itemMap, folderById: byId };
  }, [folders, items]);

  // Comptage récursif d'éléments par dossier (sans filtre)
  const totalCountByFolder = useMemo(() => {
    const cache = new Map<string, number>();
    const countFolder = (folderId: string): number => {
      if (cache.has(folderId)) return cache.get(folderId)!;
      let count = (itemsByFolder.get(folderId) ?? []).length;
      for (const child of childrenByParent.get(folderId) ?? []) {
        count += countFolder(child.id);
      }
      cache.set(folderId, count);
      return count;
    };
    for (const folder of folders) {
      countFolder(folder.id);
    }
    return cache;
  }, [folders, childrenByParent, itemsByFolder]);

  // Chemin lisible de chaque dossier pour les menus "Déplacer vers"
  const folderOptions = useMemo(() => {
    const result: Array<{ id: string; label: string }> = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const folder of childrenByParent.get(parentId) ?? []) {
        const prefix = depth > 0 ? `${'— '.repeat(depth)}` : '';
        result.push({ id: folder.id, label: `${prefix}${folder.name}` });
        walk(folder.id, depth + 1);
      }
    };
    walk(null, 0);
    return result;
  }, [childrenByParent]);

  const getDescendantIds = (rootId: string): Set<string> => {
    const set = new Set<string>([rootId]);
    const stack = [rootId];
    while (stack.length > 0) {
      const id = stack.pop()!;
      for (const child of childrenByParent.get(id) ?? []) {
        if (!set.has(child.id)) {
          set.add(child.id);
          stack.push(child.id);
        }
      }
    }
    return set;
  };

  // Visibilité lors d'une recherche active
  const { visibleFolders, visibleItems } = useMemo(() => {
    if (!normalizedQuery) {
      return { visibleFolders: null, visibleItems: null };
    }

    const vFolders = new Set<string>();
    const vItems = new Set<string>();

    const markAncestors = (folderId: string | null) => {
      let current = folderId;
      while (current) {
        if (vFolders.has(current)) break;
        vFolders.add(current);
        current = folderById.get(current)?.parentId ?? null;
      }
    };

    for (const folder of folders) {
      if (folder.name.toLowerCase().includes(normalizedQuery)) {
        markAncestors(folder.id);
      }
    }

    for (const item of items) {
      if (item.title.toLowerCase().includes(normalizedQuery)) {
        vItems.add(item.id);
        markAncestors(item.folderId);
      }
    }

    return { visibleFolders: vFolders, visibleItems: vItems };
  }, [normalizedQuery, folders, items, folderById]);

  const toggleFolder = (folderId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const expandFolder = (folderId: string) => {
    setExpandedIds((prev) => {
      if (prev.has(folderId)) return prev;
      const next = new Set(prev);
      next.add(folderId);
      return next;
    });
  };

  const handleQuickCreateInFolder = async (folderId: string) => {
    if (!onQuickCreateItem || quickCreatingFolderId) return;
    setQuickCreatingFolderId(folderId);
    try {
      onSelectFolder?.(folderId);
      expandFolder(folderId);
      await onQuickCreateItem(folderId);
    } finally {
      setQuickCreatingFolderId(null);
    }
  };

  const handleCreateTemplateInFolder = async (templateId: string, folderId: string) => {
    if (!onCreateItemFromTemplate || quickCreatingFolderId) return;
    setQuickCreatingFolderId(folderId);
    try {
      onSelectFolder?.(folderId);
      expandFolder(folderId);
      await onCreateItemFromTemplate(templateId, folderId);
    } finally {
      setQuickCreatingFolderId(null);
    }
  };

  const startInlineRename = (item: TreeSidebarItem) => {
    cancelInlineEditRef.current = false;
    setEditingItemId(item.id);
    setEditingTitle(item.title);
  };

  const commitInlineRename = async (item: TreeSidebarItem) => {
    if (cancelInlineEditRef.current) {
      cancelInlineEditRef.current = false;
      return;
    }
    const trimmed = editingTitle.trim();
    setEditingItemId(null);
    if (!trimmed || trimmed === item.title) return;
    try {
      await onRenameItem(item.id, trimmed);
    } catch {
      // Erreur gérée silencieusement ; le titre précédent reste affiché
    }
  };

  const openModal = (next: ModalState) => {
    setModalError(null);
    if (next?.kind === 'create-folder') {
      setNameInput('');
    } else if (next?.kind === 'rename-folder') {
      setNameInput(next.folder.name);
    } else if (next?.kind === 'rename-item') {
      setNameInput(next.item.title);
    }
    setModal(next);
  };

  const handleModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    setSubmitting(true);
    setModalError(null);

    try {
      if (modal.kind === 'create-folder') {
        const trimmed = nameInput.trim();
        if (!trimmed) {
          setModalError('Le nom du dossier est requis.');
          return;
        }
        await onCreateFolder(trimmed, modal.parentId);
        if (modal.parentId) {
          expandFolder(modal.parentId);
        }
      } else if (modal.kind === 'rename-folder') {
        const trimmed = nameInput.trim();
        if (!trimmed) {
          setModalError('Le nom du dossier est requis.');
          return;
        }
        await onRenameFolder(modal.folder.id, trimmed);
      } else if (modal.kind === 'delete-folder') {
        await onDeleteFolder(modal.folder.id);
      } else if (modal.kind === 'rename-item') {
        const trimmed = nameInput.trim();
        if (!trimmed) {
          setModalError('Le titre est requis.');
          return;
        }
        await onRenameItem(modal.item.id, trimmed);
      } else if (modal.kind === 'delete-item') {
        await onDeleteItem(modal.item.id);
      }
      setModal(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Action impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderItem = (item: TreeSidebarItem, depth: number) => {
    if (visibleItems && !visibleItems.has(item.id)) return null;
    const isSelected = selectedItemId === item.id;
    const isEditing = editingItemId === item.id;

    return (
      <div
        key={item.id}
        className={cn(
          'group flex items-center gap-0.5 rounded-md pr-1 text-sm transition-colors',
          isSelected
            ? 'bg-stone-200/75 font-medium text-ink'
            : 'text-ink-secondary hover:bg-subtle hover:text-ink'
        )}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        {isEditing ? (
          <div className="flex min-w-0 flex-1 items-center gap-2 py-1 pr-1">
            <span className="shrink-0 text-ink-muted">{itemIcon}</span>
            <input
              autoFocus
              value={editingTitle}
              onChange={(e) => setEditingTitle(e.target.value)}
              onBlur={() => void commitInlineRename(item)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void commitInlineRename(item);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelInlineEditRef.current = true;
                  setEditingItemId(null);
                }
              }}
              maxLength={160}
              aria-label="Nouveau titre"
              className="h-6 min-w-0 flex-1 rounded border border-stone-400 bg-surface px-1.5 text-sm font-normal text-ink focus:outline-none focus:ring-1 focus:ring-stone-300"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onSelectFolder?.(item.folderId);
              onSelectItem(item.id);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startInlineRename(item);
            }}
            title={`${item.title} (double-clic pour renommer)`}
            className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
          >
            <span className="shrink-0 text-ink-muted">{itemIcon}</span>
            <span className="truncate">{item.title}</span>
          </button>
        )}

        {!isEditing && (
          <div
            className={cn(
              'flex shrink-0 items-center transition-opacity',
              isSelected
                ? 'opacity-100'
                : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100'
            )}
          >
            <button
              type="button"
              onClick={() => startInlineRename(item)}
              title="Renommer"
              aria-label={`Renommer ${item.title}`}
              className="flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-stone-200/80 hover:text-ink"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => openModal({ kind: 'delete-item', item })}
              title="Supprimer"
              aria-label={`Supprimer ${item.title}`}
              className="flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-red-50 hover:text-red-700"
            >
              <Trash2 className="h-3 w-3" />
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Plus d'actions pour ${item.title}`}
                  title="Déplacer ou plus d'actions"
                  className="flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-stone-200/80 hover:text-ink"
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onSelect={() => openModal({ kind: 'rename-item', item })}>
                  <Pencil className="h-3.5 w-3.5 text-ink-secondary" />
                  Renommer
                </DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-2 text-sm text-ink outline-none focus:bg-subtle">
                    <FolderInput className="h-3.5 w-3.5 text-ink-secondary" />
                    Déplacer vers…
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="z-50 max-h-60 min-w-[180px] overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-sm">
                    <DropdownMenuItem
                      disabled={item.folderId === null}
                      onSelect={() => void onMoveItem(item.id, null)}
                    >
                      Racine (sans dossier)
                    </DropdownMenuItem>
                    {folderOptions.length > 0 && <DropdownMenuSeparator />}
                    {folderOptions.map((opt) => (
                      <DropdownMenuItem
                        key={opt.id}
                        disabled={item.folderId === opt.id}
                        onSelect={() => void onMoveItem(item.id, opt.id)}
                      >
                        <span className="truncate">{opt.label}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-red-700 focus:bg-red-50 focus:text-red-800"
                  onSelect={() => openModal({ kind: 'delete-item', item })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Supprimer
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    );
  };

  const renderFolder = (folder: Folder, depth: number) => {
    if (visibleFolders && !visibleFolders.has(folder.id)) return null;
    const isExpanded = Boolean(normalizedQuery) || expandedIds.has(folder.id);
    const isFolderSelected = selectedFolderId === folder.id;
    const childFolders = childrenByParent.get(folder.id) ?? [];
    const folderItems = itemsByFolder.get(folder.id) ?? [];
    const totalCount = totalCountByFolder.get(folder.id) ?? 0;
    const excludedIds = getDescendantIds(folder.id);
    const isCreatingHere = quickCreatingFolderId === folder.id;

    return (
      <div key={folder.id}>
        <div
          className={cn(
            'group flex items-center gap-0.5 rounded-md pr-1 text-sm transition-colors',
            isFolderSelected ? 'bg-stone-100 text-ink' : 'text-ink hover:bg-subtle'
          )}
          style={{ paddingLeft: `${depth * 14 + 2}px` }}
        >
          {/* Bouton flèche DÉDIÉ : seul élément qui ouvre ou ferme le dossier */}
          <button
            type="button"
            onClick={() => toggleFolder(folder.id)}
            aria-label={isExpanded ? `Replier ${folder.name}` : `Déplier ${folder.name}`}
            aria-expanded={isExpanded}
            title={isExpanded ? 'Replier le dossier' : 'Déplier le dossier'}
            className="flex h-7 w-6 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-stone-200/80 hover:text-ink"
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>

          {/* Clic sur le nom / icône : sélectionne le dossier et ouvre son menu de modification */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                onClick={() => onSelectFolder?.(folder.id)}
                title={`${folder.name} — cliquer pour ajouter ou modifier`}
                className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 pr-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-stone-300"
              >
                {isExpanded ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                ) : (
                  <FolderIcon className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                )}
                <span className="truncate font-medium text-ink">{folder.name}</span>
                <span className="ml-auto shrink-0 text-[11px] tabular-nums text-ink-muted">
                  {totalCount}
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              {onQuickCreateItem && (
                <DropdownMenuItem
                  onSelect={() => void handleQuickCreateInFolder(folder.id)}
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-ink-secondary" />
                  {createItemLabel} ici
                </DropdownMenuItem>
              )}

              {itemTemplates && itemTemplates.length > 0 && onCreateItemFromTemplate && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-2 text-sm text-ink outline-none focus:bg-subtle">
                    <Plus className="h-3.5 w-3.5 text-ink-secondary" />
                    Depuis un modèle…
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="z-50 w-64 rounded-md border border-line bg-surface p-1 shadow-sm">
                    {itemTemplates.map((tpl) => (
                      <DropdownMenuItem
                        key={tpl.id}
                        className="flex flex-col items-start gap-0.5 py-2"
                        onSelect={() => void handleCreateTemplateInFolder(tpl.id, folder.id)}
                      >
                        <span className="text-sm font-medium text-ink">{tpl.label}</span>
                        {tpl.description && (
                          <span className="text-xs text-ink-muted">{tpl.description}</span>
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}

              {(onQuickCreateItem || (itemTemplates && itemTemplates.length > 0)) && (
                <DropdownMenuSeparator />
              )}

              <DropdownMenuItem
                onSelect={() => openModal({ kind: 'create-folder', parentId: folder.id })}
              >
                <FolderPlus className="h-3.5 w-3.5 text-ink-secondary" />
                Nouveau sous-dossier
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openModal({ kind: 'rename-folder', folder })}>
                <Pencil className="h-3.5 w-3.5 text-ink-secondary" />
                Renommer le dossier
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-2 text-sm text-ink outline-none focus:bg-subtle">
                  <FolderInput className="h-3.5 w-3.5 text-ink-secondary" />
                  Déplacer vers…
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="z-50 max-h-60 min-w-[180px] overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-sm">
                  <DropdownMenuItem
                    disabled={folder.parentId === null}
                    onSelect={() => void onMoveFolder(folder.id, null)}
                  >
                    Racine
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {folderOptions
                    .filter((opt) => !excludedIds.has(opt.id))
                    .map((opt) => (
                      <DropdownMenuItem
                        key={opt.id}
                        disabled={folder.parentId === opt.id}
                        onSelect={() => void onMoveFolder(folder.id, opt.id)}
                      >
                        <span className="truncate">{opt.label}</span>
                      </DropdownMenuItem>
                    ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-red-700 focus:bg-red-50 focus:text-red-800"
                onSelect={() => openModal({ kind: 'delete-folder', folder })}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Supprimer le dossier
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Bouton + rapide directement sur le dossier */}
          {onQuickCreateItem && (
            <button
              type="button"
              disabled={isCreatingHere}
              onClick={() => void handleQuickCreateInFolder(folder.id)}
              title={`${createItemLabel} dans « ${folder.name} »`}
              aria-label={`${createItemLabel} dans ${folder.name}`}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-stone-200/80 hover:text-ink disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {isExpanded && (
          <div className="space-y-0.5">
            {childFolders.map((child) => renderFolder(child, depth + 1))}
            {folderItems.map((item) => renderItem(item, depth + 1))}
            {!normalizedQuery && childFolders.length === 0 && folderItems.length === 0 && (
              onQuickCreateItem ? (
                <button
                  type="button"
                  onClick={() => void handleQuickCreateInFolder(folder.id)}
                  disabled={isCreatingHere}
                  className="flex w-full items-center gap-1.5 rounded py-1 text-left text-xs text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
                  style={{ paddingLeft: `${(depth + 1) * 14 + 12}px` }}
                >
                  <Plus className="h-3 w-3 shrink-0" />
                  <span>Ajouter ici</span>
                </button>
              ) : (
                <p
                  className="py-1 text-xs italic text-ink-muted"
                  style={{ paddingLeft: `${(depth + 1) * 14 + 12}px` }}
                >
                  Dossier vide
                </p>
              )
            )}
          </div>
        )}
      </div>
    );
  };

  const rootFolders = childrenByParent.get(null) ?? [];
  const rootItems = itemsByFolder.get(null) ?? [];
  const hasVisibleMatches =
    !normalizedQuery ||
    (visibleFolders !== null && visibleFolders.size > 0) ||
    (visibleItems !== null && visibleItems.size > 0);

  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col rounded-lg border border-line bg-surface shadow-xs',
        className
      )}
    >
      {/* En-tête */}
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <span className="truncate text-xs font-semibold uppercase tracking-wide text-ink-secondary">
          {title}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            title="Nouveau dossier"
            aria-label="Nouveau dossier"
            onClick={() => openModal({ kind: 'create-folder', parentId: null })}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </Button>
          {onCollapse && (
            <Button
              variant="ghost"
              size="icon-sm"
              title="Masquer le panneau"
              aria-label="Masquer le panneau"
              onClick={onCollapse}
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Actions principales (ex: + Nouvelle note / + Nouveau tableau) */}
      {headerActions && <div className="border-b border-line p-2.5">{headerActions}</div>}

      {/* Filtre rapide */}
      <div className="border-b border-line px-2.5 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-8 w-full rounded-md border border-line bg-canvas pl-8 pr-7 text-xs text-ink placeholder:text-ink-muted focus:border-line-strong focus:bg-surface focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Effacer la recherche"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Arborescence */}
      <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {!hasVisibleMatches ? (
          <p className="px-2 py-6 text-center text-xs text-ink-muted">
            Aucun résultat pour « {search} ».
          </p>
        ) : (
          <>
            {rootFolders.map((folder) => renderFolder(folder, 0))}

            {rootItems.length > 0 && (
              <div
                className={cn(
                  'space-y-0.5',
                  rootFolders.length > 0 && 'mt-2 border-t border-line pt-2'
                )}
              >
                {rootItems.map((item) => renderItem(item, 0))}
              </div>
            )}

            {rootFolders.length === 0 && rootItems.length === 0 && (
              <p className="px-2 py-6 text-center text-xs text-ink-muted">{emptyLabel}</p>
            )}
          </>
        )}
      </div>

      {/* Astuce discrète */}
      <div className="border-t border-line bg-canvas/60 px-3 py-1.5 text-[10px] text-ink-muted">
        Flèche : ouvrir/fermer · Clic dossier : actions · Double-clic page : renommer
      </div>

      {/* Modales création / renommage / suppression */}
      <Dialog open={modal !== null} onOpenChange={(open) => !open && setModal(null)}>
        <DialogContent className="max-w-md">
          {modal?.kind === 'create-folder' && (
            <form onSubmit={handleModalSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>
                  {modal.parentId ? 'Nouveau sous-dossier' : 'Nouveau dossier'}
                </DialogTitle>
                <DialogDescription>
                  Organisez vos documents avec une arborescence claire.
                </DialogDescription>
              </DialogHeader>
              <Input
                autoFocus
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Ex. 06 - Synthèse"
                maxLength={120}
              />
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setModal(null)}>
                  Annuler
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Création…' : 'Créer'}
                </Button>
              </DialogFooter>
            </form>
          )}

          {modal?.kind === 'rename-folder' && (
            <form onSubmit={handleModalSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Renommer le dossier</DialogTitle>
                <DialogDescription>
                  Saisissez le nouveau nom pour « {modal.folder.name} ».
                </DialogDescription>
              </DialogHeader>
              <Input
                autoFocus
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                maxLength={120}
              />
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setModal(null)}>
                  Annuler
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Enregistrement…' : 'Enregistrer'}
                </Button>
              </DialogFooter>
            </form>
          )}

          {modal?.kind === 'delete-folder' && (
            <form onSubmit={handleModalSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Supprimer le dossier « {modal.folder.name} » ?</DialogTitle>
                <DialogDescription>
                  Les sous-dossiers éventuels seront supprimés. Les fichiers contenus ne sont pas
                  perdus : ils seront replacés automatiquement à la racine.
                </DialogDescription>
              </DialogHeader>
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setModal(null)}>
                  Annuler
                </Button>
                <Button type="submit" variant="destructive" disabled={submitting}>
                  {submitting ? 'Suppression…' : 'Supprimer'}
                </Button>
              </DialogFooter>
            </form>
          )}

          {modal?.kind === 'rename-item' && (
            <form onSubmit={handleModalSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Renommer</DialogTitle>
                <DialogDescription>
                  Saisissez le nouveau titre pour « {modal.item.title} ».
                </DialogDescription>
              </DialogHeader>
              <Input
                autoFocus
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                maxLength={160}
              />
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setModal(null)}>
                  Annuler
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Enregistrement…' : 'Enregistrer'}
                </Button>
              </DialogFooter>
            </form>
          )}

          {modal?.kind === 'delete-item' && (
            <form onSubmit={handleModalSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Supprimer « {modal.item.title} » ?</DialogTitle>
                <DialogDescription>
                  Cette action est définitive pour tous les membres du projet.
                </DialogDescription>
              </DialogHeader>
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setModal(null)}>
                  Annuler
                </Button>
                <Button type="submit" variant="destructive" disabled={submitting}>
                  {submitting ? 'Suppression…' : 'Supprimer'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </aside>
  );
}
