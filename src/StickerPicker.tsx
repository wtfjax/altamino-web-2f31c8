import { useEffect, useState } from 'react';
import { api } from './api';
import { mediaUrl } from './presentation.js';
import { ApkIcon } from './NativePresentation';
import type { Sticker, StickerCollection } from './types';

const emojis = ['😀','😄','😂','🥰','😍','😎','🥺','😭','🤔','🤭','🙃','😴','😡','😱','👍','👀','❤️','💜','✨','🔥','🎉','💯','☕','🌸'];
export default function StickerPicker({ ndcId, onClose, onSend, onEmoji }: { ndcId: number; onClose: () => void; onSend: (sticker: Sticker) => Promise<void>; onEmoji: (emoji: string) => void }) {
  const [collections, setCollections] = useState<StickerCollection[]>([]);
  const [selected, setSelected] = useState<string>('emoji');
  const [source, setSource] = useState<'my-active-collection' | 'community-shared'>('my-active-collection');
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true); setError(''); setCollections([]); setSelected('emoji');
    api<{ collections: StickerCollection[] }>(`/stickers?ndcId=${ndcId}&type=${source}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setCollections(data.collections); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [ndcId, source, retry]);
  const collection = collections.find(p => p.collectionId === selected);
  async function choosePack(pack: StickerCollection) {
    setSelected(pack.collectionId); setError('');
    if (pack.stickerList?.length || !pack.stickersCount) return;
    setBusy(true);
    try {
      const data = await api<{ collection: StickerCollection }>(`/stickers/${encodeURIComponent(pack.collectionId)}?ndcId=${ndcId}`);
      setCollections(old => old.map(p => p.collectionId === pack.collectionId ? data.collection : p));
    } catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível carregar este pacote.'); }
    finally { setBusy(false); }
  }
  async function send(sticker: Sticker) {
    if (sending) return;
    setSending(true); setError('');
    try { await onSend(sticker); } catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível enviar a figurinha.'); }
    finally { setSending(false); }
  }
  return <section className="native-sticker-picker" aria-label="Figurinhas e emojis">
    <div className="sticker-picker-heading"><strong>Figurinhas</strong><select aria-label="Origem dos pacotes" value={source} onChange={e => setSource(e.target.value as typeof source)}><option value="my-active-collection">Meus pacotes</option>{ndcId !== 0 && <option value="community-shared">Da comunidade</option>}</select><button type="button" aria-label="Fechar figurinhas" onClick={onClose}>×</button></div>
    <div className="sticker-pack-tabs"><button type="button" className={selected === 'emoji' ? 'selected' : ''} aria-label="Emojis" onClick={() => setSelected('emoji')}><ApkIcon name="ic_chat_input_sticker_button" /></button>{collections.map(pack => <button type="button" key={pack.collectionId} title={pack.name} aria-label={pack.name} className={selected === pack.collectionId ? 'selected' : ''} onClick={() => void choosePack(pack)}>{mediaUrl(pack.icon) ? <img src={mediaUrl(pack.icon)} alt="" /> : pack.name.slice(0, 2)}</button>)}</div>
    {error && <div className="sticker-error" role="alert">{error}<button type="button" onClick={() => setRetry(v => v + 1)}>Tentar novamente</button></div>}
    {busy ? <p className="sticker-status">Carregando seus pacotes…</p> : selected === 'emoji' ? <div className="emoji-grid">{emojis.map(emoji => <button type="button" key={emoji} onClick={() => onEmoji(emoji)}>{emoji}</button>)}</div>
      : <><div className="sticker-pack-name">{collection?.name}</div><div className="sticker-grid">{collection?.stickerList?.filter(s => s.status !== 1).map(sticker => <button type="button" disabled={sending} key={sticker.stickerId} aria-label={`Enviar ${sticker.name || 'figurinha'}`} onClick={() => void send(sticker)}><img src={mediaUrl(sticker.iconV2 || sticker.icon || sticker.mediumIconV2)} alt={sticker.name || 'Figurinha'} loading="lazy" /></button>)}</div></>}
    {!busy && !collections.length && !error && <p className="sticker-status">Nenhum pacote ativo nesta conta. Os emojis continuam disponíveis.</p>}
  </section>;
}