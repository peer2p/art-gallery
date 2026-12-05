import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  TransformNode,
  Vector3,
  type Observer,
} from '@babylonjs/core';
import type { MultiplayerAvatarStyle } from '@art-gallery/shared';

export interface RemotePeerState {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  ry: number;
  voiceEnabled: boolean;
}

export interface ChatMessageEvent {
  id: string;
  peerId: string;
  name: string;
  color: string;
  text: string;
  ts: number;
}

export interface MultiplayerManagerCallbacks {
  onPeersChange?: (peers: RemotePeerState[], self: RemotePeerState | null) => void;
  onChatMessage?: (msg: ChatMessageEvent) => void;
  onVoiceStateChange?: (enabled: boolean) => void;
  onConnectionChange?: (connected: boolean) => void;
}

interface AvatarInstance {
  root: TransformNode;
  targetPos: Vector3;
  targetRy: number;
  hasReceivedPose: boolean;
  voiceRing: Mesh;
  labelMat: PBRMaterial;
  labelTex: DynamicTexture;
  state: RemotePeerState;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function buildMultiplayerWsUrl(apiBase: string, slug: string): string {
  const base = apiBase
    ? apiBase.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:').replace(/\/+$/, '')
    : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
  return `${base}/ws/exhibition/${encodeURIComponent(slug)}`;
}

export function computeSpatialVoiceGain(distanceMeters: number, maxDistance = 14): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 1.5) return 1;
  if (distanceMeters >= maxDistance) return 0.05;
  const t = (distanceMeters - 1.5) / (maxDistance - 1.5);
  return Math.max(0.05, Math.min(1, 1 - t * 0.95));
}

