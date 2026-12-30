import type { CalendarHorizon } from './calendar';

export type TemplateType = 'standard' | 'esiea_sprint';
export type ProjectRole = 'owner' | 'member';
export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type LinkCategory = 'figma' | 'figjam' | 'drive' | 'github' | 'other';
export type FolderScope = 'notes' | 'boards';
export type AiOutcome = 'kept' | 'modified' | 'rejected';

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarColor: string;
  initials: string;
  createdAt: string;
}

export interface AuthConfig {
  appName: string;
  tagline: string;
  signupCodeRequired: boolean;
}

export interface RseConstraint {
  id: string;
  category: 'rgpd' | 'sobriete' | 'accessibilite' | 'securite' | 'autre';
  label: string;
  details: string;
  status: 'to_check' | 'in_progress' | 'validated';
}

export interface RseKpi {
  id: string;
  label: string;
  target: string;
  current: string;
  unit?: string;
}

export interface RseData {
  problemStatement: string;
  oddIds: number[];
  constraints: RseConstraint[];
  kpis: RseKpi[];
}

export interface ProjectMember {
  userId: string;
  displayName: string;
  avatarColor: string;
  initials: string;
  role: ProjectRole;
  joinedAt: string;
}

export interface ProjectCounts {
  members: number;
  tasksTotal: number;
  tasksDone: number;
  tasksInProgress: number;
  plannedMinutesTotal: number;
  loggedMinutesTotal: number;
  noteFolders: number;
  notes: number;
  boardFolders: number;
  boards: number;
  decisions: number;
  aiLogs: number;
  pinnedLinks: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  templateType: TemplateType;
  inviteCode: string;
  rseEnabled: boolean;
  journalEnabled: boolean;
  calendarStartDate: string;
  calendarHorizon: CalendarHorizon;
  createdBy: string;
  createdAt: string;
  role: ProjectRole;
  counts: ProjectCounts;
  members: ProjectMember[];
}

export interface ProjectDetail extends ProjectSummary {
  rseData: RseData;
}

export interface PinnedLink {
  id: string;
  projectId: string;
  title: string;
  url: string;
  category: LinkCategory;
  position: number;
}

export interface Task {
  id: string;
  projectId: string;
  dayIndex: number;
  dayLabel: string;
  taskDate: string;
  startTime: string;
  endTime: string;
  title: string;
  description: string;
  status: TaskStatus;
  plannedMinutes: number;
  loggedMinutes: number;
  position: number;
  assigneeIds: string[];
  activeTimers?: TimeEntry[];
  updatedAt: string;
}

export interface TimeEntry {
  id: string;
  taskId: string;
  userId: string | null;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number;
}

export interface Folder {
  id: string;
  projectId: string;
  scope: FolderScope;
  parentId: string | null;
  name: string;
  position: number;
}

export interface Note {
  id: string;
  projectId: string;
  folderId: string | null;
  title: string;
  contentMd: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Whiteboard {
  id: string;
  projectId: string;
  folderId: string | null;
  title: string;
  elementsJson: string;
  appStateJson: string;
  createdBy: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface DecisionLog {
  id: string;
  projectId: string;
  stepLabel: string;
  title: string;
  context: string;
  decision: string;
  authorId: string | null;
  authorName?: string | null;
  decidedAt: string;
}

export interface AiTransparencyLog {
  id: string;
  projectId: string;
  stepLabel: string;
  entryDate: string;
  memberId: string | null;
  memberName?: string | null;
  promptText: string;
  aiFeedback: string;
  teamOutcome: AiOutcome;
  teamDecisionNote: string;
  createdAt: string;
  updatedAt: string;
}

export type WorkspaceTab = 'dashboard' | 'calendar' | 'notes' | 'boards' | 'journal';

export interface PresenceMember {
  userId: string;
  displayName: string;
  avatarColor: string;
  initials: string;
  activeTab: WorkspaceTab;
  activeItemTitle?: string;
  activeTaskId?: string;
  connectedAt: string;
}

export type ProjectRealtimeEvent =
  | 'project:updated'
  | 'links:updated'
  | 'tasks:updated'
  | 'timers:updated'
  | 'folders:updated'
  | 'notes:updated'
  | 'boards:updated'
  | 'decisions:updated'
  | 'aiLogs:updated';

export interface WhiteboardSummary {
  id: string;
  projectId: string;
  folderId: string | null;
  title: string;
  elementCount: number;
  createdBy: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface NoteCollaborator {
  userId: string;
  displayName: string;
  avatarColor: string;
  initials: string;
}

export interface BoardCollaborator {
  socketId: string;
  userId: string;
  displayName: string;
  avatarColor: string;
  initials: string;
  pointer?: { x: number; y: number; tool?: 'pointer' | 'laser' };
  button?: 'up' | 'down';
  selectedElementIds?: Record<string, true>;
}

export interface ProjectRealtimePayload {
  projectId: string;
  actorUserId?: string;
  reason?: string;
  timestamp: string;
}

export interface ProjectExportBundle {
  schemaVersion: 1;
  exportedAt: string;
  appName: string;
  project: {
    name: string;
    description: string;
    templateType: TemplateType;
    rseEnabled: boolean;
    journalEnabled: boolean;
    calendarStartDate?: string;
    calendarHorizon?: CalendarHorizon;
    rseData: RseData;
  };
  membersSnapshot: Array<{
    userId?: string;
    displayName: string;
    initials: string;
    avatarColor: string;
    role: ProjectRole;
  }>;
  pinnedLinks: Array<{
    title: string;
    url: string;
    category: LinkCategory;
    position: number;
  }>;
  tasks: Array<{
    id: string;
    dayIndex: number;
    dayLabel: string;
    taskDate?: string;
    startTime: string;
    endTime: string;
    title: string;
    description: string;
    status: TaskStatus;
    plannedMinutes: number;
    loggedMinutes: number;
    position: number;
    assigneeIds: string[];
    updatedAt: string;
  }>;
  timeEntries: Array<{
    taskId: string;
    userId?: string | null;
    startedAt: string;
    endedAt: string | null;
    durationMinutes: number;
  }>;
  folders: Array<{
    id: string;
    scope: FolderScope;
    parentId: string | null;
    name: string;
    position: number;
  }>;
  notes: Array<{
    folderId: string | null;
    title: string;
    contentMd: string;
    createdAt: string;
    updatedAt: string;
  }>;
  whiteboards: Array<{
    folderId: string | null;
    title: string;
    elementsJson: string;
    appStateJson: string;
    updatedAt: string;
  }>;
  decisionLogs: Array<{
    stepLabel: string;
    title: string;
    context: string;
    decision: string;
    authorId?: string | null;
    authorName?: string | null;
    decidedAt: string;
  }>;
  aiTransparencyLogs: Array<{
    stepLabel: string;
    entryDate: string;
    memberId?: string | null;
    memberName?: string | null;
    promptText: string;
    aiFeedback: string;
    teamOutcome: AiOutcome;
    teamDecisionNote: string;
    createdAt: string;
    updatedAt: string;
  }>;
}
