import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import * as Y from 'yjs';
import {
  Bold,
  CheckSquare,
  Code,
  Columns2,
  Eye,
  Folder as FolderIcon,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  PanelLeftOpen,
  Pencil,
  Quote,
  Table2,
  Trash2,
} from 'lucide-react';
import type { Folder, Note, NoteCollaborator } from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { cn, formatRelativeDate } from '@/lib/utils';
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
import { MarkdownPreview } from './MarkdownPreview';

type ViewMode = 'edit' | 'split' | 'preview';
type SyncStatus = 'connecting' | 'synced' | 'offline';

interface CollaborativeMarkdownEditorProps {
  projectId: string;
  note: Note;
  folders: Folder[];
  socket: Socket | null;
  connected: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onNoteMetaUpdated: (note: Note) => void;
  onNoteDeleted: (noteId: string) => void;
}

function toUint8Array(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  if (Array.isArray(raw)) {
    return Uint8Array.from(raw);
  }
  return null;
}

function applyTextDiffToYText(doc: Y.Doc, yText: Y.Text, nextText: string, origin: string): void {
  const current = yText.toString();
  if (current === nextText) return;

  let prefix = 0;
  const minLen = Math.min(current.length, nextText.length);
  while (prefix < minLen && current.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix += 1;
  }

  let suffix = 0;
  const maxSuffix = minLen - prefix;
  while (
    suffix < maxSuffix &&
    current.charCodeAt(current.length - 1 - suffix) ===
      nextText.charCodeAt(nextText.length - 1 - suffix)
  ) {
    suffix += 1;
  }

  const deleteCount = current.length - prefix - suffix;
  const insertText = nextText.slice(prefix, nextText.length - suffix);

  doc.transact(() => {
    if (deleteCount > 0) {
      yText.delete(prefix, deleteCount);
    }
    if (insertText.length > 0) {
      yText.insert(prefix, insertText);
    }
  }, origin);
}

function transformCursorForDelta(
  position: number,
  delta: Array<{ retain?: number; insert?: unknown; delete?: number }>
): number {
  let cursor = position;
  let index = 0;

  for (const op of delta) {
    if (typeof op.retain === 'number') {
      index += op.retain;
    } else if (typeof op.insert === 'string') {
      if (index <= cursor) {
        cursor += op.insert.length;
      }
      index += op.insert.length;
    } else if (typeof op.delete === 'number') {
      if (index < cursor) {
        cursor = Math.max(index, cursor - op.delete);
      }
    }
  }

  return Math.max(0, cursor);
}

