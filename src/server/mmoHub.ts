import type { Server as HttpServer } from 'node:http';
import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import type { BiomeId, HeroAnimState, HeroClass } from '../game/rules.ts';

export interface RemotePlayerSnapshot {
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
}

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  player: RemotePlayerSnapshot;
}

function clampCoord(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-45, Math.min(45, num));
}

function sanitizeHeroClass(val: unknown): HeroClass {
  return val === 'arcanist' || val === 'ranger' ? val : 'warden';
}

function sanitizeBiome(val: unknown): BiomeId {
  return val === 'caverns' || val === 'forge' ? val : 'citadel';
}

function sanitizeAnim(val: unknown): HeroAnimState {
  return val === 'run' || val === 'attack' || val === 'block' ? val : 'idle';
}

function sanitizeName(val: unknown): string {
  const str = typeof val === 'string' ? val.trim() : '';
  return (str || 'Мандрівник').slice(0, 28);
}

/**
 * Attaches a free in-memory WebSocket MMO hub on /ws/mmo without disturbing Vite HMR upgrades.
 */
export function attachMmoWebSocketServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Map<string, ConnectedClient>();

  const broadcast = (senderId: string | null, payload: unknown) => {
    const raw = JSON.stringify(payload);
    for (const [id, client] of clients.entries()) {
      if (senderId && id === senderId) continue;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(raw);
      }
    }
  };

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '';
    if (!reqUrl.startsWith('/ws/mmo')) {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    const id = crypto.randomUUID().slice(0, 12);
    const initialPlayer: RemotePlayerSnapshot = {
      id,
      name: 'Мандрівник',
      heroClass: 'warden',
      biome: 'citadel',
      level: 1,
      x: 0,
      z: 10,
      facing: 0,
      anim: 'idle',
      hp: 120,
      maxHp: 120,
    };

    const client: ConnectedClient = { id, ws, player: initialPlayer };
    clients.set(id, client);

    const existingPlayers = Array.from(clients.values())
      .filter((c) => c.id !== id)
      .map((c) => c.player);

    ws.send(
      JSON.stringify({
        type: 'welcome',
        id,
        players: existingPlayers,
      }),
    );

    broadcast(id, {
      type: 'player_join',
      player: initialPlayer,
    });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data)) as Record<string, unknown>;
        if (msg.type === 'hello') {
          client.player.name = sanitizeName(msg.name);
          client.player.heroClass = sanitizeHeroClass(msg.heroClass);
          client.player.biome = sanitizeBiome(msg.biome);
          client.player.level = Math.max(1, Math.min(999, Math.floor(Number(msg.level) || 1)));
          broadcast(id, { type: 'player_state', player: client.player });
        } else if (msg.type === 'state') {
          client.player.x = clampCoord(msg.x);
          client.player.z = clampCoord(msg.z);
          client.player.facing = Number.isFinite(Number(msg.facing)) ? Number(msg.facing) : 0;
          client.player.anim = sanitizeAnim(msg.anim);
          client.player.biome = sanitizeBiome(msg.biome);
          client.player.heroClass = sanitizeHeroClass(msg.heroClass ?? client.player.heroClass);
          if (msg.name) client.player.name = sanitizeName(msg.name);
          client.player.hp = Math.max(0, Math.min(999, Math.round(Number(msg.hp) || client.player.hp)));
          client.player.maxHp = Math.max(1, Math.min(999, Math.round(Number(msg.maxHp) || client.player.maxHp)));
          broadcast(id, { type: 'player_state', player: client.player });
        } else if (msg.type === 'chat') {
          const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 140) : '';
          if (!text) return;
          broadcast(null, {
            type: 'chat',
            id,
            name: client.player.name,
            text,
            timestamp: Date.now(),
          });
        }
      } catch {
        // Ignore malformed client packets
      }
    });

    ws.on('close', () => {
      clients.delete(id);
      broadcast(id, { type: 'player_leave', id });
    });
  });

  return {
    wss,
    getOnlineCount: () => clients.size,
  };
}
