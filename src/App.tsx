import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, Bell, Check, ChevronDown, ChevronRight, Coffee, Compass, Eye, EyeOff, Film, Globe2, Hash, Headphones, Info, Leaf, LoaderCircle, LogOut, Menu, MessageCircle, Mic, MicOff, Moon, Paperclip, Phone, Play, Plus, Reply, Search, Send, Settings2, ShieldCheck, Smile, Sparkles, Sun, Users, Video, Volume2, X } from 'lucide-react';
import { api, ApiError, safeUrl, setCsrf } from './api';
import AudioPlayer from './AudioPlayer';
import StickerPicker from './StickerPicker';
import NativeCallHeader from './NativeCallHeader';
import { matchesCallRoom, updateCallPresence } from './call-events.js';
import { ApkIcon, NativeAvatar as Avatar, Nickname, NativeBubble, NativeText, clearVisualCache } from './NativePresentation';
import { androidColor, chatWallpaper, stickerPresentation } from './presentation.js';
import { audioMessageMedia } from './audio-media.js';
import { channelTypeFromMessage, describeSystemMessage, roomDescription } from './chat-events.js';
import type { CallControls } from './CallPanel';
import type { CallMode, CallSession, ChannelUser, Chat, Community, Message, Packet, Profile, Sticker } from './types';

const CallPanel = lazy(() => import('./CallPanel'));
const time = (value?: string) => value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
const titleOf = (chat: Chat) => chat.title || chat.membersSummary?.map(m => m.nickname).join(', ') || 'Conversa';
const previewOf = (chat: Chat) => chat.lastMessageSummary?.content || describeSystemMessage(chat.lastMessageSummary || {})?.text || (Number(chat.lastMessageSummary?.mediaType) === 110 ? 'Mensagem de voz' : 'Abra a conversa para ver as mensagens.');

function Brand({ compact = false }: { compact?: boolean }) {
  return <div className={`brand ${compact ? 'compact' : ''}`}>{compact ? <img className="native-brand-icon" src="/apk/ic_global_logo.png" alt="AltAmino" /> : <img className="native-brand-wordmark" src="/apk/account_login_amino_logo.png" alt="AltAmino" />}</div>;
}

