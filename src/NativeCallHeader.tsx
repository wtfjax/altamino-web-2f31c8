import { NativeAvatar } from './NativePresentation';
import { nativeCallRoster } from './call-roster.js';
import type { ChannelUser, Profile } from './types';

export default function NativeCallHeader({ users, organizer, speakingIds, connected, error, onControls, onAudio, onReconnect }: {
  users: ChannelUser[]; organizer?: Profile; speakingIds: string[]; connected: boolean; error: string;
  onControls: () => void; onAudio: () => void; onReconnect: () => void;
}) {
  const roster = nativeCallRoster(users, organizer, speakingIds);
  function portrait(profile: Profile | undefined, speaking: boolean, size: 'host' | 'audience' | 'presenter', host = false) {
    return <div className={`native-call-person ${size} ${speaking ? 'is-speaking' : ''}`}
      data-speaking={speaking ? 'true' : 'false'} title={profile?.nickname || 'Participante'}>
      <div className="native-call-portrait">
        <NativeAvatar name={profile?.nickname || 'Participante'} profile={profile} />
        {speaking && <span className="native-speaking-ring" aria-hidden="true" />}
        {host && <span className="native-host-label">Anfitrião</span>}
      </div>
      {size === 'presenter' && <span className="native-call-name" dir="auto">{profile?.nickname || 'Participante'}</span>}
      {speaking && <span className="sr-only">Falando</span>}
    </div>;
  }
  return <section className="native-call-header" aria-label="Participantes da chamada" data-native-call-header>
    <div className="native-live-users">
      {roster.hostProfile && portrait(roster.hostProfile, connected && roster.hostSpeaking, 'host', true)}
      <div className="native-call-count" aria-label={`${roster.count} pessoas na sala`}><i /><span>{roster.count}</span></div>
      <div className="native-call-audience" role="list" aria-label="Participantes">
        {roster.attendees.map(user => <div role="listitem" key={user.userProfile?.uid || user.channelUid}>
          {portrait(user.userProfile, connected && roster.isSpeaking(user), 'audience')}
        </div>)}
      </div>
      <button type="button" className="native-call-more" aria-label="Controles da chamada" title="Controles da chamada" onClick={onControls}>•••</button>
    </div>
    {!!roster.presenters.length && <div className="native-voice-presenters" role="list" aria-label="Apresentadores">
      {roster.presenters.map(user => <div role="listitem" key={user.userProfile?.uid || user.channelUid}>
        {portrait(user.userProfile, connected && roster.isSpeaking(user), 'presenter')}
      </div>)}
    </div>}
    {(!connected || error) && <div className="native-call-status" role={error ? 'status' : undefined}>
      <span>{error || 'Conectando ao áudio da sala…'}</span>
      {error && <><button type="button" onClick={onAudio}>Liberar som</button><button type="button" onClick={onReconnect}>Reconectar</button></>}
    </div>}
  </section>;
}