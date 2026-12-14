import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AlertCircle, ExternalLink, LoaderCircle, Mic, Pause, Play, RotateCcw } from 'lucide-react';
import { ApkIcon } from './NativePresentation';
import { formatAudioTime } from './audio-media.js';

const ACTIVE_AUDIO_EVENT = 'altamino:voice-play';
const RATES = [1, 1.5, 2];

export default function AudioPlayer({ src, durationHint = 0, fallbackSrc }: { src: string; durationHint?: number; fallbackSrc?: string }) {
  const [forceCompatibility, setForceCompatibility] = useState(false);
  const incompatible = useMemo(() => {
    const probe = document.createElement('audio');
    const path = new URL(src).pathname;
    return /\.(m4a|mp4)$/i.test(path) ? !probe.canPlayType('audio/mp4; codecs="mp4a.40.2"') : /\.aac$/i.test(path) && !probe.canPlayType('audio/aac');
  }, [src]);
  const audioSource = fallbackSrc && (incompatible || forceCompatibility) ? fallbackSrc : src;
  const audio = useRef<HTMLAudioElement>(null);
  const intendedPlaying = useRef(false);
  const mounted = useRef(true);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(durationHint);
  const [canSeek, setCanSeek] = useState(false);
  const [rateIndex, setRateIndex] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    mounted.current = true;
    intendedPlaying.current = false;
    setPlaying(false); setLoading(false); setPosition(0); setDuration(durationHint); setCanSeek(false); setError('');
    const element = audio.current;
    const onOtherAudio = (event: Event) => {
      if ((event as CustomEvent<HTMLAudioElement>).detail === element) return;
      intendedPlaying.current = false; element?.pause(); setPlaying(false); setLoading(false);
    };
    window.addEventListener(ACTIVE_AUDIO_EVENT, onOtherAudio);
    return () => {
      mounted.current = false;
      window.removeEventListener(ACTIVE_AUDIO_EVENT, onOtherAudio);
      intendedPlaying.current = false; element?.pause();
    };
  }, [audioSource, durationHint]);
  useEffect(() => setForceCompatibility(false), [src]);

  function updateMetadata() {
    const element = audio.current;
    if (!element) return;
    if (Number.isFinite(element.duration) && element.duration > 0) setDuration(element.duration);
    setCanSeek(element.readyState >= HTMLMediaElement.HAVE_METADATA && Number.isFinite(element.duration) && element.duration > 0);
  }

  async function toggle() {
    const element = audio.current;
    if (!element) return;
    if (intendedPlaying.current || !element.paused) {
      intendedPlaying.current = false; element.pause(); setPlaying(false); setLoading(false); return;
    }
    intendedPlaying.current = true; setError(''); setLoading(true);
    if (element.error) element.load();
    if (element.ended) element.currentTime = 0;
    element.playbackRate = RATES[rateIndex];
    window.dispatchEvent(new CustomEvent(ACTIVE_AUDIO_EVENT, { detail: element }));
    try {
      await element.play();
      if (!intendedPlaying.current) element.pause();
    } catch (err) {
      if (!mounted.current || !intendedPlaying.current || (err instanceof DOMException && err.name === 'AbortError')) return;
      intendedPlaying.current = false; setLoading(false); setPlaying(false);
      setError(err instanceof DOMException && err.name === 'NotAllowedError'
        ? 'O navegador bloqueou a reprodução. Clique novamente para liberar o áudio.'
        : 'Não foi possível reproduzir este áudio. Tente novamente ou abra o arquivo original.');
    }
  }

  const percentage = duration > 0 ? Math.max(0, Math.min(100, position / duration * 100)) : 0;
  return <div className={`voice-player ${playing ? 'is-playing' : ''} ${error ? 'has-error' : ''}`} data-voice-player>
    <audio ref={audio} src={audioSource} preload="none" className="voice-audio"
      onLoadedMetadata={updateMetadata} onDurationChange={updateMetadata}
      onTimeUpdate={() => { const element = audio.current; if (element) setPosition(element.currentTime); }}
      onPlaying={() => { setPlaying(true); setLoading(false); setError(''); updateMetadata(); }}
      onPause={() => { setPlaying(false); setLoading(false); }}
      onWaiting={() => { if (intendedPlaying.current) setLoading(true); }}
      onEnded={() => { intendedPlaying.current = false; setPlaying(false); setLoading(false); updateMetadata(); }}
      onError={() => {
        intendedPlaying.current = false; setPlaying(false); setLoading(false);
        setError(audio.current?.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
          ? 'Este formato de áudio não abriu no navegador. Você pode tentar novamente ou abrir o original.'
          : 'Não foi possível carregar o áudio. Confira a conexão e tente novamente.');
      }} />
    <button type="button" className="voice-play" aria-label={loading ? 'Cancelar carregamento do áudio' : playing ? 'Pausar áudio' : error ? 'Tentar reproduzir áudio novamente' : 'Reproduzir áudio'} onClick={() => void toggle()}>
      {loading ? <LoaderCircle size={19} className="spin" /> : playing ? <ApkIcon name="ic_voice_message_pause" /> : error ? <RotateCcw size={18} /> : <ApkIcon name="ic_voice_message_play" />}
    </button>
    <div className="voice-content"><div className="voice-label"><Mic size={11} /><span>Mensagem de voz</span><span className="voice-duration">{formatAudioTime(duration)}</span></div>
      <input type="range" className="voice-seek" aria-label="Posição do áudio" aria-valuetext={`${formatAudioTime(position)} de ${formatAudioTime(duration)}`}
        min={0} max={duration || 1} step={0.05} value={Math.min(position, duration || 1)} disabled={!canSeek}
        style={{ '--voice-progress': `${percentage}%` } as CSSProperties}
        onChange={event => {
          const value = Number(event.target.value);
          if (audio.current && Number.isFinite(value)) { audio.current.currentTime = value; setPosition(value); }
        }} />
      <div className="voice-time"><span>{loading ? 'Carregando…' : formatAudioTime(position)}</span><span>{playing ? 'Reproduzindo' : position > 0 && position < duration ? 'Pausado' : 'Áudio'}</span></div>
    </div>
    <button type="button" className="voice-speed" aria-label={`Velocidade do áudio: ${String(RATES[rateIndex]).replace('.', ',')} vezes. Clique para alterar.`} title="Alterar velocidade" onClick={() => {
      const next = (rateIndex + 1) % RATES.length; setRateIndex(next); if (audio.current) audio.current.playbackRate = RATES[next];
    }}>{String(RATES[rateIndex]).replace('.', ',')}×</button>
    {error && <div className="voice-error" role="alert"><AlertCircle size={13} /><span>{error}{fallbackSrc && audioSource !== fallbackSrc && <button type="button" className="voice-compatible" onClick={() => setForceCompatibility(true)}>Carregar versão compatível</button>}<a href={src} target="_blank" rel="noreferrer">Abrir áudio original <ExternalLink size={11} /></a></span></div>}
  </div>;
}
