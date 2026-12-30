import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { PresenceMember, WorkspaceTab } from '@atelier/shared';
import { useAuth } from './AuthContext';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

interface ActiveProjectState {
  projectId: string;
  activeTab: WorkspaceTab;
  activeItemTitle?: string;
  activeTaskId?: string;
}

interface PresenceContextValue {
  socket: Socket | null;
  connected: boolean;
  connectionState: ConnectionState;
  reconnectSeq: number;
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
  reconnectNow: () => void;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

export function PresenceProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting'
  );
  const [reconnectSeq, setReconnectSeq] = useState(0);
  const [onlineMembers, setOnlineMembers] = useState<PresenceMember[]>([]);
  const activeProjectRef = useRef<ActiveProjectState | null>(null);
  const lastEmittedActivityRef = useRef<string>('');
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!user) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      setSocket(null);
      setConnected(false);
      setConnectionState(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting'
      );
      setReconnectSeq(0);
      setOnlineMembers([]);
      activeProjectRef.current = null;
      lastEmittedActivityRef.current = '';
      return;
    }

    let hasConnectedOnce = false;
    setConnectionState(
      typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting'
    );

    const s = io({
      path: '/socket.io',
      withCredentials: true,
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    socketRef.current = s;

    // Évite un faux bandeau "Hors ligne" pendant la connexion initiale
    const initialGraceTimer = window.setTimeout(() => {
      if (!s.connected) {
        setConnectionState(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting'
        );
      }
    }, 2500);

    const handleConnect = () => {
      window.clearTimeout(initialGraceTimer);
      setConnected(true);
      setConnectionState('connected');
      if (hasConnectedOnce) {
        setReconnectSeq((prev) => prev + 1);
      }
      hasConnectedOnce = true;
      if (activeProjectRef.current) {
        s.emit('project:join', activeProjectRef.current);
      }
    };

    const handleDisconnect = () => {
      setConnected(false);
      setConnectionState(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting'
      );
    };

    const handleConnectError = () => {
      setConnected(false);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionState('offline');
      } else if (hasConnectedOnce) {
        setConnectionState('reconnecting');
      }
    };

    const handleBrowserOffline = () => {
      setConnected(false);
      setConnectionState('offline');
    };

    const handleBrowserOnline = () => {
      if (!s.connected) {
        setConnectionState('reconnecting');
        s.connect();
      }
    };

    s.on('connect', handleConnect);
    s.on('disconnect', handleDisconnect);
    s.on('connect_error', handleConnectError);
    s.on('presence:state', (members: PresenceMember[]) => {
      setOnlineMembers(members);
    });

    window.addEventListener('offline', handleBrowserOffline);
    window.addEventListener('online', handleBrowserOnline);

    setSocket(s);

    return () => {
      window.clearTimeout(initialGraceTimer);
      window.removeEventListener('offline', handleBrowserOffline);
      window.removeEventListener('online', handleBrowserOnline);
      s.disconnect();
      socketRef.current = null;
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

  const reconnectNow = useCallback(() => {
    const s = socketRef.current;
    if (!s) return;
    if (!s.connected) {
      setConnectionState('reconnecting');
      s.connect();
    }
  }, []);

  return (
    <PresenceContext.Provider
      value={{
        socket,
        connected,
        connectionState,
        reconnectSeq,
        onlineMembers,
        joinProject,
        leaveProject,
        updateActivity,
        reconnectNow,
      }}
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
