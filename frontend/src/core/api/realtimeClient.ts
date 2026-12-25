import { apiClient, buildApiUrl } from './client';

export interface PresenceEntry {
  galaxyId: string;
  userId: string;
  displayName?: string;
  status: 'online' | 'away' | 'offline';
  activeView?: string;
  activeCoord?: string;
  joinedAt: string;
  lastHeartbeatAt: string;
}

export interface RealtimeMessage<TPayload = unknown> {
  topic: string;
  event: string;
  galaxyId?: string;
  orgId?: string;
  actorId?: string;
  payload: TPayload;
  timestamp: string;
}

export interface ConnectedHandshakePayload {
  galaxyId: string;
  clientId: string;
  presence: PresenceEntry[];
  timestamp: string;
}

export type RealtimeEventHandler = (msg: RealtimeMessage) => void;
export type RealtimeConnectionState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface GalaxyRealtimeSubscriptionOptions {
  view?: string;
  coord?: string;
  heartbeatIntervalMs?: number;
  maxReconnectDelayMs?: number;
  onStateChange?: (state: RealtimeConnectionState) => void;
  onConnected?: (handshake: ConnectedHandshakePayload) => void;
}

const KNOWN_SSE_EVENTS = [
  'galaxy.created',
  'galaxy.updated',
  'lobby.member_joined',
  'lobby.rules_updated',
  'sector.renamed',
  'sector.delta_applied',
  'sector.delta_deleted',
  'empire.created',
  'empire.updated',
  'empire.deleted',
  'empire.system_claimed',
  'empire.system_unclaimed',
  'empire.planet_claimed',
  'empire.planet_unclaimed',
  'empire.planet_designated',
  'empire.alliance_updated',
  'empire.diplomacy_updated',
  'presence.joined',
  'presence.updated',
  'presence.left',
];

export const realtimeApi = {
  getPresence: (
    galaxyId: string
  ): Promise<{ galaxyId: string; presence: PresenceEntry[]; count: number }> =>
    apiClient.get(`/realtime/galaxies/${encodeURIComponent(galaxyId)}/presence`),

  updatePresence: async (
    galaxyId: string,
    input: {
      status?: 'online' | 'away' | 'offline';
      displayName?: string;
      activeView?: string;
      activeCoord?: string;
    }
  ): Promise<PresenceEntry> => {
    const res = await apiClient.post<{ presence: PresenceEntry }>(
      `/realtime/galaxies/${encodeURIComponent(galaxyId)}/presence`,
      input
    );
    return res.presence;
  },
};

export class GalaxyRealtimeClient {
  private readonly galaxyId: string;
  private readonly options: GalaxyRealtimeSubscriptionOptions;
  private source: EventSource | null = null;
  private listeners = new Map<string, Set<RealtimeEventHandler>>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempts = 0;
  private lastEventId: string | null = null;
  private closed = false;
  private activeView: string | undefined;
  private activeCoord: string | undefined;

  constructor(galaxyId: string, options: GalaxyRealtimeSubscriptionOptions = {}) {
    this.galaxyId = galaxyId;
    this.options = options;
    this.activeView = options.view;
    this.activeCoord = options.coord;
  }

  public connect(): void {
    if (this.closed || typeof EventSource === 'undefined') return;
    this.cleanupSource();
    this.options.onStateChange?.(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    const url = buildApiUrl(`/realtime/galaxies/${encodeURIComponent(this.galaxyId)}/stream`, {
      view: this.activeView,
      coord: this.activeCoord,
      lastEventId: this.lastEventId,
    });

    const es = new EventSource(url, { withCredentials: true });
    this.source = es;

    es.addEventListener('connected', (evt) => {
      this.reconnectAttempts = 0;
      this.options.onStateChange?.('open');
      this.startHeartbeat();
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as ConnectedHandshakePayload;
        this.options.onConnected?.(parsed);
      } catch {
        // Ignore malformed handshake
      }
    });

    const dispatch = (evt: Event, fallbackEventName?: string) => {
      const msgEvt = evt as MessageEvent<string>;
      if (msgEvt.lastEventId) {
        this.lastEventId = msgEvt.lastEventId;
      }
      try {
        const parsed = JSON.parse(msgEvt.data) as RealtimeMessage;
        if (!parsed.event && fallbackEventName) {
          parsed.event = fallbackEventName;
        }
        this.emit(parsed);
      } catch {
        // Ignore non-JSON frames
      }
    };

    es.onmessage = (evt) => dispatch(evt, 'message');
    for (const eventName of KNOWN_SSE_EVENTS) {
      es.addEventListener(eventName, (evt) => dispatch(evt, eventName));
    }

    es.onerror = () => {
      if (this.closed) return;
      this.stopHeartbeat();
      this.cleanupSource();
      this.scheduleReconnect();
    };
  }

  public on(eventPattern: string, handler: RealtimeEventHandler): () => void {
    let set = this.listeners.get(eventPattern);
    if (!set) {
      set = new Set();
      this.listeners.set(eventPattern, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) {
        this.listeners.delete(eventPattern);
      }
    };
  }

  public setViewContext(view?: string, coord?: string): void {
    this.activeView = view;
    this.activeCoord = coord;
    void this.sendHeartbeat();
  }

  public async sendHeartbeat(): Promise<void> {
    if (this.closed) return;
    try {
      await realtimeApi.updatePresence(this.galaxyId, {
        status: 'online',
        activeView: this.activeView,
        activeCoord: this.activeCoord,
      });
    } catch {
      // Presence heartbeat is best-effort
    }
  }

  public close(): void {
    this.closed = true;
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cleanupSource();
    this.options.onStateChange?.('closed');
  }

  private emit(msg: RealtimeMessage): void {
    const exact = this.listeners.get(msg.event);
    if (exact) {
      for (const fn of exact) fn(msg);
    }
    const prefix = msg.event.includes('.') ? `${msg.event.split('.')[0]}.*` : null;
    if (prefix) {
      const prefixSet = this.listeners.get(prefix);
      if (prefixSet) {
        for (const fn of prefixSet) fn(msg);
      }
    }
    const wildcard = this.listeners.get('*');
    if (wildcard) {
      for (const fn of wildcard) fn(msg);
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const interval = this.options.heartbeatIntervalMs ?? 25_000;
    if (interval <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      void this.sendHeartbeat();
    }, interval);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private cleanupSource(): void {
    if (this.source) {
      this.source.close();
      this.source = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    this.options.onStateChange?.('reconnecting');
    const maxDelay = this.options.maxReconnectDelayMs ?? 30_000;
    const delay = Math.min(maxDelay, 1000 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}

export function createGalaxyRealtimeClient(
  galaxyId: string,
  options?: GalaxyRealtimeSubscriptionOptions
): GalaxyRealtimeClient {
  return new GalaxyRealtimeClient(galaxyId, options);
}