export function buildAvatarBodyMeshes(
  peerId: string,
  colorHex: string,
  style: MultiplayerAvatarStyle,
  scene: Scene,
  root: TransformNode,
): void {
  const accentMat = new PBRMaterial(`avatar_mat_${peerId}`, scene);
  accentMat.albedoColor = Color3.FromHexString(colorHex || '#b45309');
  accentMat.roughness = 0.45;
  accentMat.metallic = 0.08;

  if (style === 'minimal') {
    const torso = MeshBuilder.CreateCapsule(
      `avatar_torso_${peerId}`,
      { radius: 0.22, height: 1.15, tessellation: 12 },
      scene,
    );
    torso.position.y = 0.72;
    torso.material = accentMat;
    torso.parent = root;

    const head = MeshBuilder.CreateSphere(`avatar_head_${peerId}`, { diameter: 0.34, segments: 12 }, scene);
    head.position.y = 1.56;
    head.material = accentMat;
    head.parent = root;
  } else if (style === 'visor') {
    // Sleek capsule body + glossy dark front visor on +Z so gaze direction is immediately clear
    const torso = MeshBuilder.CreateCapsule(
      `avatar_torso_${peerId}`,
      { radius: 0.22, height: 1.14, tessellation: 14 },
      scene,
    );
    torso.position.y = 0.72;
    torso.material = accentMat;
    torso.parent = root;

    const head = MeshBuilder.CreateSphere(`avatar_head_${peerId}`, { diameter: 0.36, segments: 16 }, scene);
    head.position.y = 1.56;
    head.material = accentMat;
    head.parent = root;

    const visorMat = new PBRMaterial(`avatar_visor_mat_${peerId}`, scene);
    visorMat.albedoColor = Color3.FromHexString('#111827');
    visorMat.emissiveColor = Color3.FromHexString('#38bdf8');
    visorMat.emissiveIntensity = 0.25;
    visorMat.roughness = 0.12;
    visorMat.metallic = 0.65;

    const visor = MeshBuilder.CreateBox(
      `avatar_visor_${peerId}`,
      { width: 0.24, height: 0.1, depth: 0.08 },
      scene,
    );
    visor.position.set(0, 1.58, 0.155);
    visor.material = visorMat;
    visor.parent = root;
  } else if (style === 'stylized') {
    // Tapered coat torso, shoulders, warm matte head, and expressive minimalist eyes facing +Z
    const coat = MeshBuilder.CreateCylinder(
      `avatar_coat_${peerId}`,
      { diameterTop: 0.34, diameterBottom: 0.46, height: 1.05, tessellation: 16 },
      scene,
    );
    coat.position.y = 0.68;
    coat.material = accentMat;
    coat.parent = root;

    const shoulders = MeshBuilder.CreateCapsule(
      `avatar_shoulders_${peerId}`,
      { radius: 0.13, height: 0.54, tessellation: 12 },
      scene,
    );
    shoulders.rotation.z = Math.PI / 2;
    shoulders.position.y = 1.18;
    shoulders.material = accentMat;
    shoulders.parent = root;

    const headMat = new PBRMaterial(`avatar_head_mat_${peerId}`, scene);
    headMat.albedoColor = Color3.FromHexString('#f3eee7');
    headMat.roughness = 0.6;
    headMat.metallic = 0.02;

    const head = MeshBuilder.CreateSphere(`avatar_head_${peerId}`, { diameter: 0.34, segments: 16 }, scene);
    head.position.y = 1.54;
    head.material = headMat;
    head.parent = root;

    const eyeMat = new PBRMaterial(`avatar_eye_mat_${peerId}`, scene);
    eyeMat.albedoColor = Color3.FromHexString('#18181b');
    eyeMat.roughness = 0.2;
    eyeMat.metallic = 0.1;

    for (const side of [-1, 1]) {
      const eye = MeshBuilder.CreateSphere(`avatar_eye_${side}_${peerId}`, { diameter: 0.055, segments: 10 }, scene);
      eye.position.set(side * 0.068, 1.56, 0.152);
      eye.material = eyeMat;
      eye.parent = root;
    }

    const nose = MeshBuilder.CreateBox(`avatar_nose_${peerId}`, { width: 0.032, height: 0.05, depth: 0.04 }, scene);
    nose.position.set(0, 1.515, 0.172);
    nose.material = headMat;
    nose.parent = root;
  } else {
    // wooden_mannequin: warm beechwood artist figure + accent collar + front face plate on +Z
    const woodMat = new PBRMaterial(`avatar_wood_mat_${peerId}`, scene);
    woodMat.albedoColor = Color3.FromHexString('#d6b48a');
    woodMat.roughness = 0.52;
    woodMat.metallic = 0.02;

    const jointMat = new PBRMaterial(`avatar_joint_mat_${peerId}`, scene);
    jointMat.albedoColor = Color3.FromHexString('#a37d52');
    jointMat.roughness = 0.58;
    jointMat.metallic = 0.05;

    const chest = MeshBuilder.CreateCylinder(
      `avatar_chest_${peerId}`,
      { diameterTop: 0.36, diameterBottom: 0.24, height: 0.56, tessellation: 14 },
      scene,
    );
    chest.position.y = 1.02;
    chest.material = woodMat;
    chest.parent = root;

    const waist = MeshBuilder.CreateSphere(`avatar_waist_${peerId}`, { diameter: 0.22, segments: 12 }, scene);
    waist.position.y = 0.72;
    waist.material = jointMat;
    waist.parent = root;

    const base = MeshBuilder.CreateCylinder(
      `avatar_base_${peerId}`,
      { diameterTop: 0.26, diameterBottom: 0.34, height: 0.48, tessellation: 14 },
      scene,
    );
    base.position.y = 0.44;
    base.material = woodMat;
    base.parent = root;

    const collar = MeshBuilder.CreateTorus(
      `avatar_collar_${peerId}`,
      { diameter: 0.26, thickness: 0.055, tessellation: 18 },
      scene,
    );
    collar.position.y = 1.32;
    collar.material = accentMat;
    collar.parent = root;

    const head = MeshBuilder.CreateSphere(`avatar_head_${peerId}`, { diameter: 0.33, segments: 16 }, scene);
    head.scaling.set(0.92, 1.12, 0.96);
    head.position.y = 1.56;
    head.material = woodMat;
    head.parent = root;

    const faceMarker = MeshBuilder.CreateBox(
      `avatar_face_${peerId}`,
      { width: 0.16, height: 0.055, depth: 0.05 },
      scene,
    );
    faceMarker.position.set(0, 1.58, 0.155);
    faceMarker.material = accentMat;
    faceMarker.parent = root;
  }

  for (const m of root.getChildMeshes()) {
    m.isPickable = false;
  }
}

