import { describe, expect, it, vi } from 'vitest';
import {
  MultiplayerRoomHub,
  sanitizeChatText,
  sanitizeDisplayName,
  type MultiplayerSocket,
} from './multiplayer.js';

function createMockSocket() {
  return {
    readyState: 1,
    send: vi.fn(),
    close: vi.fn(),
    on: vi.fn(),
  } as unknown as MultiplayerSocket & { send: ReturnType<typeof vi.fn> };
}

describe('MultiplayerRoomHub', () => {
  it('sanitizes display names and chat messages', () => {
    expect(sanitizeDisplayName('  Alice   Smith  ')).toBe('Alice Smith');
    expect(sanitizeDisplayName('   ', 'Guest 1')).toBe('Guest 1');
    expect(sanitizeChatText('  Hello gallery!  ')).toBe('Hello gallery!');
    expect(sanitizeChatText('   ')).toBeNull();
  });

  it('tracks peers, broadcasts poses/chat, and relays WebRTC signals', () => {
    const hub = new MultiplayerRoomHub();
    const s1 = createMockSocket();
    const s2 = createMockSocket();

    const p1 = hub.join('summer-2026', s1, 'Alice');
    const p2 = hub.join('summer-2026', s2, 'Bob');

    expect(hub.getRoomCount('summer-2026')).toBe(2);
    expect(hub.listPeers('summer-2026', p1.id).map((p) => p.id)).toEqual([p2.id]);

    hub.updatePose('summer-2026', p1.id, 1.5, 1.65, -2.0, 0.8);
    expect(s2.send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(s2.send.mock.calls[0][0] as string)).toMatchObject({
      type: 'peer_pose',
      peerId: p1.id,
      x: 1.5,
      z: -2.0,
    });

    hub.broadcastChat('summer-2026', p1.id, 'Love this painting!');
    expect(s1.send).toHaveBeenCalledTimes(1);
    expect(s2.send).toHaveBeenCalledTimes(2);

    hub.relaySignal('summer-2026', p1.id, p2.id, { type: 'offer', sdp: 'v=0...' });
    expect(JSON.parse(s2.send.mock.calls[2][0] as string)).toMatchObject({
      type: 'rtc_signal',
      fromId: p1.id,
      signal: { type: 'offer', sdp: 'v=0...' },
    });

    hub.leave('summer-2026', p1.id);
    expect(hub.getRoomCount('summer-2026')).toBe(1);
  });
});
