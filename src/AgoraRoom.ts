import type { IAgoraRTC, IAgoraRTCClient, ILocalAudioTrack, ILocalVideoTrack, IRemoteAudioTrack, IRemoteVideoTrack, IMicrophoneAudioTrack, ICameraVideoTrack } from 'agora-rtc-sdk-ng';
import { RoomEvent } from 'livekit-client';
import { api } from './api';
import type { CallSession } from './types';

export interface PlayableTrack {
  sid?: string;
  attach(element: HTMLMediaElement): unknown;
  detach(element: HTMLMediaElement): unknown;
}
export interface RtcParticipant {
  identity: string;
  name?: string;
  trackPublications: ReadonlyMap<string, { trackSid: string; kind: string; isMuted: boolean; track?: PlayableTrack }>;
}

function playable(track: ILocalAudioTrack | ILocalVideoTrack | IRemoteAudioTrack | IRemoteVideoTrack): PlayableTrack {
  return {
    sid: track.getTrackId(),
    attach(element) { element.srcObject = new MediaStream([track.getMediaStreamTrack()]); return element.play(); },
    detach(element) { element.pause(); element.srcObject = null; },
  };
}

/** Integra o token Agora que o serviço pode devolver; não trata esse token como JWT LiveKit. */
export class AgoraRoom {
  readonly activeSpeakers = new Set<string>();
  readonly remoteParticipants = new Map<string, RtcParticipant>();
  readonly localParticipant;
  private listeners = new Map<string, Set<() => void>>();
  private sdk?: IAgoraRTC;
  private client?: IAgoraRTCClient;
  private mic?: IMicrophoneAudioTrack;
  private camera?: ICameraVideoTrack;
  private microphoneEnabled = false;
  private cameraEnabled = false;
  private externalVideo?: ILocalVideoTrack;
  private externalVideoRaw?: MediaStreamTrack;
  private externalAudioRaw?: MediaStreamTrack;
  private outputAudio?: ILocalAudioTrack;
  private mixedAudio?: ILocalAudioTrack;
  private context?: AudioContext;
  private disposed = false;
  private names = new Map<string, string>();

  constructor(private call: CallSession) {
    call.participants?.forEach(p => { if (p.userProfile?.nickname) this.names.set(String(p.channelUid), p.userProfile.nickname); });
    this.localParticipant = {
      identity: String(call.channelUid), name: 'Você',
      trackPublications: new Map<string, { trackSid: string; kind: string; isMuted: boolean; track?: PlayableTrack }>(),
      setMicrophoneEnabled: (enabled: boolean) => this.setMicrophone(enabled),
      setCameraEnabled: (enabled: boolean) => this.setCamera(enabled),
      publishTrack: (track: MediaStreamTrack, _options?: { source?: string; name?: string }) => this.publishExternal(track),
      unpublishTrack: (track: MediaStreamTrack) => this.unpublishExternal(track),
    };
  }

  on(event: string, callback: () => void) {
    const listeners = this.listeners.get(event) || new Set(); listeners.add(callback); this.listeners.set(event, listeners); return this;
  }
  removeAllListeners() { this.listeners.clear(); }
  private emit(event: string) { if (!this.disposed) this.listeners.get(event)?.forEach(callback => callback()); }

