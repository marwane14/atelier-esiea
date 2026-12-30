import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { ChevronDown, FilePlus2, FileText, X } from 'lucide-react';
import {
  NOTE_TEMPLATES,
  type Folder,
  type Note,
  type NoteTemplateDefinition,
  type ProjectRealtimePayload,
} from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FolderTreeSidebar } from '../shared/FolderTreeSidebar';
import { CollaborativeMarkdownEditor } from './CollaborativeMarkdownEditor';

interface NotesTabProps {
  projectId: string;
  socket: Socket | null;
  connected: boolean;
  reconnectSeq?: number;
  onActiveNoteTitleChange?: (title: string | undefined) => void;
}

export function NotesTab({
  projectId,
  socket,
  connected,
  reconnectSeq = 0,
  onActiveNoteTitleChange,
}: NotesTabProps) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    const [foldersRes, notesRes] = await Promise.all([
      apiRequest<{ folders: Folder[] }>(`/api/projects/${projectId}/folders?scope=notes`),
      apiRequest<{ notes: Note[] }>(`/api/projects/${projectId}/notes`),
    ]);
    setFolders(foldersRes.folders);
    setNotes(notesRes.notes);
  }, [projectId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadData()
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  useEffect(() => {
    if (reconnectSeq > 0) {
      void loadData().catch(() => {});
    }
  }, [reconnectSeq, loadData]);

  // Sélection automatique de la première note disponible
  useEffect(() => {
    if (notes.length === 0) {
      setSelectedNoteId(null);
      return;
    }
    if (!selectedNoteId || !notes.some((n) => n.id === selectedNoteId)) {
      setSelectedNoteId(notes[0].id);
    }
  }, [notes, selectedNoteId]);

  // Rafraîchissement temps réel des dossiers et notes
  useEffect(() => {
    if (!socket) return;

    const handleRefresh = (payload: ProjectRealtimePayload) => {
      if (payload.projectId !== projectId) return;
      void loadData();
    };

    socket.on('folders:updated', handleRefresh);
    socket.on('notes:updated', handleRefresh);
    return () => {
      socket.off('folders:updated', handleRefresh);
      socket.off('notes:updated', handleRefresh);
    };
  }, [socket, projectId, loadData]);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? null,
    [notes, selectedNoteId]
  );

  const selectedFolder = useMemo(
    () => folders.find((f) => f.id === selectedFolderId) ?? null,
    [folders, selectedFolderId]
  );

  useEffect(() => {
    onActiveNoteTitleChange?.(selectedNote?.title);
    return () => onActiveNoteTitleChange?.(undefined);
  }, [selectedNote?.title, onActiveNoteTitleChange]);

  const handleCreateNote = async (
    templateId: NoteTemplateDefinition['id'],
    explicitFolderId?: string | null
  ) => {
    setCreating(true);
    try {
      const targetFolderId =
        explicitFolderId !== undefined
          ? explicitFolderId
          : (selectedFolderId ?? selectedNote?.folderId ?? null);
      const res = await apiRequest<{ note: Note }>(`/api/projects/${projectId}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          templateId,
          folderId: targetFolderId,
        }),
      });
      setNotes((prev) => [res.note, ...prev.filter((n) => n.id !== res.note.id)]);
      setSelectedFolderId(res.note.folderId);
      setSelectedNoteId(res.note.id);
    } finally {
      setCreating(false);
    }
  };

  const handleCreateFolder = async (name: string, parentId: string | null) => {
    const res = await apiRequest<{ folder: Folder }>(`/api/projects/${projectId}/folders`, {
      method: 'POST',
      body: JSON.stringify({ scope: 'notes', name, parentId }),
    });
    setFolders((prev) => [...prev, res.folder]);
  };

  const handleRenameFolder = async (folderId: string, name: string) => {
    const res = await apiRequest<{ folder: Folder }>(
      `/api/projects/${projectId}/folders/${folderId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }
    );
    setFolders((prev) => prev.map((f) => (f.id === folderId ? res.folder : f)));
  };

  const handleMoveFolder = async (folderId: string, parentId: string | null) => {
    const res = await apiRequest<{ folder: Folder }>(
      `/api/projects/${projectId}/folders/${folderId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ parentId }),
      }
    );
    setFolders((prev) => prev.map((f) => (f.id === folderId ? res.folder : f)));
  };

  const handleDeleteFolder = async (folderId: string) => {
    await apiRequest(`/api/projects/${projectId}/folders/${folderId}`, { method: 'DELETE' });
    if (selectedFolderId === folderId) {
      setSelectedFolderId(null);
    }
    await loadData();
  };

  const handleRenameNote = async (noteId: string, title: string) => {
    const res = await apiRequest<{ note: Note }>(`/api/projects/${projectId}/notes/${noteId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    setNotes((prev) => prev.map((n) => (n.id === noteId ? res.note : n)));
  };

  const handleMoveNote = async (noteId: string, folderId: string | null) => {
    const res = await apiRequest<{ note: Note }>(`/api/projects/${projectId}/notes/${noteId}`, {
      method: 'PATCH',
      body: JSON.stringify({ folderId }),
    });
    setNotes((prev) => prev.map((n) => (n.id === noteId ? res.note : n)));
  };

  const handleDeleteNote = async (noteId: string) => {
    await apiRequest(`/api/projects/${projectId}/notes/${noteId}`, { method: 'DELETE' });
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (selectedNoteId === noteId) {
      setSelectedNoteId(null);
    }
  };

  const sidebarItems = useMemo(
    () => notes.map((n) => ({ id: n.id, folderId: n.folderId, title: n.title })),
    [notes]
  );

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-line bg-surface text-sm text-ink-secondary">
        Chargement des notes…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch">
      {sidebarOpen && (
        <FolderTreeSidebar
          title="Dossiers & Notes"
          folders={folders}
          items={sidebarItems}
          selectedItemId={selectedNoteId}
          selectedFolderId={selectedFolderId}
          itemIcon={<FileText className="h-3.5 w-3.5" />}
          emptyLabel="Aucune note pour l'instant."
          searchPlaceholder="Filtrer notes & dossiers…"
          createItemLabel="Nouvelle note"
          itemTemplates={NOTE_TEMPLATES}
          className="w-full lg:h-[calc(100vh-11.5rem)] lg:w-72 lg:min-h-[600px]"
          headerActions={
            <div className="space-y-1.5">
              <div className="flex items-stretch">
                <Button
                  size="sm"
                  className="flex-1 justify-start rounded-r-none"
                  disabled={creating}
                  onClick={() => void handleCreateNote('blank')}
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  {creating ? 'Création…' : 'Nouvelle note'}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      disabled={creating}
                      aria-label="Choisir un modèle de note"
                      title="Créer depuis un modèle"
                      className="rounded-l-none border-l border-stone-700 px-2"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-72">
                    {NOTE_TEMPLATES.map((tpl) => (
                      <DropdownMenuItem
                        key={tpl.id}
                        className="flex flex-col items-start gap-0.5 py-2"
                        onSelect={() => void handleCreateNote(tpl.id)}
                      >
                        <span className="text-sm font-medium text-ink">{tpl.label}</span>
                        <span className="text-xs text-ink-muted">{tpl.description}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {selectedFolder && (
                <div className="flex items-center justify-between gap-1 rounded border border-line bg-canvas px-2 py-1 text-[11px] text-ink-secondary">
                  <span className="truncate">
                    Dossier : <strong className="font-medium text-ink">{selectedFolder.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedFolderId(null)}
                    title="Revenir à la racine"
                    aria-label="Effacer le dossier cible"
                    className="shrink-0 text-ink-muted hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          }
          onSelectItem={setSelectedNoteId}
          onSelectFolder={setSelectedFolderId}
          onQuickCreateItem={(folderId) => handleCreateNote('blank', folderId)}
          onCreateItemFromTemplate={(templateId, folderId) =>
            handleCreateNote(templateId as NoteTemplateDefinition['id'], folderId)
          }
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onMoveFolder={handleMoveFolder}
          onDeleteFolder={handleDeleteFolder}
          onRenameItem={handleRenameNote}
          onMoveItem={handleMoveNote}
          onDeleteItem={handleDeleteNote}
          onCollapse={() => setSidebarOpen(false)}
        />
      )}

      {selectedNote ? (
        <CollaborativeMarkdownEditor
          projectId={projectId}
          note={selectedNote}
          folders={folders}
          socket={socket}
          connected={connected}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onNoteMetaUpdated={(updated) => {
            setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
          }}
          onNoteDeleted={(deletedId) => {
            setNotes((prev) => prev.filter((n) => n.id !== deletedId));
            if (selectedNoteId === deletedId) {
              setSelectedNoteId(null);
            }
          }}
        />
      ) : (
        <Card className="flex-1">
          <CardContent className="flex min-h-[420px] flex-col items-center justify-center gap-5 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-subtle text-ink-secondary">
              <FileText className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-ink">
                Créez votre première note collaborative
              </h2>
              <p className="max-w-md text-sm text-ink-secondary">
                Choisissez un modèle prêt à l’emploi : l’édition en Markdown est synchronisée en
                direct entre tous les membres de l’équipe.
              </p>
            </div>
            <div className="grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
              {NOTE_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={creating}
                  onClick={() => void handleCreateNote(tpl.id)}
                  className="rounded-md border border-line bg-canvas p-3 text-left transition-colors hover:border-line-strong hover:bg-surface"
                >
                  <p className="text-sm font-medium text-ink">{tpl.label}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">{tpl.description}</p>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
