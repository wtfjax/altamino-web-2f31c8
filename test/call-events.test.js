import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchesCallRoom,callTermination,updateCallPresence} from '../src/call-events.js';
const room = {threadId:'unit-room',ndcId:138};
const frame = (t, data = {}) => ({t,o:{...room,...data}});
test('eventos de chamada exigem thread e respeitam comunidade quando enviada', () => {
  assert.equal(matchesCallRoom({t:115,o:{threadId:room.threadId}},room),true);
  assert.equal(matchesCallRoom(frame(115,{ndcId:139}),room),false);
  assert.equal(matchesCallRoom(frame(115,{threadId:'other'}),room),false);
  assert.equal(matchesCallRoom({t:115,o:{}},room),false);
  assert.equal(matchesCallRoom(undefined,room),false);
});
test('115 motivo 6 preserva encerramento por falta de apresentador, não erro ICE', () => {
  assert.match(callTermination(frame(115,{reason:6}),room),/não há apresentador/);
  assert.match(callTermination(frame(111,{channelType:0}),room),/encerrada/);
  assert.match(callTermination(frame(118),room),/encerrou sua participação/);
  assert.equal(callTermination(frame(111,{channelType:1}),room),null);
  assert.equal(callTermination(frame(115,{ndcId:139,reason:6}),room),null);
});
test('saída WS usa UID mesmo com channelUid zero e preserva outros participantes', () => {
  const users = [{channelUid:0, userProfile:{uid:'stays'}},{channelUid:12,userProfile:{uid:'leaves'}}];
  const updated = updateCallPresence(users,frame(107,{user:{channelUid:0,joinRole:0,isOffline:true,userProfile:{uid:'leaves'}}}));
  assert.deepEqual(updated,[users[0]]);
});
test('entrada sem UID não apaga outros perfis incompletos', () => {
  const users=[{channelUid:11},{channelUid:12}];
  assert.deepEqual(updateCallPresence(users,frame(106,{user:{channelUid:13,joinRole:1}})),[...users,{channelUid:13,joinRole:1}]);
  assert.equal(updateCallPresence(users,frame(107,{user:{channelUid:0}})),users);
});
test('lista autoritativa e atualização do mesmo participante não duplicam pessoas', () => {
  const old=[{channelUid:11,userProfile:{uid:'same'},joinRole:2}];
  const user={channelUid:11,userProfile:{uid:'same'},joinRole:1};
  assert.deepEqual(updateCallPresence(old,frame(106,{user})),[user]);
  assert.deepEqual(updateCallPresence(old,frame(102,{userList:[]})),[]);
});

test('NewLogin 118 é global segundo WSObjects, não um evento sem alvo qualquer', () => {
  assert.match(callTermination({t:118,o:{}},room),/outro login/);
  assert.equal(callTermination({t:115,o:{}},room),null);
});
