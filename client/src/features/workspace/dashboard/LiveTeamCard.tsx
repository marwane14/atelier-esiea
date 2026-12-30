import { ArrowUpRight, Timer } from 'lucide-react';
import type { PresenceMember, ProjectMember, Task, WorkspaceTab } from '@atelier/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { MemberAvatar } from '@/components/ui/avatar';
import { formatElapsedSeconds, getTimerElapsedSeconds } from '@/lib/utils';

const TAB_LABELS: Record<WorkspaceTab, string> = {
  dashboard: "Vue d'ensemble",
  calendar: 'Calendrier & Tâches',
  notes: 'Notes',
  boards: 'Tableaux blancs',
  journal: 'Journal & IA',
};

interface LiveTeamCardProps {
  members: ProjectMember[];
  onlineMembers: PresenceMember[];
  tasks: Task[];
  currentUserId?: string;
  nowMs: number;
  onJumpToMemberTasks: (memberId: string) => void;
}

export function LiveTeamCard({
  members,
  onlineMembers,
  tasks,
  currentUserId,
  nowMs,
  onJumpToMemberTasks,
}: LiveTeamCardProps) {
  const onlineById = new Map(onlineMembers.map((m) => [m.userId, m]));

  // Trier : membres en ligne en premier, puis par ordre alphabétique
  const sortedMembers = [...members].sort((a, b) => {
    const aOnline = onlineById.has(a.userId) ? 1 : 0;
    const bOnline = onlineById.has(b.userId) ? 1 : 0;
    if (aOnline !== bOnline) return bOnline - aOnline;
    return a.displayName.localeCompare(b.displayName, 'fr');
  });

  // Indexer chrono actif et tâches in_progress par membre
  const activeTimerByUser = new Map<string, { task: Task; startedAt: string }>();
  const inProgressByUser = new Map<string, Task[]>();

  for (const task of tasks) {
    for (const timer of task.activeTimers ?? []) {
      if (timer.userId) {
        activeTimerByUser.set(timer.userId, { task, startedAt: timer.startedAt });
      }
    }
    if (task.status === 'in_progress') {
      for (const userId of task.assigneeIds) {
        const list = inProgressByUser.get(userId) ?? [];
        list.push(task);
        inProgressByUser.set(userId, list);
      }
    }
  }

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-4">
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Équipe en direct ({members.length})</CardTitle>
          <Badge variant={onlineMembers.length > 0 ? 'success' : 'neutral'}>
            {onlineMembers.length} en ligne
          </Badge>
        </div>
        <CardDescription>Qui est connecté et ce que chacun a en cours.</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 space-y-3">
        {sortedMembers.map((member) => {
          const live = onlineById.get(member.userId);
          const isSelf = currentUserId === member.userId;
          const activeTimer = activeTimerByUser.get(member.userId);
          const memberInProgress = inProgressByUser.get(member.userId) ?? [];

          return (
            <div
              key={member.userId}
              className="rounded-md border border-line bg-canvas/70 p-3 transition-colors hover:border-line-strong"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <MemberAvatar
                    initials={member.initials}
                    color={member.avatarColor}
                    name={member.displayName}
                    size="sm"
                    online={Boolean(live)}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">
                      {member.displayName}
                      {isSelf && (
                        <span className="ml-1 text-xs font-normal text-ink-muted">(vous)</span>
                      )}
                    </p>
                    <p className="truncate text-xs text-ink-muted">
                      {live
                        ? `${TAB_LABELS[live.activeTab]}${live.activeItemTitle ? ` · ${live.activeItemTitle}` : ''}`
                        : member.role === 'owner'
                          ? 'Créateur · hors ligne'
                          : 'Hors ligne'}
                    </p>
                  </div>
                </div>
                {member.role === 'owner' && (
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    Owner
                  </Badge>
                )}
              </div>

              {(activeTimer || memberInProgress.length > 0) && (
                <div className="mt-2.5 space-y-1.5 border-t border-line pt-2.5">
                  {activeTimer && (
                    <button
                      type="button"
                      onClick={() => onJumpToMemberTasks(member.userId)}
                      className="flex w-full items-center justify-between gap-2 rounded bg-emerald-50 px-2 py-1 text-left text-xs text-emerald-900 transition-colors hover:bg-emerald-100/80"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Timer className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                        <span className="truncate font-medium">{activeTimer.task.title}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-emerald-800">
                        {formatElapsedSeconds(getTimerElapsedSeconds(activeTimer.startedAt, nowMs))}
                      </span>
                    </button>
                  )}

                  {memberInProgress
                    .filter((t) => t.id !== activeTimer?.task.id)
                    .slice(0, 2)
                    .map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => onJumpToMemberTasks(member.userId)}
                        className="group flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 text-left text-xs text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                          <span className="truncate">{task.title}</span>
                        </span>
                        <ArrowUpRight className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                      </button>
                    ))}

                  {memberInProgress.filter((t) => t.id !== activeTimer?.task.id).length > 2 && (
                    <button
                      type="button"
                      onClick={() => onJumpToMemberTasks(member.userId)}
                      className="px-1.5 text-[11px] text-ink-muted hover:text-ink"
                    >
                      + {memberInProgress.filter((t) => t.id !== activeTimer?.task.id).length - 2}{' '}
                      autre(s) tâche(s) en cours
                    </button>
                  )}
                </div>
              )}

              {!activeTimer && memberInProgress.length === 0 && (
                <p className="mt-2 text-[11px] text-ink-muted">Aucune tâche en cours</p>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