export class MultiplayerManager {
  private ws: WebSocket | null = null;
  private self: RemotePeerState | null = null;
  private readonly avatars = new Map<string, AvatarInstance>();
  private readonly peerConnections = new Map<string, RTCPeerConnection>();
  private readonly remoteAudios = new Map<string, HTMLAudioElement>();
  private localStream: MediaStream | null = null;
  private voiceEnabled = false;
  private poseInterval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private renderObserver: Observer<Scene> | null = null;
  private lastSentPose = { x: NaN, y: NaN, z: NaN, ry: NaN };
  private disposed = false;

  constructor(
    private readonly scene: Scene,
    private readonly slug: string,
    private readonly apiBase: string,
    private readonly getCameraPose: () => { x: number; y: number; z: number; ry: number },
    private readonly callbacks: MultiplayerManagerCallbacks = {},
    private readonly avatarStyle: MultiplayerAvatarStyle = 'minimal',
  ) {}

  public connect(): void {
    if (this.disposed || typeof WebSocket === 'undefined') return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const url = buildMultiplayerWsUrl(this.apiBase, this.slug);
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      this.handleServerMessage(msg);
    };

    ws.onopen = () => {
      this.callbacks.onConnectionChange?.(true);
      this.lastSentPose = { x: NaN, y: NaN, z: NaN, ry: NaN };
      this.sendPoseIfMoved();
      if (this.poseInterval) clearInterval(this.poseInterval);
      this.poseInterval = setInterval(() => this.sendPoseIfMoved(), 100);
    };

    ws.onclose = (ev) => {
      this.callbacks.onConnectionChange?.(false);
      if (this.poseInterval) {
        clearInterval(this.poseInterval);
        this.poseInterval = null;
      }
      // Auto-reconnect unless explicitly closed by server policy (4003/4004/4008) or disposed
      if (!this.disposed && ev.code !== 4003 && ev.code !== 4004 && ev.code !== 4008) {
        this.reconnectTimer = setTimeout(() => {
          if (!this.disposed) this.connect();
        }, 2500);
      }
    };

