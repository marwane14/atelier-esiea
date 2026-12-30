import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { PresenceMember, WorkspaceTab } from '@atelier/shared';
import { useAuth } from './AuthContext';

interface ActiveProjectState {
  projectId: string;
  activeTab: WorkspaceTab;
  activeItemTitle?: string;
  activeTaskId?: string;
}

interface PresenceContextValue {
  socket: Socket | null;
  connected: boolean;
  onlineMembers: PresenceMember[];
  joinProject: (
    projectId: string,
    activeTab: WorkspaceTab,
    activeItemTitle?: string,
    activeTaskId?: string
  ) => void;
  leaveProject: () => void;
  updateActivity: (
    activeTab: WorkspaceTab,
    activeItemTitle?: string,
    activeTaskId?: string
  ) => void;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

export function PresenceProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineMembers, setOnlineMembers] = useState<PresenceMember[]>([]);
  const activeProjectRef = useRef<ActiveProjectState | null>(null);
  const lastEmittedActivityRef = useRef<string>('');

  useEffect(() => {
    if (!user) {
      setSocket((prev) => {
        prev?.disconnect();
        return null;
      });
      setConnected(false);
      setOnlineMembers([]);
      activeProjectRef.current = null;
      lastEmittedActivityRef.current = '';
      return;
    }

    const s = io({
      path: '/socket.io',
      withCredentials: true,
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    s.on('connect', () => {
      setConnected(true);
      if (activeProjectRef.current) {
        s.emit('project:join', activeProjectRef.current);
      }
    });

    s.on('disconnect', () => {
      setConnected(false);
    });

    s.on('presence:state', (members: PresenceMember[]) => {
      setOnlineMembers(members);
    });

    setSocket(s);

    return () => {
      s.disconnect();
      setSocket(null);
      setConnected(false);
      setOnlineMembers([]);
    };
  }, [user?.id]);

  const joinProject = useCallback(
    (
      projectId: string,
      activeTab: WorkspaceTab,
      activeItemTitle?: string,
      activeTaskId?: string
    ) => {
      const state: ActiveProjectState = {
        projectId,
        activeTab,
        activeItemTitle,
        activeTaskId,
      };
      activeProjectRef.current = state;
      lastEmittedActivityRef.current = JSON.stringify({
        activeTab,
        activeItemTitle: activeItemTitle ?? '',
        activeTaskId: activeTaskId ?? '',
      });
      socket?.emit('project:join', state);
    },
    [socket]
  );

  const leaveProject = useCallback(() => {
    activeProjectRef.current = null;
    lastEmittedActivityRef.current = '';
    setOnlineMembers([]);
    socket?.emit('project:leave');
  }, [socket]);

  const updateActivity = useCallback(
    (activeTab: WorkspaceTab, activeItemTitle?: string, activeTaskId?: string) => {
      const signature = JSON.stringify({
        activeTab,
        activeItemTitle: activeItemTitle ?? '',
        activeTaskId: activeTaskId ?? '',
      });

      if (activeProjectRef.current) {
        activeProjectRef.current = {
          ...activeProjectRef.current,
          activeTab,
          activeItemTitle,
          activeTaskId,
        };
      }

      if (signature === lastEmittedActivityRef.current) {
        return;
      }
      lastEmittedActivityRef.current = signature;
      socket?.emit('presence:update', { activeTab, activeItemTitle, activeTaskId });
    },
    [socket]
  );

  return (
    <PresenceContext.Provider
      value={{ socket, connected, onlineMembers, joinProject, leaveProject, updateActivity }}
    >
      {children}
    </PresenceContext.Provider>
  );
}

export function usePresence(): PresenceContextValue {
  const ctx = useContext(PresenceContext);
  if (!ctx) {
    throw new Error('usePresence doit être utilisé dans un PresenceProvider.');
  }
  return ctx;
}
