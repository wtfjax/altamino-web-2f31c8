import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nativeCallRoster, activeSpeakerIdentities } from '../src/call-roster.js';

const profile = uid => ({ uid, nickname: uid });
const user = (uid, channelUid, joinRole, more = {}) => ({ channelUid, joinRole, userProfile: profile(uid), ...more });
test('host explícito fica destacado; não transforma o primeiro falante em anfitrião', () => {
  const roster = nativeCallRoster([user('speaker',1,1),user('host',2,1,{isHost:true}),user('listener',3,2)], profile('host'));
  assert.equal(roster.hostProfile.uid, 'host');
  assert.deepEqual(roster.presenters.map(u=>u.userProfile.uid), ['speaker']);
  assert.deepEqual(roster.audience.map(u=>u.userProfile.uid), ['listener']);
  assert.equal(roster.count, 3);
  assert.deepEqual(roster.attendees.map(u=>u.userProfile.uid),['speaker','listener']);
});
test('usa organizador real como fallback do host, conforme SRLiveUserLayout', () => {
  const roster = nativeCallRoster([user('speaker',1,1)],profile('owner'));
  assert.equal(roster.hostProfile.uid,'owner');
  assert.equal(nativeCallRoster([user('speaker',1,1)]).hostProfile,undefined);
});
test('usuário offline, papel inválido e entradas duplicadas não criam pessoas na faixa', () => {
  const roster=nativeCallRoster([user('a',1,1),user('a',1,1),user('off',2,1,{isOffline:true}),user('invalid',3,0),{joinRole:1}]);
  assert.equal(roster.count,1);
});
test('bordas não ficam verdes só por entrar ou ser anfitrião; precisam de evento RTC', () => {
  const users=[user('host',22,1,{isHost:true}),user('speaker',23,1)];
  let roster=nativeCallRoster(users,undefined,[]);
  assert.equal(roster.hostSpeaking,false); assert.equal(roster.isSpeaking(users[1]),false);
  roster=nativeCallRoster(users,undefined,['22','speaker']);
  assert.equal(roster.hostSpeaking,true); assert.equal(roster.isSpeaking(users[1]),true);
  roster=nativeCallRoster(users,undefined,[]);
  assert.equal(roster.hostSpeaking,false); assert.equal(roster.isSpeaking(users[1]),false);
});
test('fala real exige estado isSpeaking e publicação de áudio não mutada', () => {
  const participant=(identity,isSpeaking,isMuted)=>({identity,isSpeaking,trackPublications:new Map([['audio',{kind:'audio',isMuted}]])});
  assert.deepEqual(activeSpeakerIdentities([participant('quiet',false,false),participant('muted',true,true),participant('talking',true,false)]),['talking']);
  assert.deepEqual(activeSpeakerIdentities([]),[]);
});
test('servidor público marca todos apresentadores como isHost: organizador desambigua', () => {
  const users=[user('speaker',1,1,{isHost:true}),user('owner',2,1,{isHost:true})];
  const roster=nativeCallRoster(users,profile('owner'));
  assert.equal(roster.hostProfile.uid,'owner');
  assert.deepEqual(roster.presenters.map(u=>u.userProfile.uid),['speaker']);
  assert.equal(nativeCallRoster(users).hostProfile,undefined);
});
test('flags de host ambíguas não substituem organizador ausente por pessoa aleatória', () => {
  const users=[user('speaker-a',1,1,{isHost:true}),user('speaker-b',2,1,{isHost:true})];
  const roster=nativeCallRoster(users,profile('owner'));
  assert.equal(roster.hostProfile.uid,'owner');
  assert.equal(roster.presenters.length,2);
});

test('um apresentador com flag genérica também não substitui o organizador real', () => {
  const roster=nativeCallRoster([user('speaker',1,1,{isHost:true})],profile('owner'));
  assert.equal(roster.hostProfile.uid,'owner');
  assert.equal(roster.presenters[0].userProfile.uid,'speaker');
});
