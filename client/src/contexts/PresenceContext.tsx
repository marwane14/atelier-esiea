import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { PresenceMember, WorkspaceTab } from '@atelier/shared';
import { useAuth } from './AuthContext';

interface PresenceContextValue {
  socket: Socket | null;
  connected: boolean;
  onlineMembers: PresenceMember[];
  joinProject: (projectId: string, activeTab: WorkspaceTab) => void;
  leaveProject: () => void;
  updateActivity: (activeTab: WorkspaceTab, activeItemTitle?: string) => void;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

export function PresenceProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineMembers, setOnlineMembers] = useState<PresenceMember[]>([]);
  const activeProjectRef = useRef<{ projectId: string; activeTab: WorkspaceTab } | null>(null);

  useEffect(() => {
    if (!user) {
      setSocket((prev) => {
        prev?.disconnect();
        return null;
      });
      setConnected(false);
      setOnlineMembers([]);
      activeProjectRef.current = null;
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
    (projectId: string, activeTab: WorkspaceTab) => {
      activeProjectRef.current = { projectId, activeTab };
      socket?.emit('project:join', { projectId, activeTab });
    },
    [socket]
  );

  const leaveProject = useCallback(() => {
    activeProjectRef.current = null;
    setOnlineMembers([]);
    socket?.emit('project:leave');
  }, [socket]);

  const updateActivity = useCallback(
    (activeTab: WorkspaceTab, activeItemTitle?: string) => {
      if (activeProjectRef.current) {
        activeProjectRef.current = {
          ...activeProjectRef.current,
          activeTab,
        };
      }
      socket?.emit('presence:update', { activeTab, activeItemTitle });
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
