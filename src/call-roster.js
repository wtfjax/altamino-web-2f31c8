/** SRLiveUserLayout: role 1 = presenter, role 2 = audience; host is explicit isHost,
 * disambiguated by the real organizer because public WS flags every presenter. Never choose the first speaker as host. */
export function nativeCallRoster(users, organizer, speakingIds = []) {
  const active = new Map();
  for (const user of Array.isArray(users) ? users : []) {
    if (!user || user.isOffline || ![1, 2].includes(Number(user.joinRole))) continue;
    if (!user.userProfile?.uid && user.channelUid == null) continue;
    const key = user.userProfile?.uid || String(user.channelUid);
    active.set(key, user);
  }
  const list = [...active.values()];
  const hosts = list.filter(u => Number(u.joinRole) === 1 && u.isHost === true);
  // Public WS sets isHost for EVERY presenter. Disambiguate with the real
  // chat organizer, never arbitrarily promote the first flagged speaker.
  const host = organizer?.uid ? list.find(u => u.userProfile?.uid === organizer.uid)
    : hosts.length === 1 ? hosts[0] : undefined;
  const hostProfile = organizer || host?.userProfile;
  const hostUid = hostProfile?.uid;
  const speaking = new Set(speakingIds.map(String));
  const isSpeaking = user => Boolean(user && (
    speaking.has(String(user.channelUid)) || (user.userProfile?.uid && speaking.has(user.userProfile.uid))
  ));
  return {
    host, hostProfile,
    hostSpeaking: host ? isSpeaking(host) : Boolean(hostUid && speaking.has(hostUid)),
    attendees: list.filter(u => u.userProfile?.uid !== hostUid),
    audience: list.filter(u => Number(u.joinRole) === 2 && u.userProfile?.uid !== hostUid),
    presenters: list.filter(u => Number(u.joinRole) === 1 && u.userProfile?.uid !== hostUid),
    count: list.length,
    isSpeaking,
  };
}
/** No timer, fake energy or inferred speech from membership/role. */
export function activeSpeakerIdentities(participants) {
  return [...new Set([...participants].filter(p => p.isSpeaking && [...p.trackPublications.values()].some(track => track.kind === 'audio' && !track.isMuted)).map(p => p.identity))].sort();
}