  async connect(_url: string, token: string) {
    const { default: sdk } = await import('agora-rtc-sdk-ng');
    if (this.disposed) return;
    sdk.setLogLevel(4); // Não registrar informações de sessão, tokens nem nomes de canais.
    sdk.disableLogUpload();
    if (!sdk.checkSystemRequirements()) throw new Error('Este navegador não suporta as chamadas Agora. Use Chrome ou Edge atualizados.');
    if (!this.call.appId || !this.call.channelName || this.call.channelUid === undefined) throw new Error('Credenciais Agora incompletas.');
    this.sdk = sdk;
    const codecs = await sdk.getSupportedCodec();
    if (this.disposed) return;
    const client = sdk.createClient({ mode: 'live', codec: codecs.video.includes('H264') ? 'h264' : 'vp8' }); this.client = client;
    client.on('user-published', async (user, mediaType) => {
      try { await client.subscribe(user, mediaType); this.refreshRemote(); }
      catch { this.emit(RoomEvent.TrackSubscriptionFailed); }
    });
    client.on('volume-indicator', volumes => {
      this.activeSpeakers.clear();
      for (const item of volumes) {
        if (item.level <= 5) continue;
        const id = item.uid === 0 ? String(this.call.channelUid) : String(item.uid);
        if (id !== String(this.call.channelUid) || this.microphoneEnabled) this.activeSpeakers.add(id);
      }
      this.emit(RoomEvent.ActiveSpeakersChanged);
    });
    client.on('user-unpublished', user => {
      this.activeSpeakers.delete(String(user.uid)); this.emit(RoomEvent.ActiveSpeakersChanged); this.refreshRemote();
    });
    client.on('user-left', user => { this.remoteParticipants.delete(String(user.uid)); this.activeSpeakers.delete(String(user.uid)); this.emit(RoomEvent.ActiveSpeakersChanged); this.emit(RoomEvent.ParticipantDisconnected); });
    client.on('user-joined', () => this.refreshRemote());
    client.on('connection-state-change', state => {
      if (state === 'RECONNECTING') this.emit(RoomEvent.Reconnecting);
      if (state === 'CONNECTED') this.emit(RoomEvent.Reconnected);
      if (state === 'DISCONNECTED') this.emit(RoomEvent.Disconnected);
    });
    client.on('token-privilege-will-expire', () => {
      api<{ token: string }>('/rtc/token', { method: 'POST', body: {} })
        .then(data => this.disposed ? undefined : client.renewToken(data.token))
        .catch(() => { void this.disconnect(); });
    });
    await client.setClientRole(this.call.audience ? 'audience' : 'host');
    await client.join(this.call.appId, this.call.channelName, token, this.call.channelUid);
    if (this.disposed) { await client.leave(); return; }
    client.enableAudioVolumeIndicator();
    this.refreshRemote();
  }

  private refreshRemote() {
    if (!this.client || this.disposed) return;
    this.remoteParticipants.clear();
    for (const user of this.client.remoteUsers) {
      const id = String(user.uid);
      const publications = new Map();
      if (user.videoTrack) publications.set(`v-${id}`, { trackSid: `v-${id}`, kind: 'video', isMuted: !user.hasVideo, track: playable(user.videoTrack) });
      if (user.audioTrack) publications.set(`a-${id}`, { trackSid: `a-${id}`, kind: 'audio', isMuted: !user.hasAudio, track: playable(user.audioTrack) });
      this.remoteParticipants.set(id, { identity: id, name: this.names.get(id) || `Participante ${id}`, trackPublications: publications });
    }
    this.emit(RoomEvent.TrackSubscribed);
  }

  private refreshLocal() {
    const publications = this.localParticipant.trackPublications; publications.clear();
    const video = this.externalVideo || this.camera;
    if (video) publications.set('local-video', { trackSid: 'local-video', kind: 'video', isMuted: !this.externalVideo && !this.cameraEnabled, track: playable(video) });
    this.emit(RoomEvent.LocalTrackPublished);
  }

  private async setMicrophone(enabled: boolean) {
    if (!enabled) {
      this.microphoneEnabled = false;
      const track = this.mic; this.mic = undefined; track?.close();
      if (!this.disposed) await this.rebuildAudio().catch(() => {});
      return;
    }
    if (!this.sdk || !this.client || this.disposed) throw new Error('A chamada não está conectada.');
    if (this.call.audience) throw new Error('Entre como apresentador para usar o microfone.');
    const track = this.mic || await this.sdk.createMicrophoneAudioTrack({ AEC: true, ANS: true, AGC: true });
    if (this.disposed) { track.close(); throw new DOMException('A sala foi encerrada.', 'AbortError'); }
    this.mic = track;
    try {
      await track.setEnabled(true); this.microphoneEnabled = true;
      await this.rebuildAudio();
    } catch (error) {
      this.microphoneEnabled = false; this.mic = undefined; track.close();
      const output = this.outputAudio; this.outputAudio = undefined;
      this.mixedAudio?.close(); this.mixedAudio = undefined;
      await this.context?.close().catch(() => {}); this.context = undefined;
      if (output) await this.client.unpublish(output).catch(() => {});
      throw error;
    }
  }

