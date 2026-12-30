import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { PenTool, Plus } from 'lucide-react';
import type {
  Folder,
  ProjectRealtimePayload,
  User,
  Whiteboard,
  WhiteboardSummary,
} from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FolderTreeSidebar } from '../shared/FolderTreeSidebar';
import { CollaborativeWhiteboard } from './CollaborativeWhiteboard';

interface BoardsTabProps {
  projectId: string;
  socket: Socket | null;
  connected: boolean;
  reconnectSeq?: number;
  currentUser: User;
  onActiveBoardTitleChange?: (title: string | undefined) => void;
}

export function BoardsTab({
  projectId,
  socket,
  connected,
  reconnectSeq = 0,
  currentUser,
  onActiveBoardTitleChange,
}: BoardsTabProps) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [boards, setBoards] = useState<WhiteboardSummary[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    const [foldersRes, boardsRes] = await Promise.all([
      apiRequest<{ folders: Folder[] }>(`/api/projects/${projectId}/folders?scope=boards`),
      apiRequest<{ boards: WhiteboardSummary[] }>(`/api/projects/${projectId}/boards`),
    ]);
    setFolders(foldersRes.folders);
    setBoards(boardsRes.boards);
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

  useEffect(() => {
    if (boards.length === 0) {
      setSelectedBoardId(null);
      return;
    }
    if (!selectedBoardId || !boards.some((b) => b.id === selectedBoardId)) {
      setSelectedBoardId(boards[0].id);
    }
  }, [boards, selectedBoardId]);

  useEffect(() => {
    if (!socket) return;

    const handleRefresh = (payload: ProjectRealtimePayload) => {
      if (payload.projectId !== projectId) return;
      void loadData();
    };

    socket.on('folders:updated', handleRefresh);
    socket.on('boards:updated', handleRefresh);
    return () => {
      socket.off('folders:updated', handleRefresh);
      socket.off('boards:updated', handleRefresh);
    };
  }, [socket, projectId, loadData]);

  const selectedBoard = useMemo(
    () => boards.find((b) => b.id === selectedBoardId) ?? null,
    [boards, selectedBoardId]
  );

  useEffect(() => {
    onActiveBoardTitleChange?.(selectedBoard?.title);
    return () => onActiveBoardTitleChange?.(undefined);
  }, [selectedBoard?.title, onActiveBoardTitleChange]);

  const handleCreateBoard = async (explicitFolderId?: string | null) => {
    setCreating(true);
    try {
      const targetFolderId =
        explicitFolderId !== undefined
          ? explicitFolderId
          : (selectedFolderId ?? selectedBoard?.folderId ?? null);
      const res = await apiRequest<{ board: Whiteboard }>(`/api/projects/${projectId}/boards`, {
        method: 'POST',
        body: JSON.stringify({
          title: `Tableau blanc ${boards.length + 1}`,
          folderId: targetFolderId,
        }),
      });
      const summary: WhiteboardSummary = {
        id: res.board.id,
        projectId: res.board.projectId,
        folderId: res.board.folderId,
        title: res.board.title,
        elementCount: 0,
        createdBy: res.board.createdBy,
        updatedBy: res.board.updatedBy,
        updatedAt: res.board.updatedAt,
      };
      setBoards((prev) => [summary, ...prev.filter((b) => b.id !== summary.id)]);
      setSelectedFolderId(summary.folderId);
      setSelectedBoardId(summary.id);
    } finally {
      setCreating(false);
    }
  };

  const handleCreateFolder = async (name: string, parentId: string | null) => {
    const res = await apiRequest<{ folder: Folder }>(`/api/projects/${projectId}/folders`, {
      method: 'POST',
      body: JSON.stringify({ scope: 'boards', name, parentId }),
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

  const handleRenameBoard = async (boardId: string, title: string) => {
    await apiRequest(`/api/projects/${projectId}/boards/${boardId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    setBoards((prev) => prev.map((b) => (b.id === boardId ? { ...b, title } : b)));
  };

  const handleMoveBoard = async (boardId: string, folderId: string | null) => {
    await apiRequest(`/api/projects/${projectId}/boards/${boardId}`, {
      method: 'PATCH',
      body: JSON.stringify({ folderId }),
    });
    setBoards((prev) => prev.map((b) => (b.id === boardId ? { ...b, folderId } : b)));
  };

  const handleDeleteBoard = async (boardId: string) => {
    await apiRequest(`/api/projects/${projectId}/boards/${boardId}`, { method: 'DELETE' });
    setBoards((prev) => prev.filter((b) => b.id !== boardId));
    if (selectedBoardId === boardId) {
      setSelectedBoardId(null);
    }
  };

  const sidebarItems = useMemo(
    () => boards.map((b) => ({ id: b.id, folderId: b.folderId, title: b.title })),
    [boards]
  );

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-line bg-surface text-sm text-ink-secondary">
        Chargement des tableaux blancs…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch">
      {sidebarOpen && (
        <FolderTreeSidebar
          title="Dossiers & Tableaux"
          folders={folders}
          items={sidebarItems}
          selectedItemId={selectedBoardId}
          selectedFolderId={selectedFolderId}
          itemIcon={<PenTool className="h-3.5 w-3.5" />}
          emptyLabel="Aucun tableau blanc pour l'instant."
          searchPlaceholder="Filtrer tableaux & dossiers…"
          createItemLabel="Nouveau tableau"
          className="w-full lg:h-[calc(100vh-11.5rem)] lg:w-64 lg:min-h-[600px]"
          headerActions={
            <Button
              size="sm"
              className="w-full justify-start"
              disabled={creating}
              onClick={() => void handleCreateBoard()}
            >
              <Plus className="h-3.5 w-3.5" />
              {creating ? 'Création…' : 'Nouveau tableau'}
            </Button>
          }
          onSelectItem={setSelectedBoardId}
          onSelectFolder={setSelectedFolderId}
          onQuickCreateItem={(folderId) => handleCreateBoard(folderId)}
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onMoveFolder={handleMoveFolder}
          onDeleteFolder={handleDeleteFolder}
          onRenameItem={handleRenameBoard}
          onMoveItem={handleMoveBoard}
          onDeleteItem={handleDeleteBoard}
          onCollapse={() => setSidebarOpen(false)}
        />
      )}

      {selectedBoard ? (
        <CollaborativeWhiteboard
          projectId={projectId}
          board={selectedBoard}
          folders={folders}
          socket={socket}
          connected={connected}
          currentUser={currentUser}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onBoardMetaUpdated={(patch) => {
            setBoards((prev) =>
              prev.map((b) => (b.id === patch.id ? { ...b, ...patch } : b))
            );
          }}
          onBoardDeleted={(deletedId) => {
            setBoards((prev) => prev.filter((b) => b.id !== deletedId));
            if (selectedBoardId === deletedId) {
              setSelectedBoardId(null);
            }
          }}
        />
      ) : (
        <Card className="flex-1">
          <CardContent className="flex min-h-[420px] flex-col items-center justify-center gap-4 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-subtle text-ink-secondary">
              <PenTool className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-ink">
                Créez un tableau blanc collaboratif
              </h2>
              <p className="max-w-md text-sm text-ink-secondary">
                Esquissez des parcours, posez des post-its colorés en direct et voyez les curseurs
                de votre équipe sur le même canvas.
              </p>
            </div>
            <Button disabled={creating} onClick={() => void handleCreateBoard()}>
              <Plus className="h-4 w-4" />
              {creating ? 'Création…' : 'Nouveau tableau blanc'}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
