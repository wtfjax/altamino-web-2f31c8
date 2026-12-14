import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
import { AgoraRoom, type PlayableTrack, type RtcParticipant } from './AgoraRoom';
import { Mic, MicOff, Video, VideoOff, PhoneOff, Volume2, Film, Play, Plus, X, LoaderCircle, Upload, AlertCircle, ListVideo, ChevronDown } from 'lucide-react';
import { api, safeUrl } from './api';
import type { CallSession, Packet, Playlist, PlayItem, ChannelUser } from './types';
import { mediaFailure, roomConnectionFailure } from './media-errors.js';
import { activeSpeakerIdentities } from './call-roster.js';
import { connectWithIceFallback } from './rtc-connect.js';
import { callTermination, matchesCallRoom } from './call-events.js';
import { startRtcLifecycle, rtcDisconnectIssue } from './rtc-lifecycle.js';
import { observeRtc } from './rtc-diagnostics.js';
import { installRtcHandshake } from './rtc-handshake.js';

type Tile = { id: string; name: string; track?: PlayableTrack; local: boolean };

function Media({ track, local, audio = false, onPlaybackBlocked }: { track: PlayableTrack; local: boolean; audio?: boolean; onPlaybackBlocked?: () => void }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const blocked = useRef(onPlaybackBlocked); blocked.current = onPlaybackBlocked;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const attached = track.attach(element);
    if (attached instanceof Promise) void attached.catch(() => blocked.current?.());
    return () => { track.detach(element); };
  }, [track]);
  return audio ? <audio ref={ref} autoPlay data-call-audio /> : <video ref={ref} autoPlay playsInline muted={local} />;
}

export interface CallControls { toggleMicrophone: () => void; startAudio: () => void; reconnect: () => void }

