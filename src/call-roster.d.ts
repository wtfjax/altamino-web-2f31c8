import type {ChannelUser, Profile} from './types';
export function nativeCallRoster(users: ChannelUser[], organizer?: Profile, speakingIds?: string[]): {host?: ChannelUser; hostProfile?: Profile; hostSpeaking: boolean; attendees: ChannelUser[]; audience: ChannelUser[]; presenters: ChannelUser[]; count: number; isSpeaking: (user: ChannelUser) => boolean};

export function activeSpeakerIdentities(participants: Iterable<{identity: string; isSpeaking?: boolean; trackPublications: ReadonlyMap<string, {kind: string; isMuted: boolean}>}>): string[];
