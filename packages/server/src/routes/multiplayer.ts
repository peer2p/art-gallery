import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  exhibitionAccessCookieName,
  isAuthorizedAdminRequest,
  verifyExhibitionAccessToken,
} from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { exhibitions } from '../db/schema.js';

export interface MultiplayerPeer {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  ry: number;
  voiceEnabled: boolean;
}

export interface MultiplayerSocket {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
}

interface ConnectedPeer extends MultiplayerPeer {
  socket: MultiplayerSocket;
}

const AVATAR_PALETTE = [
  '#b45309',
  '#1d4ed8',
  '#0f766e',
  '#7e22ce',
  '#be123c',
  '#4d7c0f',
  '#0369a1',
  '#a16207',
];

export function sanitizeDisplayName(raw: unknown, fallback = 'Guest'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.replace(/\s+/g, ' ').trim().slice(0, 40);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizeChatText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 500);
  return trimmed.length > 0 ? trimmed : null;
}

export class MultiplayerRoomHub {
  private readonly rooms = new Map<string, Map<string, ConnectedPeer>>();

  public getRoomCount(slug: string): number {
    return this.rooms.get(slug)?.size ?? 0;
  }

  public join(slug: string, socket: MultiplayerSocket, initialName?: string): MultiplayerPeer {
    let room = this.rooms.get(slug);
    if (!room) {
      room = new Map();
      this.rooms.set(slug, room);
    }

    const id = crypto.randomUUID().slice(0, 12);
    const color = AVATAR_PALETTE[room.size % AVATAR_PALETTE.length];
    const peer: ConnectedPeer = {
      id,
      name: sanitizeDisplayName(initialName, `Guest ${room.size + 1}`),
      color,
      x: 0,
      y: 1.65,
      z: 0,
      ry: 0,
      voiceEnabled: false,
      socket,
    };
    room.set(id, peer);
    return this.toPublicPeer(peer);
  }

  public leave(slug: string, peerId: string): void {
    const room = this.rooms.get(slug);
    if (!room) return;
    room.delete(peerId);
    if (room.size === 0) {
      this.rooms.delete(slug);
      return;
    }
    this.broadcast(slug, { type: 'peer_left', peerId }, peerId);
  }

  public listPeers(slug: string, excludeId?: string): MultiplayerPeer[] {
    const room = this.rooms.get(slug);
    if (!room) return [];
    const list: MultiplayerPeer[] = [];
    for (const p of room.values()) {
      if (p.id !== excludeId) list.push(this.toPublicPeer(p));
    }
    return list;
  }

  public updatePose(slug: string, peerId: string, x: number, y: number, z: number, ry: number): void {
    const peer = this.rooms.get(slug)?.get(peerId);
    if (!peer) return;
    peer.x = Number.isFinite(x) ? x : peer.x;
    peer.y = Number.isFinite(y) ? y : peer.y;
    peer.z = Number.isFinite(z) ? z : peer.z;
    peer.ry = Number.isFinite(ry) ? ry : peer.ry;
    this.broadcast(slug, { type: 'peer_pose', peerId, x: peer.x, y: peer.y, z: peer.z, ry: peer.ry }, peerId);
  }

  public updateName(slug: string, peerId: string, rawName: unknown): void {
    const peer = this.rooms.get(slug)?.get(peerId);
    if (!peer) return;
    peer.name = sanitizeDisplayName(rawName, peer.name);
    this.broadcast(slug, { type: 'peer_updated', peer: this.toPublicPeer(peer) });
  }

  public updateVoice(slug: string, peerId: string, enabled: boolean): void {
    const peer = this.rooms.get(slug)?.get(peerId);
    if (!peer) return;
    peer.voiceEnabled = Boolean(enabled);
    this.broadcast(slug, { type: 'peer_updated', peer: this.toPublicPeer(peer) });
  }

  public broadcastChat(slug: string, peerId: string, rawText: unknown): void {
    const peer = this.rooms.get(slug)?.get(peerId);
    const text = sanitizeChatText(rawText);
    if (!peer || !text) return;
    this.broadcast(slug, {
      type: 'chat',
      id: crypto.randomUUID().slice(0, 12),
      peerId: peer.id,
      name: peer.name,
      color: peer.color,
      text,
      ts: Date.now(),
    });
  }