    if (!this.renderObserver) {
      this.renderObserver = this.scene.onBeforeRenderObservable.add(() => {
        const localPose = this.getCameraPose();
        const localVec = new Vector3(localPose.x, localPose.y, localPose.z);
        for (const av of this.avatars.values()) {
          av.root.position = Vector3.Lerp(av.root.position, av.targetPos, 0.22);
          const angleDiff = Math.atan2(
            Math.sin(av.targetRy - av.root.rotation.y),
            Math.cos(av.targetRy - av.root.rotation.y),
          );
          av.root.rotation.y += angleDiff * 0.22;
          av.voiceRing.isVisible = av.state.voiceEnabled;
          const audio = this.remoteAudios.get(av.state.id);
          if (audio) {
            const dist = Vector3.Distance(localVec, av.root.position);
            audio.volume = computeSpatialVoiceGain(dist);
          }
        }
      });
    }
  }

  public setDisplayName(name: string): void {
    const trimmed = name.trim();
    if (!trimmed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'name', name: trimmed }));
  }

  public sendChat(text: string): void {
    const trimmed = text.trim();
    if (!trimmed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'chat', text: trimmed }));
  }

  public async toggleVoice(): Promise<boolean> {
    if (this.voiceEnabled) {
      this.stopVoice();
      return false;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      throw new Error('Voice chat not supported');
    }
    this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    this.voiceEnabled = true;
    this.ws?.send(JSON.stringify({ type: 'voice_state', enabled: true }));
    this.callbacks.onVoiceStateChange?.(true);

    // Initiate WebRTC offers to all currently connected peers
    for (const peerId of this.avatars.keys()) {
      await this.initiatePeerConnection(peerId);
    }
    return true;
  }

  public stopVoice(): void {
    this.voiceEnabled = false;
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) track.stop();
      this.localStream = null;
    }
    for (const pc of this.peerConnections.values()) pc.close();
    this.peerConnections.clear();
    for (const audio of this.remoteAudios.values()) {
      audio.pause();
      audio.srcObject = null;
    }
    this.remoteAudios.clear();
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'voice_state', enabled: false }));
    }
    this.callbacks.onVoiceStateChange?.(false);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopVoice();
    if (this.poseInterval) {
      clearInterval(this.poseInterval);
      this.poseInterval = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.renderObserver) {
      this.scene.onBeforeRenderObservable.remove(this.renderObserver);
      this.renderObserver = null;
    }
    this.ws?.close();
    this.ws = null;
    for (const av of this.avatars.values()) {
      av.labelTex.dispose();
      av.labelMat.dispose();
      av.root.dispose();
    }
    this.avatars.clear();
  }

  private sendPoseIfMoved(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pose = this.getCameraPose();
    const dx = Math.abs(pose.x - this.lastSentPose.x);
    const dz = Math.abs(pose.z - this.lastSentPose.z);
    const dry = Math.abs(pose.ry - this.lastSentPose.ry);
    if (Number.isNaN(this.lastSentPose.x) || dx > 0.02 || dz > 0.02 || dry > 0.02) {
      this.lastSentPose = { ...pose };
      this.ws.send(
        JSON.stringify({
          type: 'pose',
          x: Number(pose.x.toFixed(3)),
          y: Number(pose.y.toFixed(3)),
          z: Number(pose.z.toFixed(3)),
          ry: Number(pose.ry.toFixed(3)),
        }),
      );
    }
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    const type = msg.type;
    if (type === 'welcome') {
      this.self = msg.self as RemotePeerState;
      const peers = (msg.peers as RemotePeerState[]) ?? [];
      for (const peer of peers) this.upsertAvatar(peer);
      this.emitPeers();
      this.lastSentPose = { x: NaN, y: NaN, z: NaN, ry: NaN };
      this.sendPoseIfMoved();
    } else if (type === 'peer_joined') {
      const peer = msg.peer as RemotePeerState;
      this.upsertAvatar(peer);
      this.emitPeers();
      if (this.voiceEnabled) {
        void this.initiatePeerConnection(peer.id);
      }
    } else if (type === 'peer_updated') {
      const peer = msg.peer as RemotePeerState;
      if (this.self && peer.id === this.self.id) {
        this.self = peer;
      } else {
        this.upsertAvatar(peer);
      }
      this.emitPeers();
    } else if (type === 'peer_pose') {
      const av = this.avatars.get(String(msg.peerId));
      if (av) {
        const nx = Number(msg.x) || 0;
        const nz = Number(msg.z) || 0;
        const nry = Number(msg.ry) || 0;
        av.targetPos.set(nx, 0, nz);
        av.targetRy = nry;
        if (!av.hasReceivedPose) {
          av.hasReceivedPose = true;
          av.root.position.set(nx, 0, nz);
          av.root.rotation.y = nry;
        }
      }
    } else if (type === 'peer_left') {
      const id = String(msg.peerId);
      const av = this.avatars.get(id);
      if (av) {
        av.labelTex.dispose();
        av.labelMat.dispose();
        av.root.dispose();
        this.avatars.delete(id);
      }
      this.peerConnections.get(id)?.close();
      this.peerConnections.delete(id);
      const audio = this.remoteAudios.get(id);
      if (audio) {
        audio.pause();
        audio.srcObject = null;
        this.remoteAudios.delete(id);
      }
      this.emitPeers();
    } else if (type === 'chat') {
      this.callbacks.onChatMessage?.(msg as unknown as ChatMessageEvent);
    } else if (type === 'rtc_signal') {
      void this.handleRtcSignal(String(msg.fromId), msg.signal as Record<string, unknown>);
    }
  }

  private upsertAvatar(peer: RemotePeerState): void {
    const existing = this.avatars.get(peer.id);
    if (existing) {
      const nameChanged = existing.state.name !== peer.name;
      existing.state = { ...peer };
      if (nameChanged) {
        this.drawNameplate(existing.labelTex, peer.name, peer.color);
      }
      return;
    }

    const root = new TransformNode(`avatar_${peer.id}`, this.scene);
    root.position = new Vector3(peer.x, 0, peer.z);
    root.rotation.y = peer.ry || 0;

    buildAvatarBodyMeshes(peer.id, peer.color || '#b45309', this.avatarStyle, this.scene, root);

    const voiceRing = MeshBuilder.CreateTorus(
      `avatar_voice_${peer.id}`,
      { diameter: 0.52, thickness: 0.03, tessellation: 20 },
      this.scene,
    );
    voiceRing.position.y = 1.56;
    const ringMat = new PBRMaterial(`avatar_voice_mat_${peer.id}`, this.scene);
    ringMat.albedoColor = Color3.FromHexString('#22c55e');
    ringMat.emissiveColor = Color3.FromHexString('#22c55e');
    ringMat.emissiveIntensity = 1.2;
    voiceRing.material = ringMat;
    voiceRing.isVisible = peer.voiceEnabled;
    voiceRing.parent = root;

    const labelTex = new DynamicTexture(`avatar_lbl_tex_${peer.id}`, { width: 512, height: 128 }, this.scene, true);
    labelTex.hasAlpha = true;
    this.drawNameplate(labelTex, peer.name, peer.color);
    const labelMat = new PBRMaterial(`avatar_lbl_mat_${peer.id}`, this.scene);
    labelMat.albedoTexture = labelTex;
    labelMat.albedoColor = Color3.White();
    labelMat.useAlphaFromAlbedoTexture = true;
    labelMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    labelMat.unlit = true;
    labelMat.backFaceCulling = false;

    const labelPlane = MeshBuilder.CreatePlane(`avatar_lbl_${peer.id}`, { width: 1.0, height: 0.25 }, this.scene);
    labelPlane.position.y = 1.98;
    labelPlane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    labelPlane.material = labelMat;
    labelPlane.parent = root;

    voiceRing.isPickable = false;
    labelPlane.isPickable = false;

    this.avatars.set(peer.id, {
      root,
      targetPos: new Vector3(peer.x, 0, peer.z),
      targetRy: peer.ry,
      hasReceivedPose: peer.x !== 0 || peer.z !== 0,
      voiceRing,
      labelMat,
      labelTex,
      state: { ...peer },
    });
  }

  private drawNameplate(tex: DynamicTexture, name: string, color: string): void {
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, 512, 128);
    ctx.font = '700 44px system-ui, -apple-system, sans-serif';
    const label = name.slice(0, 20);
    const measuredWidth = ctx.measureText(label).width;
    const x = Math.max(8, (512 - measuredWidth) / 2);
    // Subtle dark halo for legibility on light or dark gallery walls without any box background
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = color || '#b45309';
    ctx.fillText(label, x, 78);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    tex.update();
  }

  private getOrCreatePeerConnection(peerId: string): RTCPeerConnection {
    let pc = this.peerConnections.get(peerId);
    if (pc) return pc;

    pc = new RTCPeerConnection({ iceServers: DEFAULT_ICE_SERVERS });
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'rtc_signal', targetId: peerId, signal: { candidate: ev.candidate } }));
      }
    };

    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (!remoteStream) return;
      let audio = this.remoteAudios.get(peerId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        this.remoteAudios.set(peerId, audio);
      }
      audio.srcObject = remoteStream;
      void audio.play().catch(() => {});
    };

    this.peerConnections.set(peerId, pc);
    return pc;
  }

  private async initiatePeerConnection(peerId: string): Promise<void> {
    const pc = this.getOrCreatePeerConnection(peerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'rtc_signal', targetId: peerId, signal: { sdp: pc.localDescription } }));
    }
  }

  private async handleRtcSignal(fromId: string, signal: Record<string, unknown>): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    const pc = this.getOrCreatePeerConnection(fromId);
    if (signal.sdp) {
      const desc = signal.sdp as RTCSessionDescriptionInit;
      await pc.setRemoteDescription(new RTCSessionDescription(desc));
      if (desc.type === 'offer') {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'rtc_signal', targetId: fromId, signal: { sdp: pc.localDescription } }));
        }
      }
    } else if (signal.candidate) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate as RTCIceCandidateInit));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }

  private emitPeers(): void {
    const peers = Array.from(this.avatars.values()).map((a) => a.state);
    this.callbacks.onPeersChange?.(peers, this.self);
  }
}