  private async setCamera(enabled: boolean) {
    if (!enabled) {
      this.cameraEnabled = false;
      const track = this.camera; this.camera = undefined; track?.close();
      if (track && this.client) await this.client.unpublish(track).catch(() => {});
      this.refreshLocal(); return;
    }
    if (!this.sdk || !this.client || this.disposed) throw new Error('A chamada não está conectada.');
    if (this.call.audience) throw new Error('Entre como apresentador para usar a câmera.');
    const track = this.camera || await this.sdk.createCameraVideoTrack({ encoderConfig: '480p_1' });
    if (this.disposed) { track.close(); throw new DOMException('A sala foi encerrada.', 'AbortError'); }
    const newlyCreated = !this.camera; this.camera = track;
    try {
      if (newlyCreated) await this.client.publish(track);
      await track.setEnabled(true); this.cameraEnabled = true; this.refreshLocal();
    } catch (error) {
      this.cameraEnabled = false; this.camera = undefined; track.close();
      await this.client.unpublish(track).catch(() => {}); this.refreshLocal();
      throw error;
    }
  }

  private async rebuildAudio() {
    if (!this.client || !this.sdk || this.disposed) return;
    const previous = this.outputAudio; this.outputAudio = undefined;
    try { if (previous) await this.client.unpublish(previous); }
    finally {
      this.mixedAudio?.close(); this.mixedAudio = undefined;
      await this.context?.close().catch(() => {}); this.context = undefined;
    }
    if (this.externalAudioRaw) {
      const context = new AudioContext(); this.context = context;
      const destination = context.createMediaStreamDestination();
      context.createMediaStreamSource(new MediaStream([this.externalAudioRaw])).connect(destination);
      if (this.microphoneEnabled && this.mic) context.createMediaStreamSource(new MediaStream([this.mic.getMediaStreamTrack()])).connect(destination);
      await context.resume();
      this.mixedAudio = this.sdk.createCustomAudioTrack({ mediaStreamTrack: destination.stream.getAudioTracks()[0] });
      this.outputAudio = this.mixedAudio;
    } else if (this.mic && this.microphoneEnabled) this.outputAudio = this.mic;
    if (this.outputAudio) await this.client.publish(this.outputAudio);
  }

  private async publishExternal(track: MediaStreamTrack) {
    if (!this.sdk || !this.client || this.disposed) throw new Error('A chamada não está conectada.');
    if (track.kind === 'video') {
      if (this.camera) await this.client.unpublish(this.camera);
      this.externalVideoRaw = track;
      this.externalVideo = this.sdk.createCustomVideoTrack({ mediaStreamTrack: track, optimizationMode: 'detail' });
      await this.externalVideo.setEncoderConfiguration('720p_1');
      await this.client.publish(this.externalVideo); this.refreshLocal();
    } else { this.externalAudioRaw = track; await this.rebuildAudio(); }
  }

  private async unpublishExternal(track: MediaStreamTrack) {
    if (!this.client) return;
    if (track === this.externalVideoRaw && this.externalVideo) {
      await this.client.unpublish(this.externalVideo); this.externalVideo.close(); this.externalVideo = undefined; this.externalVideoRaw = undefined; this.refreshLocal();
    } else if (track === this.externalAudioRaw) { this.externalAudioRaw = undefined; await this.rebuildAudio(); }
  }

  async startAudio() {
    await this.context?.resume();
    await Promise.all([...document.querySelectorAll<HTMLAudioElement>('audio[data-call-audio]')].map(element => element.play()));
  }

  async disconnect() {
    this.disposed = true;
    this.mic?.close(); this.camera?.close(); this.externalVideo?.close(); this.mixedAudio?.close();
    this.externalVideoRaw?.stop(); this.externalAudioRaw?.stop();
    await this.context?.close().catch(() => {});
    this.client?.removeAllListeners();
    await this.client?.leave();
    this.activeSpeakers.clear(); this.remoteParticipants.clear(); this.localParticipant.trackPublications.clear();
  }
}