  public relaySignal(slug: string, fromId: string, targetId: string, signal: unknown): void {
    const target = this.rooms.get(slug)?.get(targetId);
    if (!target || target.socket.readyState !== 1) return;
    target.socket.send(JSON.stringify({ type: 'rtc_signal', fromId, signal }));
  }

  public broadcast(slug: string, payload: Record<string, unknown>, excludeId?: string): void {
    const room = this.rooms.get(slug);
    if (!room) return;
    const encoded = JSON.stringify(payload);
    for (const peer of room.values()) {
      if (excludeId && peer.id === excludeId) continue;
      if (peer.socket.readyState === 1) {
        peer.socket.send(encoded);
      }
    }
  }

  private toPublicPeer(p: ConnectedPeer): MultiplayerPeer {
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      x: p.x,
      y: p.y,
      z: p.z,
      ry: p.ry,
      voiceEnabled: p.voiceEnabled,
    };
  }
}

export function registerMultiplayerRoutes(
  app: FastifyInstance,
  db: Database,
  config: AppConfig,
): MultiplayerRoomHub {
  const hub = new MultiplayerRoomHub();

  app.get<{ Params: { slug: string }; Querystring: { name?: string } }>(
    '/ws/exhibition/:slug',
    { websocket: true },
    async (socket, request) => {
      const slug = request.params.slug;
      const [exhibition] = await db
        .select()
        .from(exhibitions)
        .where(eq(exhibitions.slug, slug))
        .limit(1);

      if (!exhibition || exhibition.status !== 'published') {
        socket.close(4004, 'Exhibition not found');
        return;
      }

      if (exhibition.visibility === 'password' && exhibition.accessCodeHash) {
        const cookieName = exhibitionAccessCookieName(exhibition.id);
        const token = request.cookies[cookieName];
        const unlocked =
          isAuthorizedAdminRequest(request, config) ||
          verifyExhibitionAccessToken(token, exhibition.id, exhibition.accessCodeHash, config.SESSION_SECRET);
        if (!unlocked) {
          socket.close(4003, 'Password required');
          return;
        }
      }

      const mp = exhibition.sceneConfig?.multiplayer;
      if (!mp?.enabled) {
        socket.close(4003, 'Multiplayer is disabled for this exhibition');
        return;
      }

      const maxParticipants = Math.max(2, Math.min(100, mp.maxParticipants ?? 20));
      if (hub.getRoomCount(slug) >= maxParticipants) {
        socket.close(4008, 'Exhibition room is full');
        return;
      }

      const ws = socket as unknown as MultiplayerSocket;
      const allowChat = mp.allowChat !== false;
      const allowVoice = mp.allowVoice === true;
      const self = hub.join(slug, ws, request.query?.name);

      ws.send(
        JSON.stringify({
          type: 'welcome',
          self,
          peers: hub.listPeers(slug, self.id),
          config: { allowChat, allowVoice, maxParticipants },
        }),
      );
      hub.broadcast(slug, { type: 'peer_joined', peer: self }, self.id);

      ws.on('message', (raw: unknown) => {
        let msg: Record<string, unknown>;
        try {
          const text = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
          msg = JSON.parse(text) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = msg.type;
        if (type === 'pose') {
          hub.updatePose(slug, self.id, Number(msg.x), Number(msg.y), Number(msg.z), Number(msg.ry));
        } else if (type === 'name') {
          hub.updateName(slug, self.id, msg.name);
        } else if (type === 'chat' && allowChat) {
          hub.broadcastChat(slug, self.id, msg.text);
        } else if (type === 'voice_state' && allowVoice) {
          hub.updateVoice(slug, self.id, Boolean(msg.enabled));
        } else if (type === 'rtc_signal' && allowVoice && typeof msg.targetId === 'string') {
          hub.relaySignal(slug, self.id, msg.targetId, msg.signal);
        }
      });

      ws.on('close', () => {
        hub.leave(slug, self.id);
      });
    },
  );

  return hub;
}