export function CollaborativeMarkdownEditor({
  projectId,
  note,
  folders,
  socket,
  connected,
  sidebarOpen,
  onToggleSidebar,
  onNoteMetaUpdated,
  onNoteDeleted,
}: CollaborativeMarkdownEditorProps) {
  const [content, setContent] = useState(note.contentMd);
  const [titleDraft, setTitleDraft] = useState(note.title);
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(connected ? 'connecting' : 'offline');
  const [collaborators, setCollaborators] = useState<NoteCollaborator[]>([]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const docRef = useRef<Y.Doc | null>(null);
  const yTextRef = useRef<Y.Text | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isSyncedRef = useRef(false);

  // Synchroniser le titre local si la note est renommée à distance
  useEffect(() => {
    setTitleDraft(note.title);
  }, [note.id, note.title]);

  // Cycle de vie Yjs + Socket.IO par note
  useEffect(() => {
    const doc = new Y.Doc();
    const yText = doc.getText('markdown');
    docRef.current = doc;
    yTextRef.current = yText;
    isSyncedRef.current = false;

    setContent(note.contentMd);
    setCollaborators([]);
    setSyncStatus(socket && connected ? 'connecting' : 'offline');

    const handleLocalDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'local' && socket && isSyncedRef.current) {
        socket.emit('note:update', { noteId: note.id, update });
      }
    };

    const handleYTextObserve = (event: Y.YTextEvent, transaction: Y.Transaction) => {
      if (transaction.origin === 'local') return;

      const nextValue = yText.toString();
      const textarea = textareaRef.current;
      const hadFocus = textarea && document.activeElement === textarea;
      const prevStart = textarea?.selectionStart ?? 0;
      const prevEnd = textarea?.selectionEnd ?? 0;

      setContent(nextValue);

      if (hadFocus && textarea) {
        const delta = event.delta as Array<{ retain?: number; insert?: unknown; delete?: number }>;
        const nextStart = transformCursorForDelta(prevStart, delta);
        const nextEnd = transformCursorForDelta(prevEnd, delta);
        window.requestAnimationFrame(() => {
          textarea.setSelectionRange(nextStart, nextEnd);
        });
      }
    };

    doc.on('update', handleLocalDocUpdate);
    yText.observe(handleYTextObserve);

    if (!socket) {
      return () => {
        yText.unobserve(handleYTextObserve);
        doc.off('update', handleLocalDocUpdate);
        doc.destroy();
        docRef.current = null;
        yTextRef.current = null;
      };
    }

    const joinNoteRoom = () => {
      setSyncStatus('connecting');
      socket.emit('note:join', { projectId, noteId: note.id });
    };

    const handleSync = (payload: {
      noteId: string;
      update: unknown;
      collaborators?: NoteCollaborator[];
    }) => {
      if (payload.noteId !== note.id) return;
      const bytes = toUint8Array(payload.update);
      if (bytes && bytes.byteLength > 0) {
        Y.applyUpdate(doc, bytes, 'remote');
      }
      isSyncedRef.current = true;
      setContent(yText.toString());
      setCollaborators(payload.collaborators ?? []);
      setSyncStatus('synced');
    };

    const handleRemoteUpdate = (payload: { noteId: string; update: unknown }) => {
      if (payload.noteId !== note.id) return;
      const bytes = toUint8Array(payload.update);
      if (!bytes || bytes.byteLength === 0) return;
      Y.applyUpdate(doc, bytes, 'remote');
    };

    const handleCollaborators = (payload: {
      noteId: string;
      collaborators: NoteCollaborator[];
    }) => {
      if (payload.noteId !== note.id) return;
      setCollaborators(payload.collaborators);
    };

    const handleDeleted = (payload: { noteId: string }) => {
      if (payload.noteId !== note.id) return;
      onNoteDeleted(note.id);
    };

    const handleDisconnect = () => {
      isSyncedRef.current = false;
      setSyncStatus('offline');
    };

    socket.on('note:sync', handleSync);
    socket.on('note:update', handleRemoteUpdate);
    socket.on('note:collaborators', handleCollaborators);
    socket.on('note:deleted', handleDeleted);
    socket.on('connect', joinNoteRoom);
    socket.on('disconnect', handleDisconnect);

    if (socket.connected) {
      joinNoteRoom();
    }

    return () => {
      socket.emit('note:leave');
      socket.off('note:sync', handleSync);
      socket.off('note:update', handleRemoteUpdate);
      socket.off('note:collaborators', handleCollaborators);
      socket.off('note:deleted', handleDeleted);
      socket.off('connect', joinNoteRoom);
      socket.off('disconnect', handleDisconnect);

      yText.unobserve(handleYTextObserve);
      doc.off('update', handleLocalDocUpdate);
      doc.destroy();
      docRef.current = null;
      yTextRef.current = null;
      isSyncedRef.current = false;
    };
  }, [note.id, projectId, socket]);

  useEffect(() => {
    if (!connected) {
      setSyncStatus('offline');
    }
  }, [connected]);

  const commitTextChange = useCallback((nextText: string) => {
    setContent(nextText);
    const doc = docRef.current;
    const yText = yTextRef.current;
    if (doc && yText) {
      applyTextDiffToYText(doc, yText, nextText, 'local');
    }
  }, []);

  const insertSnippet = useCallback(
    (snippet: { prefix: string; suffix?: string; placeholder?: string; block?: boolean }) => {
      const textarea = textareaRef.current;
      if (!textarea) return;

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selected = content.slice(start, end);
      const body = selected || snippet.placeholder || '';
      const suffix = snippet.suffix ?? '';

      let insertion = `${snippet.prefix}${body}${suffix}`;
      if (snippet.block && start > 0 && content[start - 1] !== '\n') {
        insertion = `\n${insertion}`;
      }

      const nextText = content.slice(0, start) + insertion + content.slice(end);
      commitTextChange(nextText);

      const selStart = start + (insertion.indexOf(body) >= 0 ? insertion.indexOf(body) : insertion.length);
      const selEnd = selStart + body.length;

      window.requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(selStart, selEnd);
      });
    },
    [content, commitTextChange]
  );

  const handleSaveTitle = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(note.title);
      return;
    }
    if (trimmed === note.title) return;

    const res = await apiRequest<{ note: Note }>(`/api/projects/${projectId}/notes/${note.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: trimmed }),
    });
    onNoteMetaUpdated(res.note);
  };

  const handleMoveFolder = async (folderId: string | null) => {
    if (folderId === note.folderId) return;
    const res = await apiRequest<{ note: Note }>(`/api/projects/${projectId}/notes/${note.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ folderId }),
    });
    onNoteMetaUpdated(res.note);
  };

  const handleDelete = async () => {
    await apiRequest(`/api/projects/${projectId}/notes/${note.id}`, { method: 'DELETE' });
    setConfirmDeleteOpen(false);
    onNoteDeleted(note.id);
  };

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

  return (
    <section className="flex min-h-[600px] flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-xs">
      {/* Barre supérieure : titre, dossier, présence, sync, mode */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {!sidebarOpen && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleSidebar}
              title="Afficher l'arborescence"
              aria-label="Afficher l'arborescence"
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
                setTitleDraft(note.title);
                e.currentTarget.blur();
              }
            }}
            aria-label="Titre de la note"
            className="min-w-[160px] flex-1 rounded px-1.5 py-0.5 text-base font-semibold tracking-tight text-ink hover:bg-subtle focus:bg-subtle focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Déplacement rapide entre dossiers */}
          <div className="hidden items-center gap-1.5 rounded-md border border-line bg-canvas px-2 py-1 text-xs text-ink-secondary sm:flex">
            <FolderIcon className="h-3.5 w-3.5 text-ink-muted" />
            <select
              value={note.folderId ?? ''}
              onChange={(e) => void handleMoveFolder(e.target.value || null)}
              aria-label="Dossier de la note"
              className="max-w-[170px] bg-transparent text-xs text-ink focus:outline-none"
            >
              <option value="">Racine</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          {/* Présence sur la même note */}
          {collaborators.length > 0 && (
            <div
              className="flex items-center -space-x-1.5"
              title={`En co-édition : ${collaborators.map((c) => c.displayName).join(', ')}`}
            >
              {collaborators.slice(0, 5).map((member) => (
                <MemberAvatar
                  key={member.userId}
                  initials={member.initials}
                  color={member.avatarColor}
                  name={`${member.displayName} (sur cette note)`}
                  size="xs"
                  online
                />
              ))}
            </div>
          )}

          {/* État de synchronisation */}
          <div className="flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-secondary">
            <span className={cn('h-1.5 w-1.5 rounded-full', syncDotClass)} />
            {syncLabel}
          </div>

          {/* Bascule Éditer / Scindé / Aperçu */}
          <div className="flex items-center rounded-md border border-line bg-subtle p-0.5">
            {(
              [
                { id: 'edit', label: 'Éditer', icon: Pencil },
                { id: 'split', label: 'Scindé', icon: Columns2 },
                { id: 'preview', label: 'Aperçu', icon: Eye },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = viewMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setViewMode(opt.id)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">{opt.label}</span>
                </button>
              );
            })}
          </div>

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setConfirmDeleteOpen(true)}
            title="Supprimer la note"
            aria-label="Supprimer la note"
            className="text-ink-muted hover:text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Barre d'outils Markdown légère */}
      {viewMode !== 'preview' && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas/70 px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-0.5">
            <ToolbarButton
              label="Titre 1"
              onClick={() => insertSnippet({ prefix: '# ', placeholder: 'Titre', block: true })}
            >
              <Heading1 className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton
              label="Titre 2"
              onClick={() => insertSnippet({ prefix: '## ', placeholder: 'Section', block: true })}
            >
              <Heading2 className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton
              label="Titre 3"
              onClick={() => insertSnippet({ prefix: '### ', placeholder: 'Sous-section', block: true })}
            >
              <Heading3 className="h-3.5 w-3.5" />
            </ToolbarButton>
            <span className="mx-1 h-4 w-px bg-line" />
            <ToolbarButton
              label="Gras"
              onClick={() => insertSnippet({ prefix: '**', suffix: '**', placeholder: 'texte' })}
            >
              <Bold className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton
              label="Italique"
              onClick={() => insertSnippet({ prefix: '*', suffix: '*', placeholder: 'texte' })}
            >
              <Italic className="h-3.5 w-3.5" />
            </ToolbarButton>
            <span className="mx-1 h-4 w-px bg-line" />
            <ToolbarButton
              label="Liste"
              onClick={() => insertSnippet({ prefix: '- ', placeholder: 'Élément', block: true })}
            >
              <List className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton
              label="Checklist"
              onClick={() =>
                insertSnippet({ prefix: '- [ ] ', placeholder: 'Action à faire', block: true })
              }
            >
              <CheckSquare className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton
              label="Tableau"
              onClick={() =>
                insertSnippet({
                  prefix:
                    '| Colonne 1 | Colonne 2 |\n| :--- | :--- |\n| Valeur 1 | Valeur 2 |\n',
                  block: true,
                })
              }
            >
              <Table2 className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton
              label="Citation"
              onClick={() => insertSnippet({ prefix: '> ', placeholder: 'Citation', block: true })}
            >
              <Quote className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton
              label="Code"
              onClick={() => insertSnippet({ prefix: '`', suffix: '`', placeholder: 'code' })}
            >
              <Code className="h-3.5 w-3.5" />
            </ToolbarButton>
          </div>
          <span className="hidden text-[11px] text-ink-muted lg:inline">
            Modifiée {formatRelativeDate(note.updatedAt).toLowerCase()}
          </span>
        </div>
      )}

      {/* Espace d'édition / aperçu */}
      <div
        className={cn(
          'grid flex-1 min-h-0',
          viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2 lg:divide-x lg:divide-line' : 'grid-cols-1'
        )}
      >
        {viewMode !== 'preview' && (
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => commitTextChange(e.target.value)}
            placeholder="Rédigez en Markdown… les modifications sont synchronisées en direct avec votre équipe."
            spellCheck
            className={cn(
              'h-full min-h-[500px] w-full resize-none bg-surface p-5 font-mono text-[13.5px] leading-relaxed text-ink placeholder:text-ink-muted focus:outline-none',
              viewMode === 'split' && 'border-b border-line lg:border-b-0'
            )}
          />
        )}

        {viewMode !== 'edit' && (
          <div className="h-full min-h-[500px] overflow-y-auto bg-canvas/40 p-6">
            <div className={cn(viewMode === 'preview' && 'mx-auto max-w-3xl')}>
              <MarkdownPreview content={content} />
            </div>
          </div>
        )}
      </div>

      {/* Confirmation suppression */}
      <Dialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer la note « {note.title} » ?</DialogTitle>
            <DialogDescription>
              Cette note sera définitivement supprimée pour toute l’équipe.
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

function ToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="flex h-7 w-7 items-center justify-center rounded text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
    >
      {children}
    </button>
  );
}
