import { useCallback, useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { Download, FileDown, Printer } from 'lucide-react';
import type {
  AiTransparencyLog,
  DecisionLog,
  ProjectDetail,
  ProjectRealtimePayload,
} from '@atelier/shared';
import { apiRequest } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DecisionLogSection } from './DecisionLogSection';
import { AiTransparencySection } from './AiTransparencySection';
import { JournalPrintView } from './JournalPrintView';

interface JournalTabProps {
  project: ProjectDetail;
  socket: Socket | null;
  currentUserId?: string;
  reconnectSeq?: number;
  onCountsChanged?: () => void;
}

export function JournalTab({
  project,
  socket,
  currentUserId,
  reconnectSeq = 0,
  onCountsChanged,
}: JournalTabProps) {
  const [decisions, setDecisions] = useState<DecisionLog[]>([]);
  const [aiLogs, setAiLogs] = useState<AiTransparencyLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDecisions = useCallback(async () => {
    const res = await apiRequest<{ decisions: DecisionLog[] }>(
      `/api/projects/${project.id}/decisions`
    );
    setDecisions(res.decisions);
  }, [project.id]);

  const loadAiLogs = useCallback(async () => {
    const res = await apiRequest<{ aiLogs: AiTransparencyLog[] }>(
      `/api/projects/${project.id}/ai-logs`
    );
    setAiLogs(res.aiLogs);
  }, [project.id]);

  const loadAll = useCallback(async () => {
    try {
      await Promise.all([loadDecisions(), loadAiLogs()]);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger le journal et le tableau de transparence IA.'
      );
    }
  }, [loadDecisions, loadAiLogs]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadAll().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  // Resynchronisation après reconnexion réseau
  useEffect(() => {
    if (reconnectSeq > 0) {
      void loadAll();
    }
  }, [reconnectSeq, loadAll]);

  // Synchronisation temps réel Socket.IO
  useEffect(() => {
    if (!socket) return;

    const handleDecisionsUpdated = (payload: ProjectRealtimePayload) => {
      if (payload.projectId !== project.id) return;
      void loadDecisions();
    };

    const handleAiLogsUpdated = (payload: ProjectRealtimePayload) => {
      if (payload.projectId !== project.id) return;
      void loadAiLogs();
    };

    socket.on('decisions:updated', handleDecisionsUpdated);
    socket.on('aiLogs:updated', handleAiLogsUpdated);

    return () => {
      socket.off('decisions:updated', handleDecisionsUpdated);
      socket.off('aiLogs:updated', handleAiLogsUpdated);
    };
  }, [socket, project.id, loadDecisions, loadAiLogs]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-line bg-surface text-sm text-ink-secondary">
        Chargement du journal de sprint et de la transparence IA…
      </div>
    );
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        {/* En-tête & Exports */}
        <div className="flex flex-col justify-between gap-4 rounded-lg border border-line bg-surface p-5 shadow-xs sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-ink">
                Journal de Sprint &amp; Transparence IA
              </h2>
              <Badge variant="outline">
                {decisions.length} décision{decisions.length > 1 ? 's' : ''}
              </Badge>
              <Badge variant="outline">
                {aiLogs.length} entrée{aiLogs.length > 1 ? 's' : ''} IA
              </Badge>
            </div>
            <p className="text-xs text-ink-secondary sm:text-sm">
              Préparez une trace claire et vérifiable de vos arbitrages et usages externes d’IA
              pour la soutenance.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <a href={`/api/projects/${project.id}/journal/export-md`} download>
                <FileDown className="h-3.5 w-3.5" />
                Exporter Markdown (.md)
              </a>
            </Button>
            <Button variant="default" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Exporter en PDF (A4)
            </Button>
            <Button asChild variant="ghost" size="sm" title="Sauvegarde complète du projet en JSON">
              <a href={`/api/projects/${project.id}/export-json`} download>
                <Download className="h-3.5 w-3.5" />
                Sauvegarde JSON
              </a>
            </Button>
          </div>
        </div>

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <DecisionLogSection
          projectId={project.id}
          decisions={decisions}
          members={project.members}
          currentUserId={currentUserId}
          onChanged={() => {
            void loadDecisions();
            onCountsChanged?.();
          }}
        />

        <AiTransparencySection
          projectId={project.id}
          aiLogs={aiLogs}
          members={project.members}
          currentUserId={currentUserId}
          onChanged={() => {
            void loadAiLogs();
            onCountsChanged?.();
          }}
        />
      </div>

      {/* Vue d'impression PDF A4 dédiée */}
      <JournalPrintView project={project} decisions={decisions} aiLogs={aiLogs} />
    </>
  );
}
