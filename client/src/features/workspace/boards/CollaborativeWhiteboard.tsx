import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import {
  CaptureUpdateAction,
  Excalidraw,
  convertToExcalidrawElements,
} from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import {
  ChevronDown,
  Folder as FolderIcon,
  PanelLeftOpen,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type {
  BoardCollaborator,
  Folder,
  User,
  WhiteboardSummary,
} from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { MemberAvatar } from '@/components/ui/avatar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  POST_IT_PALETTE,
  getPostItColorForAvatar,
  type PostItColorPreset,
} from './postItPalette';

type SyncStatus = 'connecting' | 'synced' | 'offline';

interface ExcalidrawElementLike {
  id: string;
  version?: number;
  versionNonce?: number;
  updated?: number;
  isDeleted?: boolean;
  [key: string]: unknown;
}

interface PersistedAppState {
  viewBackgroundColor?: string;
  gridSize?: number | null;
  gridModeEnabled?: boolean;
  [key: string]: unknown;
}

interface ExcalidrawApiLike {
  updateScene: (sceneData: {
    elements?: readonly ExcalidrawElementLike[];
    appState?: Record<string, unknown>;
    collaborators?: Map<string, Record<string, unknown>>;
    captureUpdate?: (typeof CaptureUpdateAction)[keyof typeof CaptureUpdateAction];
  }) => void;
  getSceneElementsIncludingDeleted: () => readonly ExcalidrawElementLike[];
  getAppState: () => Record<string, unknown>;
}

interface CollaborativeWhiteboardProps {
  projectId: string;
  board: WhiteboardSummary;
  folders: Folder[];
  socket: Socket | null;
  connected: boolean;
  currentUser: User;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onBoardMetaUpdated: (board: Partial<WhiteboardSummary> & { id: string }) => void;
  onBoardDeleted: (boardId: string) => void;
}

function elementVersionKey(el: ExcalidrawElementLike): string {
  return `${el.version ?? 0}:${el.versionNonce ?? 0}:${el.isDeleted ? 1 : 0}`;
}

function shouldReplaceElement(
  existing: ExcalidrawElementLike | undefined,
  incoming: ExcalidrawElementLike
): boolean {
  if (!existing) return true;
  const existingVersion = typeof existing.version === 'number' ? existing.version : 0;
  const incomingVersion = typeof incoming.version === 'number' ? incoming.version : 0;
  if (incomingVersion !== existingVersion) return incomingVersion > existingVersion;

  const existingNonce = typeof existing.versionNonce === 'number' ? existing.versionNonce : 0;
  const incomingNonce = typeof incoming.versionNonce === 'number' ? incoming.versionNonce : 0;
  if (incomingNonce !== existingNonce) return incomingNonce > existingNonce;

  const existingUpdated = typeof existing.updated === 'number' ? existing.updated : 0;
  const incomingUpdated = typeof incoming.updated === 'number' ? incoming.updated : 0;
  return incomingUpdated > existingUpdated;
}

function extractSafeAppState(appState: Record<string, unknown>): PersistedAppState {
  const safe: PersistedAppState = {};
  if (typeof appState.viewBackgroundColor === 'string') {
    safe.viewBackgroundColor = appState.viewBackgroundColor;
  }
  if (typeof appState.gridSize === 'number' || appState.gridSize === null) {
    safe.gridSize = appState.gridSize;
  }
  if (typeof appState.gridModeEnabled === 'boolean') {
    safe.gridModeEnabled = appState.gridModeEnabled;
  }
  return safe;
}

