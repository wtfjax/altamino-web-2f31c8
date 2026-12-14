import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { api } from './api';
import { androidColor, bubbleGeometry, formatLine, mediaUrl, namePresentation } from './presentation.js';
import type { Profile, VisualPackage } from './types';

export function ApkIcon({ name, className = '' }: { name: string; className?: string }) {
  return <img className={`apk-icon ${className}`} src={`/apk/${name}.png`} alt="" draggable={false} />;
}

interface PackageData { config: Record<string, unknown>; assets: Record<string, string> }
const packages = new Map<string, Promise<PackageData>>();
let queue = Promise.resolve();
let cacheEpoch = 0;
export function clearVisualCache() { packages.clear(); cacheEpoch++; }
function loadPackage(url: string) {
  let task = packages.get(url);
  if (!task) {
    const epoch = cacheEpoch;
    // Serialized downloads prevent dozens of avatars from flooding the proxy/API.
    task = queue.then(() => {
      if (epoch !== cacheEpoch) throw new Error('Sessão encerrada.');
      return api<PackageData>(`/cosmetics/package?url=${encodeURIComponent(url)}`);
    });
    queue = task.then(() => {}, () => {});
    packages.set(url, task);
    task.catch(() => { packages.delete(url); });
    while (packages.size > 12) packages.delete(packages.keys().next().value!);
  }
  return task;
}
function usePackage(resource?: VisualPackage) {
  const url = mediaUrl(resource?.resourceUrl);
  const [state, setState] = useState<{ url?: string; data?: PackageData }>({});
  useEffect(() => {
    let live = true;
    if (url) loadPackage(url).then(data => { if (live) setState({ url, data }); }).catch(() => {});
    return () => { live = false; };
  }, [url]);
  return state.url === url ? state.data : undefined;
}
function asset(data: PackageData | undefined, path: unknown) {
  if (!data || typeof path !== 'string') return undefined;
  return data.assets[path] || Object.entries(data.assets).find(([key]) => key.split('/').at(-1) === path.split('/').at(-1))?.[1];
}

export function NativeAvatar({ name, url, profile, className = '' }: { name: string; url?: string; profile?: Profile; className?: string }) {
  const [failed, setFailed] = useState(false);
  const data = usePackage(profile?.avatarFrame);
  const frame = asset(data, data?.config.avatarFramePath);
  const image = mediaUrl(url || profile?.icon);
  useEffect(() => setFailed(false), [image]);
  return <span className={`avatar native-avatar ${className}`} data-avatar-frame={frame ? 'loaded' : undefined}
    style={{ '--avatar-border': androidColor(data?.config.userIconBorderColor) || 'transparent' } as CSSProperties}>
    <span className="avatar-portrait">{image && !failed ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : name.slice(0, 2).toUpperCase()}</span>
    {frame && <img className="avatar-frame-art" src={frame} alt="" aria-hidden="true" />}
  </span>;
}

export function Nickname({ profile, fallback = 'Participante' }: { profile?: Profile; fallback?: string }) {
  const level = Number(profile?.level);
  const badge = profile?.extensions?.profileBadge;
  const badgeImage = mediaUrl(badge?.icon || badge?.imageUrl);
  return <span className="native-nickname">
    <b className="nickname-text" style={namePresentation(profile)} dir="auto">{profile?.nickname || fallback}</b>
    {Number.isInteger(level) && level >= 1 && level <= 20 && <img className="level-badge" src={`/apk/ranking_badge_small_lvl${level}.png`} alt={`Nível ${level}`} title={`Nível ${level}`} />}
    {Number(profile?.accountMembershipStatus) === 1 && <img className="plus-badge" src="/apk/amino_plus_badge_wide.png" alt="Amino+" title="Amino+" />}
    {badgeImage ? <img className="profile-badge" src={badgeImage} alt={badge?.label || 'Insígnia'} /> : (badge?.emoji || badge?.kind === 'emoji' && badge?.value) ? <span className="profile-badge-emoji">{badge.emoji || badge.value}</span> : null}
    {profile?.isNicknameVerified && <span className="verified-badge" aria-label="Verificado">✓</span>}
  </span>;
}

export function NativeText({ text }: { text: string }) {
  return <div className="native-text">{text.split('\n').map((line, index) => {
    const parsed = formatLine(line);
    return <p key={index} style={parsed.style}>{parsed.text || '\u00a0'}</p>;
  })}</div>;
}

export function NativeBubble({ resource, children, transparent = false, own = false }: { resource?: VisualPackage; children: ReactNode; transparent?: boolean; own?: boolean }) {
  const data = usePackage(transparent ? undefined : resource);
  const config = data?.config || resource?.config;
  const source = asset(data, config?.backgroundPath);
  const [image, setImage] = useState<{ src: string; width: number; height: number }>();
  useEffect(() => {
    if (!source) return;
    let live = true;
    const probe = new Image();
    probe.onload = () => { if (live && probe.naturalWidth <= 8192 && probe.naturalHeight <= 8192) setImage({ src: source, width: probe.naturalWidth, height: probe.naturalHeight }); };
    probe.src = source;
    return () => { live = false; };
  }, [source]);
  const ready = image?.src === source && image;
  let style: CSSProperties = {};
  let borderStyle: CSSProperties = {};
  const geometry = ready && bubbleGeometry(config, ready.width, ready.height, own);
  if (geometry) {
    borderStyle = { borderImageSource: `url("${source}")`, borderImageSlice: geometry.slices, borderImageWidth: geometry.widths, borderImageRepeat: 'stretch' };
    style = { padding: geometry.padding, color: geometry.color, minWidth: geometry.minWidth, minHeight: geometry.minHeight };
  }
  const decorated = Boolean(ready && borderStyle.borderImageSource);
  return <div className={`message-bubble ${transparent ? 'transparent-bubble' : ''} ${decorated ? 'native-decorated-bubble' : ''}`} style={transparent ? undefined : style} data-native-bubble={decorated ? 'loaded' : undefined}>
    {decorated && <span className="bubble-art" style={{ ...borderStyle, ...(!own ? { transform: 'scaleX(-1)' } : {}) }} aria-hidden="true" />}
    <div className="bubble-content">{children}</div>
    {decorated && Array.isArray(config?.slots) && config.slots.slice(0, 12).map((slot, index) => {
      const s = slot as { path?: string; align?: number; x?: number; y?: number };
      const src = asset(data, s.path);
      return src ? <img key={index} className={`bubble-slot align-${s.align}`} src={src} alt="" style={{ '--slot-x': `${Math.max(-100, Math.min(100, Number(s.x) || 0))}px`, '--slot-y': `${Math.max(-100, Math.min(100, Number(s.y) || 0))}px` } as CSSProperties} /> : null;
    })}
  </div>;
}