function Login({ onLogin }: { onLogin: (profile: Profile, csrf: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const data = await api<{ profile: Profile; csrf: string }>('/auth/login', { method: 'POST', body: { email, password } });
      onLogin(data.profile, data.csrf);
    } catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível entrar.'); }
    finally { setBusy(false); setPassword(''); }
  }
  return <main className="native-login-page"><section className="native-login-phone" aria-label="Entrar no AltAmino">
    <header className="native-login-toolbar"><h1>Entrar</h1></header>
    <div className="native-login-logo"><Brand /></div>
    <form className="native-login-form" onSubmit={event => void submit(event)}>
      <label htmlFor="email">E-mail</label><input id="email" type="email" autoComplete="username" placeholder="E-mail" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} disabled={busy} />
      <label htmlFor="password">Senha</label><div className="native-password-field"><input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Senha" required maxLength={1024} value={password} onChange={e => setPassword(e.target.value)} disabled={busy} /><button type="button" className="icon-button" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={20} /> : <Eye size={20} />}</button></div>
      {error && <div className="inline-error" role="alert">{error}</div>}
      <button className="native-login-submit" disabled={busy || !email || !password}>{busy ? <LoaderCircle size={20} className="spin" /> : 'Entrar'}</button>
      <p className="native-login-privacy">Sua senha não é salva. Entre com a mesma conta do aplicativo.</p>
    </form>
    <footer className="native-login-footer">Cliente web independente · não é o aplicativo oficial<br />Português (Brasil)</footer>
  </section></main>;
}

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [checking, setChecking] = useState(true);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [ndcId, setNdcId] = useState(0);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChat, setActiveChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loadingChats, setLoadingChats] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<string | null>(null);
  const [reply, setReply] = useState<Message | null>(null);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState('');
  const [connected, setConnected] = useState(false);
  const [chatError, setChatError] = useState('');
  const [detail, setDetail] = useState(false);
  const [communityPicker, setCommunityPicker] = useState(false);
  const [chatLink, setChatLink] = useState(() => new URLSearchParams(location.search).get('chatLink') || '');
  const [linkDialog, setLinkDialog] = useState(() => Boolean(new URLSearchParams(location.search).get('chatLink')));
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [settings, setSettings] = useState(false);
  const [mobileChats, setMobileChats] = useState(true);
  const [callMode, setCallMode] = useState<CallMode | null>(null);
  const [startRoom, setStartRoom] = useState(false);
  const [audience, setAudience] = useState(false);
  const [joining, setJoining] = useState(false);
  const [call, setCall] = useState<CallSession | null>(null);
  const [roomUsers, setRoomUsers] = useState<ChannelUser[]>([]);
  const [speakingIds, setSpeakingIds] = useState<string[]>([]);
  const [roomRefresh, setRoomRefresh] = useState(0);
  const [stickerPicker, setStickerPicker] = useState(false);
  const [inputMenu, setInputMenu] = useState(false);
  const [listening, setListening] = useState(false);
  const [listenError, setListenError] = useState('');
  const [autoSuppressed, setAutoSuppressed] = useState<string | null>(null);
  const [callMinimized, setCallMinimized] = useState(true);
  const [mediaReady, setMediaReady] = useState(false);
  const [remoteAudioAvailable, setRemoteAudioAvailable] = useState(false);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [presenterConfirm, setPresenterConfirm] = useState(false);
  const [presenterBusy, setPresenterBusy] = useState(false);
  const [waitingToSpeak, setWaitingToSpeak] = useState(false);
  const [packet, setPacket] = useState<Packet>();
  const [light, setLight] = useState(() => localStorage.getItem('aaw-theme') === 'light');
  const bottom = useRef<HTMLDivElement>(null);
  const messageList = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const callControls = useRef<CallControls>(null);
  const callRef = useRef(call);
  const autoQueue = useRef<Promise<void>>(Promise.resolve());
  const waitingRef = useRef<string | null>(null);
  const approvalBusy = useRef(false);
  const activeRef = useRef(activeChat);
  const ndcRef = useRef(ndcId);
  const scrollToBottom = useRef(true);
  activeRef.current = activeChat; ndcRef.current = ndcId; callRef.current = call;
  const showNotice = useCallback((text: string) => setNotice(text), []);
  const endCall = useCallback(() => {
    const current = callRef.current;
    if (current) setAutoSuppressed(`${current.ndcId}:${current.threadId}`);
    callRef.current = null; waitingRef.current = null;
    setCall(null); setWaitingToSpeak(false); setMediaReady(false); setMicrophoneEnabled(false);
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = light ? 'light' : 'dark'; localStorage.setItem('aaw-theme', light ? 'light' : 'dark'); }, [light]);
  useEffect(() => { if (notice) { const timer = setTimeout(() => setNotice(''), 7000); return () => clearTimeout(timer); } }, [notice]);
  useEffect(() => {
    if (!settings && !communityPicker && !callMode && !presenterConfirm && !linkDialog) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const selector = 'button:not(:disabled),input:not(:disabled),a[href],textarea:not(:disabled)';
    dialog?.querySelector<HTMLElement>(selector)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !joining && !presenterBusy && !linkBusy) { setSettings(false); setCommunityPicker(false); setCallMode(null); setPresenterConfirm(false); setLinkDialog(false); }
      if (event.key === 'Tab' && dialog) {
        const controls = [...dialog.querySelectorAll<HTMLElement>(selector)];
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [settings, communityPicker, callMode, joining, presenterConfirm, presenterBusy, linkDialog, linkBusy]);
  useEffect(() => {
    let live = true;
    api<{ profile: Profile; csrf: string }>('/session').then(data => {
      if (live) { setProfile(data.profile); setCsrf(data.csrf); }
    }).catch(err => { if (live && !(err instanceof ApiError && err.status === 401)) setNotice('Inicie o servidor para conectar sua conta.'); }).finally(() => { if (live) setChecking(false); });
    return () => { live = false; };
  }, []);

  const login = (user: Profile, csrf: string) => { setCsrf(csrf); setProfile(user); setNdcId(0); setActiveChat(null); };

  async function logout() {
    try { await api('/auth/logout', { method: 'POST', body: {} }); }
    catch (err) { if (!(err instanceof ApiError && err.status === 401)) { showNotice('Não foi possível encerrar a sessão no servidor. Tente novamente.'); return; } }
    setCall(null); setProfile(null); setCsrf(''); setSettings(false); clearVisualCache();
    setCommunities([]); setChats([]); setMessages([]); setActiveChat(null); setDraft(''); setAttachment(null); setReply(null); setConnected(false);
  }

  useEffect(() => {
    if (!profile) return;
    const controller = new AbortController();
    api<{ communities: Community[] }>('/communities', { signal: controller.signal }).then(data => setCommunities(data.communities)).catch(err => { if (!controller.signal.aborted) showNotice(err.message); });
    return () => controller.abort();
  }, [profile, showNotice]);

  useEffect(() => {
    if (!profile) return;
    const controller = new AbortController();
    let busy = false;
    async function load(initial = false) {
      if (busy || document.hidden) return;
      busy = true;
      if (initial) { setLoadingChats(true); setChatError(''); }
      try {
        const data = await api<{ chats: Chat[] }>(`/chats?ndcId=${ndcId}`, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setChats(data.chats); setChatError('');
          setActiveChat(current => current ? data.chats.find(chat => chat.threadId === current.threadId) || current : current);
        }
      } catch (err) {
        if (!controller.signal.aborted) setChatError(err instanceof Error ? err.message : 'Não foi possível carregar as conversas.');
      } finally { busy = false; if (!controller.signal.aborted) setLoadingChats(false); }
    }
    void load(true);
    const timer = setInterval(() => void load(), 25000);
    const refresh = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', refresh);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [profile, ndcId]);

  useEffect(() => {
    if (!profile) return;
    const events = new EventSource('/api/events');
    events.addEventListener('status', event => {
      const data = JSON.parse((event as MessageEvent).data);
      setConnected(Boolean(data.connected));
      if (data.callInterrupted) { callRef.current = null; setCall(null); setMediaReady(false); setMicrophoneEnabled(false); showNotice('A conexão com a sala caiu. Vou tentar reconectar como ouvinte quando o serviço voltar.'); }
      if (data.error) showNotice(data.error + ' As conversas continuam disponíveis por atualização periódica.');
    });
    events.addEventListener('packet', event => {
      const incoming: Packet = JSON.parse((event as MessageEvent).data);
      setPacket(incoming);
      const incomingThread = incoming.o?.threadId;
      if (incoming.t === 130 && incomingThread && waitingRef.current === `${incoming.o?.ndcId || 0}:${incomingThread}`) void acceptApproval();
      if (incoming.t === 128 && matchesCallRoom(incoming, callRef.current) && incoming.o?.joinRole !== 1) {
        const current = callRef.current;
        if (current) {
          const demoted = { ...current, audience: true };
          callRef.current = demoted; setCall(demoted); setMicrophoneEnabled(false); waitingRef.current = null; setWaitingToSpeak(false);
          api<Partial<CallSession>>('/rtc/token', { method: 'POST', body: {} }).then(credentials => {
            if (callRef.current === demoted) { const next = { ...demoted, ...credentials }; callRef.current = next; setCall(next); }
          }).catch(() => {});
          showNotice('Sua participação como apresentador terminou. Você continua como ouvinte, com o microfone desligado.');
        }
      }
      if (incoming.t === 111 && incomingThread && (incoming.o?.ndcId == null || incoming.o.ndcId === ndcRef.current) && typeof incoming.o?.channelType === 'number') {
        const channelType = incoming.o.channelType;
        setChats(old => old.map(chat => chat.threadId === incomingThread ? { ...chat, extensions: { ...chat.extensions, channelType } } : chat));
        setActiveChat(current => current?.threadId === incomingThread ? { ...current, extensions: { ...current.extensions, channelType } } : current);
      }
      if (activeRef.current && matchesCallRoom(incoming, { threadId: activeRef.current.threadId, ndcId: ndcRef.current })) {
        setRoomUsers(old => updateCallPresence(old, incoming));
      }
      const message = incoming.o?.chatMessage || incoming.o?.message;
      if (incoming.t === 1000 && message?.messageId) {
        const threadId = incoming.o?.threadId || (message as Message & { threadId?: string }).threadId;
        const eventNdc = incoming.o?.ndcId;
        if (eventNdc !== undefined && eventNdc !== ndcRef.current) return;
        if (threadId === activeRef.current?.threadId) setMessages(old => old.some(m => m.messageId === message.messageId) ? old : [...old, message]);
        const channelType = channelTypeFromMessage(message);
        if (channelType !== null) setActiveChat(current => current && current.threadId === threadId ? { ...current, extensions: { ...current.extensions, channelType } } : current);
        setChats(old => old.map(c => c.threadId === threadId ? { ...c, lastMessageSummary: { content: message.content || undefined, type: message.type, mediaType: message.mediaType, author: message.author }, ...(channelType !== null ? { extensions: { ...c.extensions, channelType } } : {}), latestActivityTime: message.createdTime, unreadCount: threadId === activeRef.current?.threadId ? 0 : (c.unreadCount || 0) + 1 } : c));
      }
    });
    let lastSessionCheck = 0;
    events.onerror = () => {
      setConnected(false);
      if (Date.now() - lastSessionCheck < 15000) return;
      lastSessionCheck = Date.now();
      api('/session').catch(error => {
        if (error instanceof ApiError && error.status === 401) {
          events.close(); setCall(null); setCsrf(''); setProfile(null); setChats([]); setMessages([]); setActiveChat(null);
          showNotice('Sua sessão expirou. Entre novamente.');
        }
      });
    };
    return () => { events.close(); setConnected(false); };
  }, [profile, showNotice]);

  useEffect(() => {
    if (!activeChat || !profile) return;
    const controller = new AbortController();
    const threadId = activeChat.threadId, scopeId = ndcId;
    let running = false;
    async function refreshPresence() {
      if (running || document.hidden) return;
      running = true;
      try {
        const state = await api<{ thread: Chat; channelType: number; participants: ChannelUser[] }>(`/chats/${encodeURIComponent(threadId)}/presence`, { method: 'POST', body: { ndcId: scopeId }, signal: controller.signal });
        if (controller.signal.aborted || activeRef.current?.threadId !== threadId || ndcRef.current !== scopeId) return;
        setRoomUsers(state.participants);
        setActiveChat(current => current?.threadId === threadId ? { ...current, ...state.thread, extensions: { ...state.thread.extensions, channelType: state.channelType } } : current);
        setChats(old => old.map(chat => chat.threadId === threadId ? { ...chat, extensions: { ...chat.extensions, channelType: state.channelType } } : chat));
      } catch (error) { if (!controller.signal.aborted) showNotice(error instanceof Error ? `Não foi possível atualizar a sala: ${error.message}` : 'Não foi possível atualizar a sala.'); }
      finally { running = false; }
    }
    setRoomUsers([]);
    void refreshPresence();
    const interval = setInterval(() => void refreshPresence(), 20000);
    return () => { controller.abort(); clearInterval(interval); };
  }, [activeChat?.threadId, ndcId, profile, connected, roomRefresh, showNotice]);

  useEffect(() => {
    let cancelled = false;
    const selection = activeChat;
    const mode = roomDescription(selection?.extensions?.channelType)?.mode;
    const key = selection ? `${ndcId}:${selection.threadId}` : null;
    const task = autoQueue.current.catch(() => {}).then(async () => {
      if (cancelled || !profile) return;
      const previous = callRef.current;
      const same = previous?.threadId === selection?.threadId && previous?.ndcId === ndcId;
      // Não encerrar silenciosamente uma apresentação quando a pessoa só navega entre chats.
      if (previous && !previous.audience && !same) return;
      if (previous && (!same || !mode || autoSuppressed === key)) {
        callRef.current = null; setCall(null); setMicrophoneEnabled(false); setMediaReady(false);
        waitingRef.current = null; setWaitingToSpeak(false);
        await api('/rtc/leave', { method: 'POST', body: {} }).catch(() => {});
      }
      if (cancelled || !selection || !mode || !connected || autoSuppressed === key || document.hidden) return;
      if (callRef.current?.threadId === selection.threadId && callRef.current.ndcId === ndcId) return;
      setListening(true); setListenError('');
      const data = await api<CallSession>('/rtc/join', { method: 'POST', body: { ndcId, threadId: selection.threadId, mode, start: false, audience: true } });
      if (cancelled) { await api('/rtc/leave', { method: 'POST', body: {} }).catch(() => {}); return; }
      const next = { ...data, ndcId, threadId: selection.threadId, title: titleOf(selection) };
      callRef.current = next; setCall(next); setCallMinimized(true); setWaitingToSpeak(false);
    }).catch(error => {
      if (!cancelled) { const text = error instanceof Error ? error.message : 'Não foi possível ouvir a sala.'; setListenError(text); showNotice(text); }
    }).finally(() => { if (!cancelled) setListening(false); });
    autoQueue.current = task;
    return () => { cancelled = true; };
  }, [activeChat?.threadId, activeChat?.extensions?.channelType, ndcId, profile, connected, autoSuppressed, roomRefresh, showNotice]);

  useEffect(() => {
    const visible = () => { if (!document.hidden) setRoomRefresh(value => value + 1); };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, []);

  useEffect(() => {
    if (!activeChat || !profile) return;
    setDraft(''); setAttachment(null); setReply(null); setHasMore(false); setNextPageToken(null);
    scrollToBottom.current = true;
    const controller = new AbortController();
    setMessages([]); setLoadingMessages(true);
    const path = `/chats/${encodeURIComponent(activeChat.threadId)}/messages?ndcId=${ndcId}`;
    let busy = false;
    async function load(initial = false) {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const data = await api<{ messages: Message[]; hasMore: boolean; nextPageToken: string | null }>(path, { signal: controller.signal });
        if (!controller.signal.aborted) {
          if (initial) { setMessages(data.messages.slice().reverse()); setHasMore(data.hasMore); setNextPageToken(data.nextPageToken); }
          else setMessages(old => {
            const merged = new Map(old.map(message => [message.messageId, message]));
            data.messages.forEach(message => merged.set(message.messageId, message));
            return [...merged.values()].sort((a, b) => Date.parse(a.createdTime) - Date.parse(b.createdTime));
          });
        }
      } catch (err) { if (!controller.signal.aborted && initial) showNotice(err instanceof Error ? err.message : 'Não foi possível carregar o histórico.'); }
      finally { busy = false; if (!controller.signal.aborted) setLoadingMessages(false); }
    }
    void load(true);
    const timer = setInterval(() => void load(), 15000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [activeChat?.threadId, profile, ndcId, showNotice]);

  useEffect(() => { if (scrollToBottom.current) bottom.current?.scrollIntoView({ behavior: 'instant', block: 'end' }); }, [messages, activeChat, loadingMessages]);

  function selectCommunity(id: number) {
    if (id === ndcId) { setCommunityPicker(false); return; }
    if (call && !call.audience) { showNotice('Saia da apresentação atual antes de trocar de comunidade.'); return; }
    setNdcId(id); setActiveChat(null); setMessages([]); setChats([]); setSearch(''); setCommunityPicker(false); setMobileChats(true);
  }
  function selectChat(chat: Chat) { setStickerPicker(false); setInputMenu(false); setAutoSuppressed(null); setPresenterConfirm(false); setActiveChat(chat); setChats(old => old.map(c => c.threadId === chat.threadId ? { ...c, unreadCount: 0 } : c)); setMobileChats(false); }

  async function enterChatByLink(event: FormEvent) {
    event.preventDefault();
    if (linkBusy) return;
    if (callRef.current && !callRef.current.audience) { setLinkError('Saia da apresentação atual antes de abrir outro chat.'); return; }
    if (draft.trim() || attachment) { setLinkError('Envie ou remova seu rascunho antes de trocar de chat.'); return; }
    setLinkBusy(true); setLinkError('');
    try {
      const result = await api<{ chat: Chat; ndcId: number; joined: boolean }>('/chats/open-link', { method: 'POST', body: { url: chatLink } });
      setChats(old => [result.chat, ...(ndcRef.current === result.ndcId ? old.filter(c => c.threadId !== result.chat.threadId) : [])]);
      setNdcId(result.ndcId); setSearch(''); setFilter('all'); setDetail(false);
      setAutoSuppressed(null); setStickerPicker(false); setInputMenu(false); setReply(null);
      setActiveChat(result.chat); setMobileChats(false); setLinkDialog(false);
      const currentUrl = new URL(location.href); currentUrl.searchParams.delete('chatLink');
      history.replaceState(null, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
      showNotice(result.joined ? 'Você entrou no chat.' : 'Chat aberto.');
    } catch (error) { setLinkError(error instanceof Error ? error.message : 'Não foi possível entrar neste chat.'); }
    finally { setLinkBusy(false); }
  }

  async function olderMessages() {
    if (!activeChat || loadingMessages || !nextPageToken) return;
    setLoadingMessages(true);
    const id = activeChat.threadId, scopeId = ndcId;
    const element = messageList.current, oldHeight = element?.scrollHeight || 0;
    scrollToBottom.current = false;
    try {
      const data = await api<{ messages: Message[]; hasMore: boolean; nextPageToken: string | null }>(`/chats/${encodeURIComponent(id)}/messages?ndcId=${scopeId}&cursor=${encodeURIComponent(nextPageToken)}`);
      if (activeRef.current?.threadId !== id || ndcRef.current !== scopeId) return;
      setMessages(old => { const ids = new Set(old.map(m => m.messageId)); return [...data.messages.slice().reverse().filter(m => !ids.has(m.messageId)), ...old]; });
      setHasMore(data.hasMore);
      setNextPageToken(data.nextPageToken);
      requestAnimationFrame(() => { if (element) element.scrollTop += element.scrollHeight - oldHeight; });
    } catch (err) { showNotice(err instanceof Error ? err.message : 'Erro ao carregar mensagens anteriores.'); }
    finally { if (activeRef.current?.threadId === id && ndcRef.current === scopeId) setLoadingMessages(false); }
  }

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!activeChat || !profile || sending || uploading || (!draft.trim() && !attachment)) return;
    setSending(true);
    const current = activeChat, text = draft, media = attachment, replyId = reply?.messageId, scopeId = ndcId;
    try {
      const data = await api<{ message: Message }>(`/chats/${encodeURIComponent(current.threadId)}/messages`, { method: 'POST', body: { ndcId: scopeId, content: text, media, replyTo: replyId } });
      const message = data.message;
      if (!message.messageId) throw new Error('O serviço não confirmou a mensagem. Atualize o histórico antes de reenviar.');
      if (activeRef.current?.threadId === current.threadId && ndcRef.current === scopeId) {
        scrollToBottom.current = true;
        setMessages(old => old.some(m => m.messageId === message.messageId) ? old : [...old, message]);
        setDraft(''); setAttachment(null); setReply(null); composer.current?.focus();
      }
      setChats(old => old.map(c => c.threadId === current.threadId ? { ...c, lastMessageSummary: { content: text || 'Imagem', author: profile }, latestActivityTime: message.createdTime } : c));
    } catch (err) { showNotice(err instanceof Error ? err.message : 'Não foi possível enviar. Seu rascunho foi preservado.'); }
    finally { setSending(false); }
  }

  async function upload(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) { showNotice('Escolha uma imagem JPG, PNG, GIF ou WebP de até 8 MB.'); return; }
    const id = activeChat?.threadId, scopeId = ndcId;
    setUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file); });
      const data = await api<{ url: string }>('/media', { method: 'POST', body: { data: base64, contentType: file.type } });
      if (activeRef.current?.threadId === id && ndcRef.current === scopeId) setAttachment(data.url);
    } catch (err) { showNotice(err instanceof Error ? err.message : 'Não foi possível anexar a imagem.'); }
    finally { setUploading(false); if (fileInput.current) fileInput.current.value = ''; }
  }

  function chooseCall(mode: CallMode) {
    if (listening) { showNotice('Conectando à chamada como ouvinte…'); return; }
    if (call) {
      if (call.threadId === activeChat?.threadId && call.ndcId === ndcId) {
        if (call.audience) setPresenterConfirm(true); else setCallMinimized(false);
      } else showNotice('Você já está apresentando em outra sala. Saia dela antes de participar desta.');
      return;
    }
    const existing = roomDescription(activeRef.current?.extensions?.channelType);
    setCallMode(mode); setStartRoom(!existing); setAudience(Boolean(existing) || mode === 'projection');
  }
  async function beginCall() {
    if (!activeChat || !callMode || joining || listening) return;
    if (callRef.current) { setCallMode(null); setPresenterConfirm(true); return; }
    setJoining(true);
    try {
      const data = await api<CallSession>('/rtc/join', { method: 'POST', body: { ndcId, threadId: activeChat.threadId, mode: callMode, start: startRoom, audience: startRoom ? false : audience } });
      const next = { ...data, ndcId, threadId: activeChat.threadId, title: titleOf(activeChat) };
      callRef.current = next; setCall(next); setCallMinimized(false); setCallMode(null); setDetail(false); setAutoSuppressed(null);
    } catch (err) { showNotice(err instanceof Error ? err.message : 'Não foi possível entrar na chamada.'); }
    finally { setJoining(false); }
  }

  function reloadInterface() {
    if (draft.trim() || attachment) { showNotice('Envie ou remova seu rascunho antes de atualizar a interface.'); return; }
    location.reload();
  }

  async function reconnectCallMedia() {
    const current = callRef.current;
    if (!current) return;
    const credentials = await api<Partial<CallSession>>('/rtc/token', { method: 'POST', body: {} });
    if (callRef.current !== current) return;
    const next = { ...current, ...credentials };
    callRef.current = next; setCall(next); setMediaReady(false); setMicrophoneEnabled(false); setListenError('');
  }

  async function sendSticker(sticker: Sticker) {
    const chat = activeRef.current, communityId = ndcRef.current;
    if (!chat || sending) return;
    setSending(true);
    try {
      const data = await api<{ message: Message }>(`/chats/${encodeURIComponent(chat.threadId)}/messages`, { method: 'POST', body: { ndcId: communityId, content: '', stickerId: sticker.stickerId, ...(reply ? { replyTo: reply.messageId } : {}) } });
      if (activeRef.current?.threadId === chat.threadId && ndcRef.current === communityId) {
        setMessages(old => old.some(m => m.messageId === data.message.messageId) ? old : [...old, data.message]);
        setReply(null); scrollToBottom.current = true;
      }
    } finally { setSending(false); }
  }

  function openSpeakerConfirmation() {
    if (presenterBusy || listening) return;
    const current = callRef.current;
    if (current && current.threadId === activeRef.current?.threadId && current.ndcId === ndcRef.current) {
      if (waitingRef.current) { void cancelSpeakerRequest(); return; }
      if (current.audience) setPresenterConfirm(true);
      else callControls.current?.toggleMicrophone();
    } else if (roomDescription(activeRef.current?.extensions?.channelType)) {
      setAutoSuppressed(null); setRoomRefresh(value => value + 1);
    } else chooseCall('voice');
  }

  function applyPresenterCall(next: CallSession, previous: CallSession) {
    if (callRef.current?.threadId !== previous.threadId || callRef.current.ndcId !== previous.ndcId) return;
    const value = { ...previous, ...next, title: previous.title };
    callRef.current = value; setCall(value); setMicrophoneEnabled(false); setMediaReady(false); setWaitingToSpeak(false); waitingRef.current = null;
  }

  async function confirmSpeaker() {
    const current = callRef.current;
    if (!current || !current.audience || presenterBusy) return;
    setPresenterBusy(true);
    const key = `${current.ndcId}:${current.threadId}`; waitingRef.current = key;
    try {
      const result = await api<{ status: 'waiting' | 'presenter'; call?: CallSession }>('/rtc/presenter', { method: 'POST', body: { ndcId: current.ndcId, threadId: current.threadId } });
      if (result.status === 'presenter' && result.call) { applyPresenterCall(result.call, current); showNotice('Você entrou como participante. O microfone continua desligado; ative-o quando quiser.'); }
      else if (callRef.current?.audience && waitingRef.current === key) { setWaitingToSpeak(true); showNotice('Pedido enviado. Você continua ouvindo enquanto aguarda a liberação do apresentador.'); }
      setPresenterConfirm(false);
    } catch (error) { waitingRef.current = null; showNotice(error instanceof Error ? error.message : 'Não foi possível solicitar participação.'); }
    finally { setPresenterBusy(false); }
  }

  async function acceptApproval() {
    const current = callRef.current;
    if (!current || !current.audience || !waitingRef.current || approvalBusy.current) return;
    const key = `${current.ndcId}:${current.threadId}`;
    if (waitingRef.current !== key) return;
    approvalBusy.current = true; setPresenterBusy(true);
    try {
      const result = await api<{ status: string; call: CallSession }>('/rtc/presenter/accept', { method: 'POST', body: { ndcId: current.ndcId, threadId: current.threadId } });
      if (waitingRef.current === key) { applyPresenterCall(result.call, current); showNotice('O apresentador liberou sua participação. Seu microfone continua desligado.'); }
    } catch (error) { showNotice(error instanceof Error ? error.message : 'Não foi possível concluir a aprovação.'); }
    finally { approvalBusy.current = false; setPresenterBusy(false); }
  }

  async function cancelSpeakerRequest() {
    const current = callRef.current;
    if (!current || presenterBusy) return;
    waitingRef.current = null; setWaitingToSpeak(false); setPresenterBusy(true);
    try { await api('/rtc/presenter/cancel', { method: 'POST', body: { ndcId: current.ndcId, threadId: current.threadId } }); showNotice('Pedido cancelado. Você continua como ouvinte.'); }
    catch (error) { showNotice(error instanceof Error ? error.message : 'Não foi possível cancelar o pedido.'); }
    finally { setPresenterBusy(false); }
  }

  if (checking) return <div className="boot"><Brand /><LoaderCircle className="spin" /></div>;
  if (!profile) return <><Login onLogin={login} />{notice && <div className="toast" role="status"><Info size={18} />{notice}<button className="icon-button" aria-label="Fechar aviso" onClick={() => setNotice('')}><X size={16} /></button></div>}</>;

  const community = communities.find(c => c.ndcId === ndcId);
  const currentTitle = community?.name || 'Meu universo';
  const filtered = chats.filter(c => titleOf(c).toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')) && (filter !== 'unread' || c.unreadCount) && (filter !== 'groups' || (c.membersCount || 0) > 2));
  const members = activeChat?.membersSummary || activeChat?.extensions?.lastMembersSummary || [];
  const liveRoom = roomDescription(activeChat?.extensions?.channelType);
  const liveUsers = roomUsers.filter(user => !user.isOffline && user.joinRole > 0);
  const thisCall = call?.threadId === activeChat?.threadId && call?.ndcId === ndcId ? call : null;
  const needsApproval = !thisCall?.presenterPolicy?.organizer && (activeChat?.extensions?.vvChatJoinType || thisCall?.presenterPolicy?.joinType || 1) !== 1;

  return <div className={`workspace ${mobileChats ? 'mobile-list' : 'mobile-thread'} ${detail ? 'details-open' : ''}`} style={{ '--community-color': androidColor(community?.themePack?.themeColor) || '#00ce7d' } as CSSProperties}>
    <aside className="server-rail" aria-label="Comunidades"><button className={`rail-home ${ndcId === 0 ? 'active' : ''}`} title="Meu universo" aria-label="Meu universo" onClick={() => selectCommunity(0)}><Brand compact /></button><div className="rail-divider" />
      {communities.slice(0, 8).map(c => <button key={c.ndcId} className={`community-icon ${ndcId === c.ndcId ? 'active' : ''}`} title={c.name} aria-label={`Comunidade ${c.name}`} onClick={() => selectCommunity(c.ndcId)}><Avatar name={c.name} url={c.icon} /></button>)}
      <button className="rail-more" title="Todas as comunidades" aria-label="Todas as comunidades" onClick={() => setCommunityPicker(true)}><Compass size={22} /></button><div className="rail-spacer" /><button className="rail-settings" title="Preferências" aria-label="Preferências" onClick={() => setSettings(true)}><Settings2 size={21} /></button><button className="profile-rail" title="Minha conta" aria-label="Minha conta" onClick={() => setSettings(true)}><Avatar name={profile.nickname} url={profile.icon} profile={profile} /><span className={!connected ? 'offline-dot' : 'live-dot'} /></button>
    </aside>
    <aside className="chat-sidebar"><button className="universe-picker" onClick={() => setCommunityPicker(true)}><div><span className="eyebrow">SEU ESPAÇO</span><h1>{currentTitle}</h1></div><ChevronDown size={18} /></button>
      <div className="sidebar-section-title"><h2>Conversas <span>{chats.length}</span></h2><button className="icon-button accent open-chat-link-button" aria-label="Abrir chat por link" title="Abrir chat por link" onClick={() => { setLinkError(''); setLinkDialog(true); }}><ApkIcon name="ic_chat_input_plus_no_circle" /></button></div>
      <label className="search-field"><Search size={17} /><input aria-label="Buscar uma conversa" placeholder="Buscar uma conversa" value={search} onChange={e => setSearch(e.target.value)} /><kbd>⌕</kbd></label>
      <div className="chat-filters">{[['all', 'Todas'], ['unread', 'Não lidas'], ['groups', 'Em grupo']].map(([value, label]) => <button key={value} className={filter === value ? 'selected' : ''} onClick={() => setFilter(value)}>{label}</button>)}</div>
      <div className="chat-list">{loadingChats ? Array.from({ length: 4 }, (_, i) => <div key={i} className="chat-skeleton"><span /><div><i /><i /></div></div>) : chatError ? <div className="list-empty"><Info size={24} /><p>{chatError}</p><small>Se a sessão expirou, saia e entre novamente.</small></div> : !filtered.length ? <div className="list-empty"><MessageCircle size={28} /><p>{search ? 'Nenhuma conversa encontrada.' : filter === 'unread' ? 'Tudo em dia por aqui.' : 'Nenhuma conversa neste espaço.'}</p><small>Escolha outra comunidade ou confira seu aplicativo.</small></div> : filtered.map(chat => <button key={chat.threadId} className={`chat-row ${activeChat?.threadId === chat.threadId ? 'selected' : ''}`} onClick={() => selectChat(chat)}>
        <Avatar name={titleOf(chat)} url={chat.icon || chat.membersSummary?.[0]?.icon} /><div className="chat-row-main"><div><b>{titleOf(chat)}</b><time>{time(chat.latestActivityTime)}</time></div><p>{previewOf(chat)}</p><span className="chat-meta">{roomDescription(chat.extensions?.channelType) ? <span className="chat-live-label"><span className="live-dot" />Em chamada</span> : (chat.membersCount || 0) > 2 ? <><Users size={11} />{chat.membersCount} pessoas</> : <><MessageCircle size={11} />Conversa</>}</span></div>{!!chat.unreadCount && <span className="unread-badge">{chat.unreadCount > 99 ? '99+' : chat.unreadCount}</span>}
      </button>)}</div>
      <div className="sidebar-bottom"><span className={connected ? 'live-dot' : 'offline-dot'} /><span>{connected ? 'Conectado em tempo real' : 'Atualização periódica ativa'}</span><span className="version">0.1</span></div>
    </aside>
    <main className="chat-main native-chat" data-native-chat style={activeChat ? { backgroundImage: `linear-gradient(#0000001a,#0000001a),url("${chatWallpaper(activeChat) || 'https://media.altamino.top/default-chat-room-background/10_00.png'}")` } : undefined}>
      {activeChat ? <><header className="chat-header"><button className="icon-button native-back" aria-label="Voltar às conversas" onClick={() => { setMobileChats(true); if (!callRef.current || callRef.current.audience) setActiveChat(null); }}><ApkIcon name="ic_back" /></button>{liveRoom && <span className="native-live-badge">AO VIVO</span>}<div className="chat-header-title"><h2>{titleOf(activeChat)} <span className="native-member-count">({activeChat.membersCount || members.length})</span></h2></div><button className="icon-button native-chat-settings" title="Sobre a conversa" aria-label="Sobre a conversa" onClick={() => setDetail(!detail)}><ApkIcon name="ic_chat_setting" /></button>{liveRoom && <button className="icon-button native-close-chat" aria-label="Fechar conversa" onClick={() => { if (callRef.current && !callRef.current.audience) { showNotice('Saia da apresentação antes de fechar a conversa.'); return; } setActiveChat(null); setMobileChats(true); }}><ApkIcon name="ic_actionbar_close" /></button>}</header>
        {activeChat.extensions?.pinAnnouncement && activeChat.extensions.announcement && <div className="native-announcement"><ApkIcon name="ic_chat_announcement" /><span>{activeChat.extensions.announcement}</span></div>}
        {liveRoom?.mode === 'voice' ? <NativeCallHeader users={roomUsers} organizer={activeChat.author || members.find(member => member.uid === activeChat.uid)} speakingIds={speakingIds} connected={Boolean(thisCall && mediaReady)} error={listenError} onControls={() => setCallMinimized(false)} onAudio={() => callControls.current?.startAudio()} onReconnect={() => callControls.current?.reconnect()} /> : liveRoom && <div className="active-call-banner" data-active-call><span className="active-call-icon">{liveRoom.mode === 'projection' ? <Film size={20} /> : liveRoom.mode === 'video' ? <Video size={20} /> : <Headphones size={19} />}</span><div className="active-call-description"><strong>{liveRoom.label}</strong><span>{listenError || (thisCall ? mediaReady ? waitingToSpeak ? 'Conectado como ouvinte · aguardando aprovação para falar' : thisCall.audience ? remoteAudioAvailable ? 'Faixa de áudio disponível · microfone desligado' : 'Conectado como ouvinte · aguardando áudio dos participantes' : microphoneEnabled ? 'Você está participando · microfone ligado' : 'Você está participando · microfone desligado' : 'Conectando ao áudio da sala…' : listening ? 'Conectando como ouvinte…' : autoSuppressed ? 'Áudio da sala interrompido por você' : 'Tentando conectar ao áudio da sala')}</span></div><div className="active-call-avatars">{liveUsers.slice(0, 3).map(user => <Avatar key={user.userProfile?.uid || user.channelUid} name={user.userProfile?.nickname || 'Participante'} url={user.userProfile?.icon} />)}</div>{thisCall ? <>{listenError && /WebRTC|credencial|conexão|conectar/i.test(listenError) && <button className="button secondary small" onClick={() => callControls.current?.reconnect()}>Reconectar</button>}<button className="icon-button" aria-label="Liberar som da chamada" title="Liberar som da chamada" onClick={() => callControls.current?.startAudio()}><Volume2 size={18} /></button><button className="button secondary small" onClick={() => setCallMinimized(!callMinimized)}>{callMinimized ? 'Ver sala' : 'Minimizar'}</button></> : <button className="button primary small" disabled={listening} onClick={() => { setAutoSuppressed(null); setRoomRefresh(value => value + 1); }}>Ouvir sala <Headphones size={14} /></button>}</div>}
        <div className="conversation-layout"><div className="conversation-column"><div className="message-list" ref={messageList} onScroll={() => { const el = messageList.current; if (el) scrollToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; }}>
          {hasMore && <button className="load-older" disabled={loadingMessages} onClick={() => void olderMessages()}>{loadingMessages ? <LoaderCircle size={15} className="spin" /> : <ArrowDown size={14} />} Mensagens anteriores</button>}
          {loadingMessages && !messages.length ? <div className="message-loading"><LoaderCircle className="spin" size={24} />Carregando mensagens…</div> : !messages.length ? <div className="empty-thread"><Leaf size={28} /><p>Uma conversa começa com um oi.</p></div> : messages.map((message, index) => {
            const previousTime = messages[index - 1]?.createdTime;
            const timeBreak = !previousTime || Math.abs(Date.parse(message.createdTime) - Date.parse(previousTime)) > 300000;
            const system = describeSystemMessage(message);
            if (system) return <article key={message.messageId} className={`chat-system-event ${system.kind}`}><span className="system-event-icon">{system.kind === 'call-start' || system.kind === 'call-end' ? <Phone size={13} /> : system.kind === 'join' || system.kind === 'leave' ? <Users size={13} /> : <Info size={12} />}</span><span>{system.text}</span><time>{time(message.createdTime)}</time>{system.kind === 'call-start' && liveRoom && !call && <button onClick={() => chooseCall(liveRoom.mode)}>Entrar <ArrowRight size={12} /></button>}</article>;
            const own = message.author?.uid === profile.uid;
            const previous = messages[index - 1];
            const grouped = previous && !describeSystemMessage(previous) && previous.author?.uid === message.author?.uid && Math.abs(Date.parse(message.createdTime) - Date.parse(previous.createdTime)) < 180000;
            const media = safeUrl(message.mediaValue);
            const voice = audioMessageMedia(message);
            const sticker = stickerPresentation(message);
            const bubble = activeChat.chatBubbles?.[message.author?.uid || ''];
            return <Fragment key={message.messageId}>{timeBreak && <div className="native-time"><time dateTime={message.createdTime}>{new Date(message.createdTime).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</time></div>}<article className={`message ${own ? 'own' : ''} ${grouped ? 'grouped' : ''}`}>
              <div className="message-avatar">{!grouped && <Avatar name={message.author?.nickname || 'Pessoa'} url={message.author?.icon} profile={message.author} />}</div>
              <div className="message-body">{!grouped && <div className="message-author"><Nickname profile={message.author} /></div>}
                <NativeBubble resource={bubble} transparent={Boolean(sticker)} own={own}>{message.extensions?.replyMessage && <blockquote>{message.extensions.replyMessage.author?.nickname}: {message.extensions.replyMessage.content}</blockquote>}
                  {message.content && <NativeText text={message.content} />}{sticker ? sticker.src ? <img className="message-sticker" src={sticker.src} alt={sticker.name || 'Figurinha'} loading="lazy" referrerPolicy="no-referrer" /> : sticker.emoji ? <span className="message-sticker-emoji">{sticker.emoji}</span> : <span className="sticker-unavailable">Figurinha indisponível</span> : voice ? <AudioPlayer src={voice.src} durationHint={voice.duration} fallbackSrc={`/api/chats/${encodeURIComponent(activeChat.threadId)}/messages/${encodeURIComponent(message.messageId)}/audio?ndcId=${ndcId}`} /> : media && ([100, undefined].includes(message.mediaType) ? <a href={media} target="_blank" rel="noreferrer"><img className="message-image" src={media} alt="Imagem enviada na conversa" loading="lazy" referrerPolicy="no-referrer" /></a> : <a href={media} target="_blank" rel="noreferrer">Abrir mídia</a>)}
                  {!message.content && !media && !voice && !sticker && <p className="subtle">{message.type === 100 ? 'Mensagem removida' : 'Mensagem de sistema ou conteúdo não suportado nesta versão.'}</p>}{own && <span className="message-delivery" title={'Confirmada pelo serviço'}><Check size={12} /></span>}
                </NativeBubble>
              </div><button className="message-reply icon-button" aria-label={`Responder a ${message.author?.nickname || 'mensagem'}`} title="Responder" onClick={() => { setReply(message); composer.current?.focus(); }}><Reply size={15} /></button>
            </article></Fragment>;
          })}<div ref={bottom} />
        </div>
        {inputMenu && <div className="native-input-options" role="menu" aria-label="Opções do chat"><button type="button" role="menuitem" onClick={() => { fileInput.current?.click(); setInputMenu(false); }}><ApkIcon name="ic_chat_background_user_upload" />Imagem</button><button type="button" role="menuitem" onClick={() => { chooseCall('voice'); setInputMenu(false); }}><ApkIcon name="ic_chat_input_voice" />Voz</button><button type="button" role="menuitem" onClick={() => { chooseCall('video'); setInputMenu(false); }}><ApkIcon name="ic_chat_go_live" />Vídeo</button><button type="button" role="menuitem" onClick={() => { chooseCall('projection'); setInputMenu(false); }}><ApkIcon name="online_category_screen_room" />Projeção</button></div>}
        {stickerPicker && <StickerPicker key={`${ndcId}:${activeChat.threadId}`} ndcId={ndcId} onClose={() => setStickerPicker(false)} onSend={sendSticker} onEmoji={emoji => { setDraft(old => (old + emoji).slice(0, 10000)); composer.current?.focus(); }} />}
        <form className="composer-area" onSubmit={event => void send(event)}>
          {reply && <div className="reply-preview"><Reply size={16} /><div><b>Respondendo a {reply.author?.nickname || 'Participante'}</b><p>{reply.content || 'Mídia'}</p></div><button type="button" className="icon-button" aria-label="Cancelar resposta" onClick={() => setReply(null)}><X size={16} /></button></div>}
          {attachment && <div className="attachment-preview"><img src={safeUrl(attachment)} alt="Imagem para enviar" /><span>Imagem anexada</span><button type="button" className="icon-button" aria-label="Remover anexo" onClick={() => setAttachment(null)}><X size={16} /></button></div>}
          <div className="composer"><button type="button" className="icon-button" aria-label="Opções do chat" title="Opções do chat" aria-expanded={inputMenu} disabled={sending || uploading} onClick={() => { setInputMenu(!inputMenu); setStickerPicker(false); }}>{uploading ? <LoaderCircle size={20} className="spin" /> : <ApkIcon name="ic_chat_input_menu_button" />}</button><input ref={fileInput} type="file" accept="image/jpeg,image/png,image/gif,image/webp" hidden onChange={e => void upload(e.target.files?.[0])} />
            <button type="button" className="icon-button emoji-button" title="Figurinhas e emojis" aria-label="Figurinhas e emojis" aria-expanded={stickerPicker} onClick={() => { setStickerPicker(!stickerPicker); setInputMenu(false); }}><ApkIcon name={stickerPicker ? 'ic_chat_input_keyboard' : 'ic_chat_input_sticker_button'} /></button><textarea ref={composer} rows={1} aria-label="Escrever mensagem" placeholder="Envie uma mensagem..." maxLength={10000} value={draft} disabled={sending} onChange={e => setDraft(e.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
            <button type="button" className={`composer-call-button ${liveRoom && (!thisCall || thisCall.audience) ? 'native-join-call' : ''} ${thisCall ? thisCall.audience ? 'is-listening' : microphoneEnabled ? 'is-speaking' : 'is-muted' : ''}`} title={thisCall ? thisCall.audience ? waitingToSpeak ? 'Cancelar pedido para falar' : 'Participar da call' : microphoneEnabled ? 'Desligar microfone da call' : 'Ligar microfone da call' : 'Entrar na call'} aria-label={thisCall ? thisCall.audience ? waitingToSpeak ? 'Cancelar pedido para falar' : 'Participar da call' : microphoneEnabled ? 'Desligar microfone da call' : 'Ligar microfone da call' : 'Entrar na call'} disabled={listening || presenterBusy || Boolean(thisCall && !thisCall.audience && !mediaReady)} onClick={openSpeakerConfirmation}>{listening || presenterBusy || (thisCall?.audience && waitingToSpeak) ? <LoaderCircle size={19} className="spin" /> : thisCall && !thisCall.audience ? microphoneEnabled ? <ApkIcon name="ic_chat_input_voice" /> : <ApkIcon name="ic_chat_input_voice" className="mic-disabled" /> : <ApkIcon name={liveRoom ? "ic_rtc_join_audio" : "ic_chat_go_live"} />}{liveRoom && (!thisCall || thisCall.audience) && <span>{waitingToSpeak ? "Aguardando" : "Entrar"}</span>}</button><button className="send-button" disabled={sending || uploading || (!draft.trim() && !attachment)} aria-label="Enviar mensagem">{sending ? <LoaderCircle size={19} className="spin" /> : <ApkIcon name="ic_chat_bottom_send" />}</button>
          </div><div className="composer-hint"><span><kbd>Enter</kbd> para enviar <span>·</span> <kbd>Shift + Enter</kbd> para uma nova linha</span><span>{draft.length > 9500 ? `${draft.length}/10000` : <><Leaf size={11} /> Conecte com gentileza.</>}</span></div>
        </form></div>
        {call && <Suspense fallback={<div className="call-panel is-minimized"><LoaderCircle className="spin" /></div>}><CallPanel call={call} packet={packet} onEnd={endCall} onNotice={showNotice} minimized={callMinimized} onMinimize={() => setCallMinimized(true)} onRequestPresenter={openSpeakerConfirmation} controlsRef={callControls} onMicrophoneState={setMicrophoneEnabled} onConnectionState={setMediaReady} onMediaError={setListenError} onReconnect={reconnectCallMedia} onReload={reloadInterface} presence={roomUsers} ownUid={profile.uid} onRemoteAudioState={setRemoteAudioAvailable} onSpeakingChanged={setSpeakingIds} /></Suspense>}
        </div>
      </> : <div className="welcome-space"><button className="icon-button mobile-back" aria-label="Ver conversas" onClick={() => setMobileChats(true)}><Menu /></button><div className="welcome-art"><MessageCircle size={54} /><Sparkles size={23} /></div><span className="eyebrow">UM LUGAR PARA PERTENCER</span><h1>Que bom te ver,<br /><em>{profile.nickname.split(' ')[0]}.</em></h1><p>Escolha uma conversa ao lado.<br />Seu próximo “eu também” pode estar bem aqui.</p><div className="welcome-pills"><span><MessageCircle size={15} />Conversas</span><span><Headphones size={15} />Chamadas</span><span><Film size={15} />Projeção</span></div><small>Cliente web experimental · integrações em validação</small></div>}
    </main>
    {detail && activeChat && <aside className="detail-sidebar"><div className="detail-top"><span>Sobre a conversa</span><button className="icon-button" aria-label="Fechar detalhes" onClick={() => setDetail(false)}><X size={19} /></button></div><div className="detail-profile"><Avatar name={titleOf(activeChat)} url={activeChat.icon} /><h2>{titleOf(activeChat)}</h2><span className="pill"><Users size={12} />{activeChat.membersCount || '—'} pessoas</span></div><div className="detail-section"><h3>UM POUCO SOBRE ESTE LUGAR</h3><p>{activeChat.content || 'A conversa não tem uma descrição disponível.'}</p></div><div className="detail-section"><h3>PESSOAS NESTA CONVERSA</h3>{members.length ? members.slice(0, 8).map(member => <div className="member-row" key={member.uid}><Avatar name={member.nickname} url={member.icon} profile={member} /><Nickname profile={member} /></div>) : <p className="subtle">A lista de participantes não foi fornecida pelo serviço.</p>}</div><div className="room-promo"><span><Film size={20} /></span><h3>Aperte o play.<br />Compartilhe o momento.</h3><p>Assista junto na sala de projeção.</p><button className="button secondary small" onClick={() => chooseCall('projection')}>Abrir sala <ArrowRight size={14} /></button></div><div className="detail-footer"><ShieldCheck size={15} />Respeite as regras da comunidade.</div></aside>}
    {notice && <div className="toast" role="status"><Info size={18} />{notice}<button className="icon-button" aria-label="Fechar aviso" onClick={() => setNotice('')}><X size={16} /></button></div>}
    {linkDialog && <div className="modal-scrim" onClick={() => { if (!linkBusy) setLinkDialog(false); }}><section className="modal chat-link-modal" role="dialog" aria-modal="true" aria-label="Abrir chat por link" onClick={event => event.stopPropagation()}><div className="modal-heading"><h2>Abrir chat por link</h2><button className="icon-button" aria-label="Fechar entrada por link" disabled={linkBusy} onClick={() => setLinkDialog(false)}><X /></button></div><p className="subtle">Se você ainda não participa, sua conta entrará no chat. Chats fechados continuam exigindo convite ou permissão.</p><form onSubmit={event => void enterChatByLink(event)}><label htmlFor="chat-link">Link do AltAmino</label><input id="chat-link" type="url" required maxLength={300} placeholder="https://altamino.top/p/..." value={chatLink} disabled={linkBusy} onChange={event => setChatLink(event.target.value)} />{linkError && <div className="inline-error" role="alert">{linkError}</div>}<button className="button primary" disabled={linkBusy || !chatLink.trim()}>{linkBusy ? <LoaderCircle size={18} className="spin" /> : 'Entrar e abrir chat'}</button></form></section></div>}
    {communityPicker && <div className="modal-scrim" onClick={() => setCommunityPicker(false)}><section className="modal" role="dialog" aria-modal="true" aria-label="Escolher comunidade" onClick={e => e.stopPropagation()}><div className="modal-heading"><h2>Seu universo, seus espaços.</h2><button className="icon-button" aria-label="Fechar comunidades" onClick={() => setCommunityPicker(false)}><X /></button></div><p className="subtle">Escolha onde você quer conversar.</p><button className="community-pick" onClick={() => selectCommunity(0)}><span className="welcome-icon"><Globe2 size={20} /></span><div><b>Meu universo</b><small>Conversas globais da sua conta</small></div><ChevronRight size={18} /></button>{communities.map(c => <button className="community-pick" key={c.ndcId} onClick={() => selectCommunity(c.ndcId)}><Avatar name={c.name} url={c.icon} /><div><b>{c.name}</b><small>{c.membersCount?.toLocaleString('pt-BR') || 'Sua'} comunidade</small></div><ChevronRight size={18} /></button>)}{!communities.length && <p className="subtle">Nenhuma comunidade carregada. Confira seu vínculo no aplicativo.</p>}</section></div>}
    {settings && <div className="modal-scrim" onClick={() => setSettings(false)}><section className="modal settings-modal" role="dialog" aria-modal="true" aria-label="Preferências" onClick={e => e.stopPropagation()}><div className="modal-heading"><h2>Do seu jeito.</h2><button className="icon-button" aria-label="Fechar preferências" onClick={() => setSettings(false)}><X /></button></div><div className="settings-profile"><Avatar name={profile.nickname} url={profile.icon} profile={profile} /><div><b>{profile.nickname}</b><p className="subtle">{'Conectado ao AltAmino'}</p></div></div><button className="settings-row" onClick={() => setLight(!light)}>{light ? <Sun size={20} /> : <Moon size={20} />}<div><b>Aparência</b><small>{light ? 'Tema claro' : 'Tema escuro'} · clique para alternar</small></div><ChevronRight size={18} /></button><div className="compatibility-card"><ShieldCheck size={21} /><h3>Transparência sobre esta versão</h3><p>Este é um cliente independente reconstruído a partir do APK 3.4.33730. Login e mensagens em tempo real foram confirmados na sua conta. Chamadas usam Agora ou LiveKit conforme a credencial real do serviço.</p><p>Ícones e medidas do chat vêm do APK. Wallpapers, nicks coloridos, molduras, níveis, Amino+ e figurinhas usam os dados da conta. Feed, criação de chats, moderação completa e push ainda não estão implementados. A paridade visual total e a projeção com Android continuam em validação.</p><p>Sua senha não é salva. Ao sair, a sessão é eliminada da memória deste servidor.</p></div><button className="button logout-button" onClick={() => void logout()}><LogOut size={17} />{'Sair da conta'}</button></section></div>}
    {presenterConfirm && <div className="modal-scrim" onClick={() => { if (!presenterBusy) setPresenterConfirm(false); }}><section className="modal call-modal" role="dialog" aria-modal="true" aria-label="Confirmar participação na chamada" onClick={event => event.stopPropagation()}><div className="modal-heading"><span className="welcome-icon"><Mic size={23} /></span><button className="icon-button" aria-label="Cancelar confirmação" disabled={presenterBusy} onClick={() => setPresenterConfirm(false)}><X /></button></div><h2>Participar desta chamada?</h2><p className="subtle">{activeChat && titleOf(activeChat)}</p><div className="call-permission-note"><ShieldCheck size={20} /><div><b>{needsApproval ? 'Esta sala exige aprovação' : 'Esta sala permite entrada direta'}</b><p>{needsApproval ? 'Ao confirmar, seu pedido será enviado ao apresentador. Você continua ouvindo enquanto aguarda a liberação.' : 'Ao confirmar, você poderá participar da chamada. Depois, use o botão de microfone para escolher quando falar.'}</p></div></div><p className="microphone-privacy"><MicOff size={17} />Seu microfone e sua câmera permanecem desligados até você ativá-los.</p><button className="button primary" disabled={presenterBusy} onClick={() => void confirmSpeaker()}>{presenterBusy ? <LoaderCircle size={18} className="spin" /> : <>{needsApproval ? 'Solicitar participação' : 'Confirmar participação'}<ArrowRight size={17} /></>}</button></section></div>}
    {callMode && <div className="modal-scrim" onClick={() => { if (!joining) setCallMode(null); }}><section className="modal call-modal" role="dialog" aria-modal="true" aria-label="Entrar em chamada" onClick={e => e.stopPropagation()}><div className="modal-heading"><span className="welcome-icon">{callMode === 'voice' ? <Phone /> : callMode === 'video' ? <Video /> : <Film />}</span><button className="icon-button" aria-label="Cancelar chamada" disabled={joining} onClick={() => setCallMode(null)}><X /></button></div><h2>{callMode === 'projection' ? 'Uma sessão juntos?' : 'A conversa pode ir além.'}</h2><p className="subtle">{activeChat && titleOf(activeChat)} · {callMode === 'voice' ? 'Chamada de voz' : callMode === 'video' ? 'Chamada de vídeo' : 'Sala de projeção'}</p><label className="checkbox-row"><input type="checkbox" checked={startRoom} onChange={e => setStartRoom(e.target.checked)} disabled={joining} /><span><b>Iniciar uma nova sala</b><small>Exige permissão do chat. Não muda as regras de entrada da sala.</small></span></label>{!startRoom && <label className="checkbox-row"><input type="checkbox" checked={audience} onChange={e => setAudience(e.target.checked)} disabled={joining} /><span><b>Entrar como ouvinte</b><small>Sem ativar microfone ou câmera.</small></span></label>}<p className="microphone-privacy"><MicOff size={17} />A câmera e o microfone só são ativados quando você clicar nos controles e permitir o acesso.</p><button className="button primary" disabled={joining || listening} onClick={() => void beginCall()}>{joining ? <LoaderCircle size={18} className="spin" /> : <>{startRoom ? 'Iniciar sala' : 'Entrar na sala'}<ArrowRight size={17} /></>}</button></section></div>}
  </div>;
}