export default function CallPanel({ call, packet, onEnd, onNotice, onRequestPresenter, minimized = false, onMinimize, controlsRef, onMicrophoneState, onConnectionState, onMediaError, onReconnect, onReload, onRemoteAudioState, onSpeakingChanged, presence = [], ownUid }: {
  call: CallSession; packet?: Packet; onEnd: () => void; onNotice: (text: string) => void; onRequestPresenter: () => void;
  minimized?: boolean; onMinimize: () => void; controlsRef?: Ref<CallControls>; onMicrophoneState: (enabled: boolean) => void; onConnectionState: (connected: boolean) => void;
  onSpeakingChanged: (identities: string[]) => void;
  presence?: ChannelUser[]; ownUid: string; onRemoteAudioState: (available: boolean) => void;
  onMediaError: (message: string) => void; onReconnect: () => Promise<void>; onReload: () => void;
}) {
  const roomRef = useRef<Room | AgoraRoom | null>(null);
  const preferredRelay = useRef(false);
  const mediaTransition = useRef<Promise<void>>(Promise.resolve());
  const recovery = useRef({ key: '', attempts: 0 });
  const player = useRef<HTMLVideoElement>(null);
  const projectionTracks = useRef<MediaStreamTrack[]>([]);
  const objectUrl = useRef<string | null>(null);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [audioTracks, setAudioTracks] = useState<PlayableTrack[]>([]);
  const [connected, setConnected] = useState(false);
  const [connectionLabel, setConnectionLabel] = useState('Conectando à sala…');
  const [mic, setMic] = useState(false);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [diagnostic, setDiagnostic] = useState('');
  const [mediaIssue, setMediaIssue] = useState<ReturnType<typeof mediaFailure>>();
  const deviceAttempt = useRef<object | null>(null);
  const intentionalDisconnect = useRef(false);
  const [playlist, setPlaylist] = useState<Playlist>({ items: [], currentItemIndex: 0, currentItemStatus: 1 });
  const [url, setUrl] = useState('');
  const [localSource, setLocalSource] = useState('');
  const [showPlaylist, setShowPlaylist] = useState(true);
  const [projecting, setProjecting] = useState(false);
  const [resolving, setResolving] = useState(false);
  const resolver = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;
  useEffect(() => { onRemoteAudioState(audioTracks.length > 0 && connected); }, [audioTracks, connected, onRemoteAudioState]);
  useEffect(() => { onMicrophoneState(mic); }, [mic, onMicrophoneState]);
  useEffect(() => { onConnectionState(connected); }, [connected, onConnectionState]);
  useImperativeHandle(controlsRef, () => ({
    toggleMicrophone: () => void toggle('mic'),
    startAudio: () => { void unlockAudio(); },
    reconnect: () => { void reconnectMedia(); },
  }));

  async function unlockAudio() {
    if (!connected || !roomRef.current) { onNotice('A mídia da chamada não está conectada. Use “Reconectar”.'); return; }
    try { await roomRef.current?.startAudio(); setError(''); onMediaError(''); }
    catch { setError('O navegador pediu um clique para liberar o som. Tente novamente.'); onMediaError('Clique no botão de som para liberar a reprodução.'); }
  }

  useEffect(() => {
    alive.current = true; deviceAttempt.current = null; setBusy(false); setMediaIssue(undefined);
    setMic(false); setCamera(false); setConnected(false); setError(''); setTiles([]); setAudioTracks([]);
    const key = `${call.ndcId}:${call.threadId}`;
    if (recovery.current.key !== key) { recovery.current = { key, attempts: 0 }; preferredRelay.current = false; }
    let cancelled = false;
    let established = false;
    let tryingRelay = false;
    intentionalDisconnect.current = false;
    const room = call.provider === 'agora' ? new AgoraRoom(call) : new Room({ adaptiveStream: true, dynacast: true, singlePeerConnection: false, disconnectOnPageLeave: true });
    roomRef.current = room;
    const monitor = room instanceof Room ? observeRtc(room, value => { if (!cancelled) setDiagnostic(value); }) : null;
    const handshake = room instanceof Room ? installRtcHandshake(room, {
      cancelled: () => cancelled || intentionalDisconnect.current,
      onAttempt: () => { monitor?.note('client-offer'); setConnectionLabel('Negociando conexão de mídia…'); },
      onError: () => monitor?.note('client-offer-error'),
    }) : null;
    let lastSpeaking = '';
    const updateSpeaking = () => {
      if (cancelled) return;
      const identities = room instanceof Room
        ? activeSpeakerIdentities(room.activeSpeakers)
        : [...room.activeSpeakers];
      const ids = [...new Set(identities)].sort();
      const key = ids.join('|');
      if (key !== lastSpeaking) { lastSpeaking = key; onSpeakingChanged(ids); }
    };
    onSpeakingChanged([]);
    room.on(RoomEvent.ActiveSpeakersChanged, updateSpeaking);
    const update = () => {
      if (cancelled) return;
      const next: Tile[] = [], audio: PlayableTrack[] = [];
      const add = (participant: RtcParticipant, local: boolean) => {
        const videos = [...participant.trackPublications.values()].filter(p => p.kind === Track.Kind.Video && p.track && !p.isMuted);
        const name = participant.name || participant.identity || 'Participante';
        if (!videos.length) next.push({ id: participant.identity, name, local });
        for (const publication of videos) next.push({ id: publication.trackSid, name, track: publication.track, local });
        if (!local) for (const publication of participant.trackPublications.values()) {
          if (publication.kind === Track.Kind.Audio && publication.track && !publication.isMuted) audio.push(publication.track);
        }
      };
      // Audiência não publica mídia e não deve aparecer como se estivesse falando.
      if (!call.audience) add(room.localParticipant, true);
      room.remoteParticipants.forEach(participant => add(participant, false));
      setTiles(next); setAudioTracks(audio); updateSpeaking();
    };
    [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ParticipantNameChanged,
    ].forEach(event => room.on(event, update));
    room.on(RoomEvent.Reconnecting, () => {
      if (!cancelled) { setConnectionLabel('Reconectando…'); setConnected(false); onSpeakingChanged([]); }
    });
    room.on(RoomEvent.Reconnected, () => {
      if (!cancelled) { setConnected(true); setConnectionLabel('Conectado'); setError(''); onMediaError(''); update(); }
    });
    const recoverOnce = async () => {
      if (cancelled || intentionalDisconnect.current || recovery.current.attempts >= 1) return;
      recovery.current.attempts++;
      intentionalDisconnect.current = true;
      setConnectionLabel('Renovando conexão · dispositivos desligados…');
      try {
        await room.disconnect();
        if (!cancelled) await onReconnect();
      } catch {
        if (!cancelled) {
          intentionalDisconnect.current = false;
          setError('A recuperação automática não foi concluída. Use Reconectar.');
          onMediaError('A recuperação automática não foi concluída. Use Reconectar.');
        }
      }
    };
    room.on(RoomEvent.Disconnected, (reason?: number) => {
      if (!cancelled && established && !intentionalDisconnect.current) {
        established = false;
        const issue = rtcDisconnectIssue(reason);
        if (monitor) issue.message += ' [' + monitor.summary() + ']';
        setConnected(false); setMic(false); setCamera(false); setAudioTracks([]);
        setMediaIssue(issue); setConnectionLabel('Desconectado');
        setError(issue.message); onMediaError(issue.message); onSpeakingChanged([]);
        if (issue.retry) void recoverOnce();
      }
    });
    room.on(RoomEvent.TrackSubscriptionFailed, () => noticeRef.current('Não foi possível receber uma das faixas da chamada. O áudio das outras pessoas continua sendo recebido quando disponível.'));
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      if (room instanceof Room && !room.canPlaybackAudio) onMediaError('Clique no botão de som para liberar a reprodução.');
    });
    const lifecycle = startRtcLifecycle({ previous: mediaTransition.current, disconnect: () => room.disconnect(), connect: async () => {
      try {
        if (cancelled) return;
        if (room instanceof Room) {
          await connectWithIceFallback(room, call.url || '', call.token, {
            cancelled: () => cancelled || intentionalDisconnect.current,
            relayOnly: preferredRelay.current,
            onRelay: () => { tryingRelay = true; setConnectionLabel('Tentando rota de mídia via TURN…'); },
          });
        } else await room.connect(call.url || '', call.token);
        if (cancelled || intentionalDisconnect.current) { await room.disconnect(); return; }
        established = true;
        setConnected(true); setConnectionLabel('Conectado'); onMediaError(''); update();
        // Entrar na sala NUNCA ativa câmera ou microfone, inclusive após aprovação.
        void room.startAudio().catch(() => noticeRef.current('O navegador pediu um clique para liberar o som. Use “Ouvir” na barra da sala.'));
        if (call.mode === 'projection') {
          const data = await api<{ playlist: Playlist }>('/rtc/playlist');
          if (!cancelled) setPlaylist(data.playlist);
        }
      } catch (err) {
        if (!cancelled && !intentionalDisconnect.current) {
          await monitor?.sample();
          if (cancelled || intentionalDisconnect.current) return;
          const issue = roomConnectionFailure(err);
          if (tryingRelay && issue.kind === 'connection') issue.message = 'Não foi possível conectar pela rota TURN do serviço (RTC-TURN). Nenhuma rota de mídia utilizável foi confirmada.';
          if (monitor) issue.message += ' [' + monitor.summary() + ']';
          setMediaIssue(issue); setError(issue.message); onMediaError(issue.message); noticeRef.current(issue.message); setConnectionLabel('Falha na conexão'); await room.disconnect(); }
      }
    } });
    void lifecycle.started.catch(() => {});
    const leaveOnPageHide = () => { api('/rtc/leave', { method: 'POST', body: {} }).catch(() => {}); };
    window.addEventListener('pagehide', leaveOnPageHide);
    return () => {
      cancelled = true; alive.current = false;
      resolver.current?.abort();
      window.removeEventListener('pagehide', leaveOnPageHide);
      projectionTracks.current.forEach(track => track.stop());
      projectionTracks.current = [];
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      handshake?.dispose();
      monitor?.dispose();
      room.removeAllListeners();
      onMicrophoneState(false); onConnectionState(false); onRemoteAudioState(false); onSpeakingChanged([]);
      mediaTransition.current = lifecycle.dispose();
      if (roomRef.current === room) roomRef.current = null;
    };
  }, [call]);

  useEffect(() => {
    if (matchesCallRoom(packet, call) && packet?.o?.playlist && [119, 121].includes(packet.t)) setPlaylist(packet.o.playlist);
    const ended = callTermination(packet, call);
    if (ended) {
      // A service termination is not an ICE failure. Suppress the resulting
      // local disconnect event so it cannot overwrite the real reason.
      intentionalDisconnect.current = true;
      setError(ended); setMediaIssue(undefined); onMediaError(ended);
      setConnected(false); setConnectionLabel('Encerrado');
      setMic(false); setCamera(false); setAudioTracks([]); onSpeakingChanged([]);
      deviceAttempt.current = null; setBusy(false);
      void roomRef.current?.disconnect();
    }
  }, [packet, call.threadId, call.ndcId]);


  async function toggle(kind: 'mic' | 'camera') {
    const room = roomRef.current;
    if (!room || deviceAttempt.current || busy) return;
    if (!connected) { onNotice('A chamada não está conectada. Use “Reconectar”.'); return; }
    if (call.audience) { onRequestPresenter(); return; }
    const attempt = {}; deviceAttempt.current = attempt;
    const enabled = kind === 'mic' ? !mic : !camera;
    setBusy(true); setError(''); setMediaIssue(undefined);
    try {
      if (kind === 'mic') await room.localParticipant.setMicrophoneEnabled(enabled);
      else await room.localParticipant.setCameraEnabled(enabled);
      if (!alive.current || roomRef.current !== room) return;
      if (kind === 'mic') setMic(enabled); else setCamera(enabled);
    } catch (err) {
      // Falha de publicação não pode deixar um dispositivo capturando com a UI desligada.
      if (enabled) {
        try {
          if (kind === 'mic') await room.localParticipant.setMicrophoneEnabled(false);
          else await room.localParticipant.setCameraEnabled(false);
        } catch { /* O desligamento da sala também libera os dispositivos. */ }
      }
      if (!alive.current || roomRef.current !== room) return;
      if (kind === 'mic') setMic(false); else setCamera(false);
      const issue = mediaFailure(err, kind === 'mic' ? 'microphone' : 'camera');
      setMediaIssue(issue); setError(issue.message); onMediaError(issue.message); onNotice(issue.message);
    } finally {
      if (deviceAttempt.current === attempt) { deviceAttempt.current = null; if (alive.current) setBusy(false); }
    }
  }

  async function reconnectMedia(relay = preferredRelay.current) {
    if (deviceAttempt.current || busy) return;
    const attempt = {}; deviceAttempt.current = attempt;
    setBusy(true); setError(''); setMediaIssue(undefined);
    preferredRelay.current = relay;
    // Renova a credencial sem promover audiência nem solicitar acesso a dispositivos.
    try {
      intentionalDisconnect.current = true;
      await roomRef.current?.disconnect();
      if (!alive.current) return;
      setMic(false); setCamera(false); setConnected(false);
      onMicrophoneState(false); onConnectionState(false);
      await onReconnect();
    } catch (err) {
      if (!alive.current) return;
      const issue = mediaFailure(err); setMediaIssue(issue); setError(issue.message); onMediaError(issue.message); onNotice(issue.message);
    } finally {
      if (deviceAttempt.current === attempt) { deviceAttempt.current = null; if (alive.current) setBusy(false); }
    }
  }

  async function leave() {
    if (busy) return;
    setBusy(true);
    resolver.current?.abort();
    projectionTracks.current.forEach(track => track.stop());
    intentionalDisconnect.current = true;
    await roomRef.current?.disconnect();
    try { await api('/rtc/leave', { method: 'POST', body: {} }); }
    catch { onNotice('A conexão local foi encerrada; o serviço não confirmou a saída.'); }
    onEnd();
  }

  async function updatePlaylist(next: Playlist) {
    setError('');
    try {
      const data = await api<{ playlist: Playlist }>('/rtc/playlist', { method: 'POST', body: { playlist: next } });
      if (alive.current) setPlaylist(data.playlist);
      return true;
    } catch (err) { if (alive.current) setError(err instanceof Error ? err.message : 'Não foi possível atualizar a playlist.'); return false; }
  }

  async function addVideo() {
    const videoUrl = safeUrl(url);
    if (!videoUrl?.startsWith('https://')) { setError('Use um link HTTPS direto para um vídeo.'); return; }
    try {
      const media = await resolveVideo(videoUrl);
      if (!media || !alive.current) return;
      const item: PlayItem = { title: media.type === 2 ? 'Vídeo do YouTube' : `Vídeo ${playlist.items.length + 1}`, url: media.url, type: media.type, duration: (media.duration || 0) * 1000 };
      if (await updatePlaylist({ ...playlist, items: [...playlist.items, item] })) setUrl('');
    } catch (err) { if (alive.current) setError(err instanceof Error ? err.message : 'Não foi possível preparar o vídeo.'); }
  }

  async function resolveVideo(source: string) {
    resolver.current?.abort();
    const controller = new AbortController(); resolver.current = controller; setResolving(true); setError('');
    try {
      for (let attempt = 0; attempt < 48; attempt++) {
        const media = await api<{ status: 'pending' | 'ready' | 'failed'; type: number; url: string; playbackUrl?: string; duration?: number; message?: string }>('/rtc/media/resolve', { method: 'POST', body: { url: source }, signal: controller.signal });
        if (media.status === 'failed') throw new Error(media.message || 'O serviço não conseguiu preparar este vídeo.');
        if (media.status === 'ready' && safeUrl(media.playbackUrl)) return media;
        await new Promise<void>((resolve, reject) => {
          if (controller.signal.aborted) { reject(new DOMException('Cancelado', 'AbortError')); return; }
          const cancel = () => { clearTimeout(timer); reject(new DOMException('Cancelado', 'AbortError')); };
          const timer = setTimeout(() => { controller.signal.removeEventListener('abort', cancel); resolve(); }, 2500);
          controller.signal.addEventListener('abort', cancel, { once: true });
        });
      }
      throw new Error('O AltAmino ainda está preparando o vídeo. Tente novamente em instantes.');
    } catch (err) { if (controller.signal.aborted) return null; throw err; }
    finally { if (resolver.current === controller && alive.current) setResolving(false); }
  }

  async function stopProjection() {
    const room = roomRef.current;
    const tracks = projectionTracks.current.splice(0);
    for (const track of tracks) { try { await room?.localParticipant.unpublishTrack(track); } finally { track.stop(); } }
    if (alive.current) setProjecting(false);
  }

  async function publishProjection() {
    const video = player.current as (HTMLVideoElement & { captureStream?: () => MediaStream }) | null;
    const room = roomRef.current;
    if (!video || !room || !connected || projecting || busy) return;
    setError(''); setBusy(true);
    try {
      if (!video.captureStream) throw new Error('Seu navegador não suporta projeção de vídeo. Use Chrome ou Edge atualizados.');
      const stream = video.captureStream();
      if (!stream.getVideoTracks().length) throw new Error('Espere o vídeo carregar e tente novamente.');
      projectionTracks.current = stream.getTracks();
      for (const track of stream.getTracks()) {
        await room.localParticipant.publishTrack(track, {
          source: track.kind === 'video' ? Track.Source.ScreenShare : Track.Source.ScreenShareAudio,
          name: 'AltAmino sala de projeção',
        });
      }
      if (alive.current) setProjecting(true);
    } catch (err) {
      await stopProjection();
      if (alive.current) setError(err instanceof Error ? err.message : 'Não foi possível projetar.');
    } finally { if (alive.current) setBusy(false); }
  }

  async function playItem(index: number) {
    try {
      const media = await resolveVideo(playlist.items[index].url);
      if (!media || !alive.current) return;
      if (!await updatePlaylist({ ...playlist, currentItemIndex: index, currentItemStatus: 2 })) return;
      await stopProjection();
      if (player.current && player.current.currentSrc === media.playbackUrl) {
        player.current.currentTime = 0; await player.current.play(); await publishProjection();
      } else setLocalSource(media.playbackUrl!);
    } catch (err) { if (alive.current) setError(err instanceof Error ? err.message : 'Não foi possível reproduzir o vídeo.'); }
  }

  const signalingPresenters = presence.filter(user => !user.isOffline && user.joinRole === 1 && user.userProfile?.uid !== ownUid && String(user.channelUid) !== String(call.channelUid));
  const displayTiles = [...tiles];
  for (const user of signalingPresenters) {
    const matches = displayTiles.some(tile => tile.id === String(user.channelUid) || tile.id === user.userProfile?.uid || tile.name === user.userProfile?.nickname);
    if (!matches) displayTiles.push({ id: 'presence-' + user.channelUid, name: user.userProfile?.nickname || 'Participante', local: false });
  }

  return <section className={`call-panel ${call.mode === 'projection' ? 'projection-panel' : ''} ${minimized ? 'is-minimized' : ''}`} aria-label="Sala de chamada">
    <div className="call-heading"><div className="eyebrow"><span className={connected ? 'live-dot' : 'offline-dot'} />{call.mode === 'projection' ? 'SALA DE PROJEÇÃO' : call.mode === 'video' ? 'CHAMADA DE VÍDEO' : 'CHAMADA DE VOZ'}</div><span className="subtle">{connectionLabel}{call.audience ? ' · ouvinte' : ' · participante'}</span><button className="icon-button" title="Minimizar sala e continuar ouvindo" aria-label="Minimizar sala e continuar ouvindo" onClick={onMinimize}><ChevronDown size={18} /></button></div>
    <div className="call-title-row"><h2>{call.title}</h2><span className="pill">{displayTiles.length || '—'} participantes</span></div>
    {error && <div className="inline-error" role="alert"><AlertCircle size={16} />{error}</div>}{error && mediaIssue?.kind === 'update' && <button type="button" className="button secondary small" onClick={onReload}>Atualizar interface</button>}{error && mediaIssue?.retry && <button type="button" className="button secondary small reconnect-media" disabled={busy} onClick={() => void reconnectMedia()}>Reconectar chamada · dispositivos desligados</button>}{error && mediaIssue?.kind === 'connection' && call.provider === 'livekit' && <button type="button" className="button secondary small" disabled={busy} onClick={() => void reconnectMedia(!preferredRelay.current)}>{preferredRelay.current ? 'Tentar rota normal' : 'Tentar via TURN do serviço'}</button>}
    {diagnostic && <details className="rtc-diagnostic"><summary>Diagnóstico local da conexão</summary><pre>{diagnostic}</pre><small>Somente estados e contagens; sem dados pessoais. Apagado ao fechar a página.</small></details>}
    {call.mode === 'projection' && call.canManageProjection && !call.audience && <div className="projection-host">
      {localSource ? <video ref={player} src={localSource} crossOrigin={localSource.startsWith('blob:') ? undefined : 'anonymous'} controls playsInline autoPlay
        onPlaying={() => { void publishProjection(); }}
        onError={() => setError('Não foi possível reproduzir este vídeo. O link pode exigir login, bloquear CORS ou usar um formato incompatível.')}
        onEnded={() => { void stopProjection(); }} /> : <div className="projection-placeholder"><Film size={44} /><h3>Uma tela. Todo mundo junto.</h3><p>Selecione um vídeo para começar a projeção.</p></div>}
      <div className="host-source"><label className="button secondary small"><Upload size={15} />Abrir vídeo do PC<input type="file" accept="video/*" hidden onChange={async event => {
        const file = event.target.files?.[0]; if (!file) return;
        await stopProjection();
        if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = URL.createObjectURL(file); setLocalSource(objectUrl.current);
      }} /></label><span className="subtle">{projecting ? 'Transmitindo vídeo e áudio pela sala' : 'O arquivo local não é enviado para armazenamento.'}</span></div>
    </div>}
    <div className={`participant-grid ${call.mode === 'projection' ? 'projection-viewers' : ''}`}>
      {connected && !displayTiles.length && <div className="connecting"><p>Nenhuma mídia de outro participante foi recebida.</p><small>Conectar à sala não confirma que o áudio está chegando.</small></div>}{!connected && !error ? <div className="connecting"><LoaderCircle className="spin" size={28} /><p>Preparando uma conexão segura…</p></div> : displayTiles.map(tile => <div className={`participant ${tile.track ? 'with-video' : ''}`} key={tile.id}>
        {tile.track ? <Media track={tile.track} local={tile.local} /> : <div className="participant-avatar">{tile.name.slice(0, 1).toUpperCase()}</div>}
        <span className="participant-name">{tile.local ? 'Você' : tile.name}{tile.id.startsWith('presence-') && ' · mídia ainda não recebida'}</span>
      </div>)}
    </div>
    <div className="call-controls">
      <button className={`control-button ${!mic ? 'muted' : ''}`} title={mic ? 'Desligar microfone' : 'Ligar microfone'} aria-label={mic ? 'Desligar microfone' : 'Ligar microfone'} disabled={!connected || busy} onClick={() => void toggle('mic')}>{mic ? <Mic /> : <MicOff />}</button>
      {call.mode === 'video' && <button className={`control-button ${!camera ? 'muted' : ''}`} title={camera ? 'Desligar câmera' : 'Ligar câmera'} aria-label={camera ? 'Desligar câmera' : 'Ligar câmera'} disabled={!connected || busy} onClick={() => void toggle('camera')}>{camera ? <Video /> : <VideoOff />}</button>}
      <button className="control-button" aria-label="Liberar reprodução de áudio" title="Liberar reprodução de áudio" onClick={() => void unlockAudio()}><Volume2 /></button>
      {call.mode === 'projection' && <button className="control-button" aria-label="Mostrar ou ocultar playlist" onClick={() => setShowPlaylist(!showPlaylist)}><ListVideo /></button>}
      <button className="control-button hangup" title="Sair da sala" aria-label="Sair da sala" disabled={busy} onClick={() => void leave()}><PhoneOff /></button>
    </div>
    {call.mode === 'projection' && showPlaylist && <div className="playlist">
      <h3><ListVideo size={17} /> Na sala <span className="subtle">{playlist.items.length} vídeos</span></h3>
      {!playlist.items.length && <p className="subtle">O anfitrião ainda não adicionou vídeos à playlist.</p>}
      {playlist.items.map((item, i) => <div className={`playlist-item ${i === playlist.currentItemIndex ? 'selected' : ''}`} key={`${item.url}-${i}`}><Film size={18} /><span>{item.title || `Vídeo ${i + 1}`}</span>{call.canManageProjection && !call.audience && <><button className="icon-button" aria-label={`Projetar ${item.title}`} disabled={!connected || busy} onClick={() => void playItem(i)}><Play size={16} /></button><button className="icon-button" aria-label={`Remover ${item.title}`} onClick={() => void updatePlaylist({ ...playlist, items: playlist.items.filter((_, n) => n !== i) })}><X size={15} /></button></>}</div>)}
      {call.canManageProjection && !call.audience && <div className="playlist-input"><input aria-label="Link do vídeo para projeção" placeholder="Link HTTPS direto de um vídeo" value={url} onChange={e => setUrl(e.target.value)} /><button className="icon-button accent" aria-label="Adicionar vídeo à playlist" disabled={!url || !connected} onClick={() => void addVideo()}><Plus size={18} /></button></div>}
      {resolving && <div className="inline-progress"><LoaderCircle className="spin" size={15} /><span>O serviço do AltAmino está preparando o vídeo…</span><button className="icon-button" aria-label="Cancelar preparação do vídeo" onClick={() => resolver.current?.abort()}><X size={15} /></button></div>}
      <p className="fine-print">YouTube é preparado pelo próprio serviço do AltAmino. Links diretos precisam permitir reprodução no navegador. A transmissão para Android ainda precisa de validação autenticada.</p>
    </div>}
    {audioTracks.map((track, i) => <Media key={track.sid || i} track={track} local={false} audio onPlaybackBlocked={() => onMediaError('Clique no botão de som para liberar a reprodução.')} />)}
  </section>;
}
