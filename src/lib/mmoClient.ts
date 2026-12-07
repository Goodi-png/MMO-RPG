import type { BiomeId, HeroAnimState, HeroClass } from '../game/rules';

export interface RemotePlayerState {
  id: string;
  name: string;
  heroClass: HeroClass;
  biome: BiomeId;
  level: number;
  x: number;
  z: number;
  facing: number;
  anim: HeroAnimState;
  hp: number;
  maxHp: number;
  lastSeenMs: number;
}

export interface MmoChatMessage {
  id: string;
  name: string;
  text: string;
  timestamp: number;
}

export interface LocalPlayerBroadcast {
  name: string;
  heroClass: HeroClass;
  biome: BiomeId;
  level: number;
  x: number;
  z: number;
  facing: number;
  anim: HeroAnimState;
  hp: number;
  maxHp: number;
}

export class MmoWebSocketClient {
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectTimer: number | null = null;
  public selfId: string | null = null;
  public connected = false;

  private readonly onPeersChange: () => void;
  private readonly onChat: (msg: MmoChatMessage) => void;
  public readonly peers = new Map<string, RemotePlayerState>();

  constructor(onPeersChange: () => void, onChat: (msg: MmoChatMessage) => void) {
    this.onPeersChange = onPeersChange;
    this.onChat = onChat;
  }

  public connect(initial: { name: string; heroClass: HeroClass; biome: BiomeId; level: number }) {
    if (typeof window === 'undefined' || this.closed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/mmo`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.sendHello(initial);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        const now = performance.now();

        if (msg.type === 'welcome') {
          this.selfId = typeof msg.id === 'string' ? msg.id : null;
          this.peers.clear();
          const list = Array.isArray(msg.players) ? msg.players : [];
          for (const raw of list) {
            const p = raw as RemotePlayerState;
            if (p?.id && p.id !== this.selfId) {
              this.peers.set(p.id, { ...p, lastSeenMs: now });
            }
          }
          this.onPeersChange();
        } else if (msg.type === 'player_join' || msg.type === 'player_state') {
          const p = msg.player as RemotePlayerState | undefined;
          if (p?.id && p.id !== this.selfId) {
            this.peers.set(p.id, { ...p, lastSeenMs: now });
            if (msg.type === 'player_join') {
              this.onPeersChange();
            }
          }
        } else if (msg.type === 'player_leave') {
          const id = typeof msg.id === 'string' ? msg.id : '';
          if (id && this.peers.delete(id)) {
            this.onPeersChange();
          }
        } else if (msg.type === 'chat') {
          if (typeof msg.text === 'string' && typeof msg.name === 'string') {
            this.onChat({
              id: String(msg.id || ''),
              name: msg.name,
              text: msg.text,
              timestamp: Number(msg.timestamp) || Date.now(),
            });
          }
        }
      } catch {
        // Ignore malformed packet
      }
    };

    ws.onclose = () => {
      this.connected = false;
      this.ws = null;
      this.peers.clear();
      this.onPeersChange();
      if (!this.closed) {
        this.reconnectTimer = window.setTimeout(() => {
          this.connect(initial);
        }, 2500);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  public sendHello(payload: { name: string; heroClass: HeroClass; biome: BiomeId; level: number }) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'hello', ...payload }));
    }
  }

  public sendState(payload: LocalPlayerBroadcast) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'state', ...payload }));
    }
  }

  public sendChat(text: string) {
    const clean = text.trim();
    if (!clean) return;
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'chat', text: clean }));
    }
  }

  public disconnect() {
    this.closed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.peers.clear();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