export function CollaborativeWhiteboard({
  projectId,
  board,
  folders,
  socket,
  connected,
  currentUser,
  sidebarOpen,
  onToggleSidebar,
  onBoardMetaUpdated,
  onBoardDeleted,
}: CollaborativeWhiteboardProps) {
  const [excalidrawAPI, setExcalidrawAPI] = useState<ExcalidrawApiLike | null>(null);
  const [titleDraft, setTitleDraft] = useState(board.title);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(connected ? 'connecting' : 'offline');
  const [collaborators, setCollaborators] = useState<BoardCollaborator[]>([]);
  const [selectedColor, setSelectedColor] = useState<PostItColorPreset>(() =>
    getPostItColorForAvatar(currentUser.avatarColor)
  );
  const [colorPopoverOpen, setColorPopoverOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const isSyncedRef = useRef(false);
  const isApplyingRemoteRef = useRef(false);
  const knownVersionsRef = useRef<Map<string, string>>(new Map());
  const pendingEmitRef = useRef<Map<string, ExcalidrawElementLike>>(new Map());
  const pendingAppStateRef = useRef<PersistedAppState | null>(null);
  const lastSavedAppStateRef = useRef<string>('');
  const emitTimerRef = useRef<number | null>(null);
  const pointerThrottleRef = useRef<number>(0);
  const collaboratorsMapRef = useRef<Map<string, BoardCollaborator>>(new Map());
  const postItOffsetRef = useRef<number>(0);

  useEffect(() => {
    setTitleDraft(board.title);
  }, [board.id, board.title]);

  useEffect(() => {
    setSelectedColor(getPostItColorForAvatar(currentUser.avatarColor));
  }, [currentUser.avatarColor]);

  const flushPendingEmit = useCallback(() => {
    if (emitTimerRef.current !== null) {
      window.clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
    }
    if (!socket || !isSyncedRef.current) return;

    const elements = Array.from(pendingEmitRef.current.values());
    const appState = pendingAppStateRef.current;
    if (elements.length === 0 && !appState) return;

    pendingEmitRef.current.clear();
    pendingAppStateRef.current = null;

    socket.emit('board:elements', {
      boardId: board.id,
      elements,
      appState: appState ?? undefined,
    });
  }, [socket, board.id]);

  const pushCollaboratorsToScene = useCallback(
    (api: ExcalidrawApiLike | null, mySocketId: string | undefined) => {
      if (!api) return;
      const excalidrawMap = new Map<string, Record<string, unknown>>();
      for (const [sockId, collab] of collaboratorsMapRef.current.entries()) {
        if (mySocketId && sockId === mySocketId) continue;
        const preset = getPostItColorForAvatar(collab.avatarColor);
        excalidrawMap.set(sockId, {
          username: collab.displayName,
          pointer: collab.pointer,
          button: collab.button,
          selectedElementIds: collab.selectedElementIds,
          color: {
            background: preset.fill,
            stroke: collab.avatarColor,
          },
        });
      }
      api.updateScene({ collaborators: excalidrawMap });
    },
    []
  );

  // Synchronisation Socket.IO par tableau
  useEffect(() => {
    if (!excalidrawAPI) return;

    isSyncedRef.current = false;
    knownVersionsRef.current = new Map();
    pendingEmitRef.current.clear();
    pendingAppStateRef.current = null;
    collaboratorsMapRef.current.clear();
    setCollaborators([]);
    setSyncStatus(socket && connected ? 'connecting' : 'offline');

    if (!socket) return;

    const joinBoard = () => {
      setSyncStatus('connecting');
      socket.emit('board:join', { projectId, boardId: board.id });
    };

    const handleSync = (payload: {
      boardId: string;
      elements: ExcalidrawElementLike[];
      appState?: PersistedAppState;
      collaborators?: BoardCollaborator[];
    }) => {
      if (payload.boardId !== board.id) return;

      const elements = Array.isArray(payload.elements) ? payload.elements : [];
      const nextVersions = new Map<string, string>();
      for (const el of elements) {
        nextVersions.set(el.id, elementVersionKey(el));
      }
      knownVersionsRef.current = nextVersions;

      const safeState = extractSafeAppState((payload.appState ?? {}) as Record<string, unknown>);
      lastSavedAppStateRef.current = JSON.stringify(safeState);

      collaboratorsMapRef.current.clear();
      const list = payload.collaborators ?? [];
      for (const c of list) {
        collaboratorsMapRef.current.set(c.socketId, c);
      }
      setCollaborators(list);

      isApplyingRemoteRef.current = true;
      try {
        excalidrawAPI.updateScene({
          elements,
          appState: safeState,
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        pushCollaboratorsToScene(excalidrawAPI, socket.id);
      } finally {
        isApplyingRemoteRef.current = false;
      }

      isSyncedRef.current = true;
      setSyncStatus('synced');
    };

    const handleRemoteElements = (payload: {
      boardId: string;
      elements: ExcalidrawElementLike[];
      appState?: PersistedAppState;
      senderSocketId?: string;
    }) => {
      if (payload.boardId !== board.id) return;
      if (payload.senderSocketId && payload.senderSocketId === socket.id) return;

      const currentElements = excalidrawAPI.getSceneElementsIncludingDeleted();
      const mergedMap = new Map<string, ExcalidrawElementLike>();
      const orderedIds: string[] = [];

      for (const el of currentElements) {
        mergedMap.set(el.id, el);
        orderedIds.push(el.id);
      }

      let didChange = false;
      for (const incoming of payload.elements ?? []) {
        const existing = mergedMap.get(incoming.id);
        if (shouldReplaceElement(existing, incoming)) {
          if (!existing) orderedIds.push(incoming.id);
          mergedMap.set(incoming.id, incoming);
          knownVersionsRef.current.set(incoming.id, elementVersionKey(incoming));
          didChange = true;
        }
      }

      const nextAppState = payload.appState
        ? extractSafeAppState(payload.appState as Record<string, unknown>)
        : undefined;

      if (!didChange && (!nextAppState || Object.keys(nextAppState).length === 0)) {
        return;
      }

      isApplyingRemoteRef.current = true;
      try {
        excalidrawAPI.updateScene({
          elements: didChange ? orderedIds.map((id) => mergedMap.get(id)!) : undefined,
          appState: nextAppState,
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        if (nextAppState) {
          lastSavedAppStateRef.current = JSON.stringify({
            ...extractSafeAppState(excalidrawAPI.getAppState()),
            ...nextAppState,
          });
        }
      } finally {
        isApplyingRemoteRef.current = false;
      }
    };

    const handleCollaborators = (payload: {
      boardId: string;
      collaborators: BoardCollaborator[];
    }) => {
      if (payload.boardId !== board.id) return;
      collaboratorsMapRef.current.clear();
      for (const c of payload.collaborators) {
        collaboratorsMapRef.current.set(c.socketId, c);
      }
      setCollaborators(payload.collaborators);
      pushCollaboratorsToScene(excalidrawAPI, socket.id);
    };

    const handlePointer = (payload: {
      boardId: string;
      collaborator: BoardCollaborator;
    }) => {
      if (payload.boardId !== board.id) return;
      if (payload.collaborator.socketId === socket.id) return;
      collaboratorsMapRef.current.set(payload.collaborator.socketId, payload.collaborator);
      pushCollaboratorsToScene(excalidrawAPI, socket.id);
    };

    const handleDeleted = (payload: { boardId: string }) => {
      if (payload.boardId !== board.id) return;
      onBoardDeleted(board.id);
    };

    const handleDisconnect = () => {
      isSyncedRef.current = false;
      setSyncStatus('offline');
    };

    socket.on('board:sync', handleSync);
    socket.on('board:elements', handleRemoteElements);
    socket.on('board:collaborators', handleCollaborators);
    socket.on('board:pointer', handlePointer);
    socket.on('board:deleted', handleDeleted);
    socket.on('connect', joinBoard);
    socket.on('disconnect', handleDisconnect);

    if (socket.connected) {
      joinBoard();
    }

    return () => {
      flushPendingEmit();
      socket.emit('board:leave');
      socket.off('board:sync', handleSync);
      socket.off('board:elements', handleRemoteElements);
      socket.off('board:collaborators', handleCollaborators);
      socket.off('board:pointer', handlePointer);
      socket.off('board:deleted', handleDeleted);
      socket.off('connect', joinBoard);
      socket.off('disconnect', handleDisconnect);
      isSyncedRef.current = false;
    };
  }, [excalidrawAPI, board.id, projectId, socket, flushPendingEmit, pushCollaboratorsToScene]);

  useEffect(() => {
    if (!connected) {
      setSyncStatus('offline');
    }
  }, [connected]);

  const handleCanvasChange = useCallback(
    (elements: readonly unknown[], appState: Record<string, unknown>) => {
      if (!isSyncedRef.current || isApplyingRemoteRef.current || !socket) return;

      let hasChanges = false;
      for (const raw of elements) {
        const el = raw as ExcalidrawElementLike;
        if (!el?.id) continue;
        const key = elementVersionKey(el);
        if (knownVersionsRef.current.get(el.id) !== key) {
          knownVersionsRef.current.set(el.id, key);
          pendingEmitRef.current.set(el.id, el);
          hasChanges = true;
        }
      }

      const safeState = extractSafeAppState(appState);
      const serialized = JSON.stringify(safeState);
      if (serialized !== lastSavedAppStateRef.current) {
        lastSavedAppStateRef.current = serialized;
        pendingAppStateRef.current = safeState;
        hasChanges = true;
      }

      if (hasChanges && emitTimerRef.current === null) {
        emitTimerRef.current = window.setTimeout(() => {
          flushPendingEmit();
        }, 60);
      }
    },
    [socket, flushPendingEmit]
  );

  const handlePointerUpdate = useCallback(
    (payload: { pointer: { x: number; y: number; tool?: 'pointer' | 'laser' }; button: 'up' | 'down' }) => {
      if (!socket || !isSyncedRef.current || !excalidrawAPI) return;
      const now = Date.now();
      if (now - pointerThrottleRef.current < 60) return;
      pointerThrottleRef.current = now;

      const appState = excalidrawAPI.getAppState();
      const selectedElementIds =
        appState.selectedElementIds && typeof appState.selectedElementIds === 'object'
          ? (appState.selectedElementIds as Record<string, true>)
          : undefined;

      socket.emit('board:pointer', {
        boardId: board.id,
        pointer: payload.pointer,
        button: payload.button,
        selectedElementIds,
      });
    },
    [socket, board.id, excalidrawAPI]
  );

  const handleAddPostIt = useCallback(
    (colorPreset?: PostItColorPreset) => {
      if (!excalidrawAPI) return;

      const preset = colorPreset ?? selectedColor;
      const appState = excalidrawAPI.getAppState();
      const scrollX = typeof appState.scrollX === 'number' ? appState.scrollX : 0;
      const scrollY = typeof appState.scrollY === 'number' ? appState.scrollY : 0;
      const width = typeof appState.width === 'number' ? appState.width : 900;
      const height = typeof appState.height === 'number' ? appState.height : 600;
      const zoomValue =
        appState.zoom && typeof (appState.zoom as { value?: unknown }).value === 'number'
          ? (appState.zoom as { value: number }).value
          : 1;

      const step = postItOffsetRef.current % 5;
      postItOffsetRef.current += 1;
      const offset = (step - 2) * 20;

      const postItWidth = 220;
      const postItHeight = 160;
      const centerX = -scrollX + width / (2 * zoomValue) - postItWidth / 2 + offset;
      const centerY = -scrollY + height / (2 * zoomValue) - postItHeight / 2 + offset;

      const created = convertToExcalidrawElements(
        [
          {
            type: 'rectangle',
            x: centerX,
            y: centerY,
            width: postItWidth,
            height: postItHeight,
            backgroundColor: preset.fill,
            strokeColor: preset.stroke,
            strokeWidth: 2,
            fillStyle: 'solid',
            roughness: 0,
            roundness: { type: 3 },
            label: {
              text: `Nouvelle idée…\n\n— ${currentUser.initials}`,
              fontSize: 18,
              fontFamily: 2,
              strokeColor: '#1C1917',
              textAlign: 'left',
              verticalAlign: 'top',
            },
          },
        ],
        { regenerateIds: true }
      ) as unknown as ExcalidrawElementLike[];

      const existing = excalidrawAPI.getSceneElementsIncludingDeleted();
      const nextElements = [...existing, ...created];
      const mainElement = created[0];

      excalidrawAPI.updateScene({
        elements: nextElements,
        appState: mainElement ? { selectedElementIds: { [mainElement.id]: true } } : undefined,
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      if (socket && isSyncedRef.current) {
        for (const el of created) {
          knownVersionsRef.current.set(el.id, elementVersionKey(el));
        }
        socket.emit('board:elements', {
          boardId: board.id,
          elements: created,
        });
      }
    },
    [excalidrawAPI, selectedColor, currentUser.initials, socket, board.id]
  );

  const handleSaveTitle = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(board.title);
      return;
    }
    if (trimmed === board.title) return;

    await apiRequest(`/api/projects/${projectId}/boards/${board.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: trimmed }),
    });
    onBoardMetaUpdated({ id: board.id, title: trimmed });
  };

  const handleMoveFolder = async (folderId: string | null) => {
    if (folderId === board.folderId) return;
    await apiRequest(`/api/projects/${projectId}/boards/${board.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ folderId }),
    });
    onBoardMetaUpdated({ id: board.id, folderId });
  };

  const handleDelete = async () => {
    await apiRequest(`/api/projects/${projectId}/boards/${board.id}`, { method: 'DELETE' });
    setConfirmDeleteOpen(false);
    onBoardDeleted(board.id);
  };

  // Dédupliquer les avatars affichés dans la barre supérieure
  const uniqueCollaborators = useMemo(() => {
    const map = new Map<string, BoardCollaborator>();
    for (const c of collaborators) {
      map.set(c.userId, c);
    }
    return Array.from(map.values());
  }, [collaborators]);

  const syncLabel =
    syncStatus === 'synced'
      ? 'Synchronisé'
      : syncStatus === 'connecting'
        ? 'Synchronisation…'
        : 'Hors ligne';

  const syncDotClass =
    syncStatus === 'synced'
      ? 'bg-emerald-500'
      : syncStatus === 'connecting'
        ? 'bg-amber-500 animate-pulse'
        : 'bg-stone-300';

  const handleExcalidrawApi = useCallback((api: unknown) => {
    setExcalidrawAPI(api as ExcalidrawApiLike);
  }, []);

  return (
    <section className="flex flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-xs">
      {/* Barre supérieure du tableau */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {!sidebarOpen && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleSidebar}
              title="Afficher les dossiers & tableaux"
              aria-label="Afficher les dossiers & tableaux"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </Button>
          )}
          <input
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => void handleSaveTitle()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setTitleDraft(board.title);
                e.currentTarget.blur();
              }
            }}
            aria-label="Titre du tableau blanc"
            className="min-w-[160px] flex-1 rounded px-1.5 py-0.5 text-base font-semibold tracking-tight text-ink hover:bg-subtle focus:bg-subtle focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Sélecteur de dossier */}
          <div className="hidden items-center gap-1.5 rounded-md border border-line bg-canvas px-2 py-1 text-xs text-ink-secondary sm:flex">
            <FolderIcon className="h-3.5 w-3.5 text-ink-muted" />
            <select
              value={board.folderId ?? ''}
              onChange={(e) => void handleMoveFolder(e.target.value || null)}
              aria-label="Dossier du tableau blanc"
              className="max-w-[160px] bg-transparent text-xs text-ink focus:outline-none"
            >
              <option value="">Racine</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          {/* Bouton dédié « + Post-it » + choix rapide de couleur pastel */}
          <div className="flex items-center">
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleAddPostIt()}
              className="rounded-r-none border-r-0"
              style={{
                backgroundColor: selectedColor.fill,
                borderColor: selectedColor.stroke,
                color: '#1C1917',
              }}
            >
              <StickyNote className="h-3.5 w-3.5" style={{ color: selectedColor.stroke }} />
              + Post-it
            </Button>
            <Popover open={colorPopoverOpen} onOpenChange={setColorPopoverOpen}>
              <PopoverTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="Choisir la couleur du post-it"
                  className="rounded-l-none px-1.5"
                  style={{
                    backgroundColor: selectedColor.fill,
                    borderColor: selectedColor.stroke,
                    color: '#1C1917',
                  }}
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-56 p-3">
                <p className="mb-2 text-xs font-medium text-ink-secondary">
                  Couleur du post-it
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {POST_IT_PALETTE.map((preset) => {
                    const isSelected = preset.id === selectedColor.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={`${preset.label} (ajouter)`}
                        onClick={() => {
                          setSelectedColor(preset);
                          setColorPopoverOpen(false);
                          handleAddPostIt(preset);
                        }}
                        className={cn(
                          'flex h-8 w-full items-center justify-center rounded-md border-2 transition-transform hover:scale-105',
                          isSelected && 'ring-2 ring-stone-900 ring-offset-1'
                        )}
                        style={{
                          backgroundColor: preset.fill,
                          borderColor: preset.stroke,
                        }}
                      />
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-ink-muted">
                  Par défaut : teinte associée à votre avatar.
                </p>
              </PopoverContent>
            </Popover>
          </div>

          {/* Avatars présents sur le tableau */}
          {uniqueCollaborators.length > 0 && (
            <div
              className="flex items-center -space-x-1.5"
              title={`Sur ce tableau : ${uniqueCollaborators.map((c) => c.displayName).join(', ')}`}
            >
              {uniqueCollaborators.slice(0, 5).map((member) => (
                <MemberAvatar
                  key={member.userId}
                  initials={member.initials}
                  color={member.avatarColor}
                  name={`${member.displayName} (sur ce tableau)`}
                  size="xs"
                  online
                />
              ))}
            </div>
          )}

          {/* État de sync */}
          <div className="flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-secondary">
            <span className={cn('h-1.5 w-1.5 rounded-full', syncDotClass)} />
            {syncLabel}
          </div>

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setConfirmDeleteOpen(true)}
            title="Supprimer le tableau"
            aria-label="Supprimer le tableau"
            className="text-ink-muted hover:text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Canvas Excalidraw */}
      <div className="relative h-[calc(100vh-14.5rem)] min-h-[540px] w-full bg-surface">
        <Excalidraw
          key={board.id}
          excalidrawAPI={handleExcalidrawApi}
          theme="light"
          langCode="fr-FR"
          isCollaborating={uniqueCollaborators.length > 1}
          onChange={(elements, appState) =>
            handleCanvasChange(elements, appState as unknown as Record<string, unknown>)
          }
          onPointerUpdate={(payload) =>
            handlePointerUpdate(
              payload as unknown as {
                pointer: { x: number; y: number; tool?: 'pointer' | 'laser' };
                button: 'up' | 'down';
              }
            )
          }
          UIOptions={{
            canvasActions: {
              loadScene: false,
              saveToActiveFile: false,
              changeViewBackgroundColor: true,
              export: { saveFileToDisk: true },
              clearCanvas: true,
            },
          }}
        />
      </div>

      {/* Confirmation suppression */}
      <Dialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer « {board.title} » ?</DialogTitle>
            <DialogDescription>
              Ce tableau blanc et tous ses post-its seront définitivement supprimés pour l’équipe.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDeleteOpen(false)}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()}>
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
