import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// Teste unitário do adaptador real; substitui somente dependências de rede do SDK.
// Não há mock no aplicativo entregue nem captura de qualquer dispositivo do usuário.
const source = await readFile(new URL('../src/AgoraRoom.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  .replace(/import \{ RoomEvent \} from 'livekit-client';/, 'const RoomEvent = new Proxy({}, { get: (_target, key) => String(key) });')
  .replace(/import \{ api \} from '\.\/api';/, 'const api = async () => { throw new Error("Network is not permitted in this unit test"); };');
const { AgoraRoom } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
function fixture(options = {}) {
  const events = [];
  const track = { close() { events.push('close'); }, async setEnabled(value) { events.push(value ? 'enable' : 'disable'); }, getTrackId: () => 'synthetic-test-track' };
  const room = new AgoraRoom({ provider: 'agora', mode: 'voice', channelUid: 1, audience: Boolean(options.audience) });
  room.sdk = {
    createMicrophoneAudioTrack: async () => { events.push('capture-mic'); return track; },
    createCameraVideoTrack: async () => { events.push('capture-camera'); return track; },
  };
  room.client = {
    async publish() { events.push('publish'); if (options.fail) throw new Error('could not establish pc connection'); },
    async unpublish() { events.push('unpublish'); },
    removeAllListeners() {}, async leave() {},
  };
  return { room, events, track };
}
test('falha ao publicar áudio libera o microfone e não confirma estado ligado', async () => {
  const { room, events } = fixture({ fail: true });
  await assert.rejects(room.localParticipant.setMicrophoneEnabled(true), /pc connection/);
  assert.ok(events.includes('close')); assert.equal(room.microphoneEnabled, false); assert.equal(room.mic, undefined);
});
test('falha ao publicar vídeo libera a câmera e não deixa captura escondida', async () => {
  const { room, events } = fixture({ fail: true });
  await assert.rejects(room.localParticipant.setCameraEnabled(true), /pc connection/);
  assert.ok(events.includes('close')); assert.equal(room.cameraEnabled, false); assert.equal(room.camera, undefined);
});
test('desligar microfone libera o dispositivo; audiência nunca pede captura', async () => {
  const { room, events } = fixture();
  await room.localParticipant.setMicrophoneEnabled(true); await room.localParticipant.setMicrophoneEnabled(false);
  assert.ok(events.includes('close')); assert.equal(room.microphoneEnabled, false);
  const audience = fixture({ audience: true });
  await assert.rejects(audience.room.localParticipant.setMicrophoneEnabled(true), /apresentador/);
  assert.equal(audience.events.length, 0);
});
test('encerrar a sala enquanto a captura abre fecha a faixa tardia sem publicar', async () => {
  const { room, track, events } = fixture();
  let resolve;
  room.sdk.createMicrophoneAudioTrack = () => new Promise(r => { resolve = r; });
  const opening = room.localParticipant.setMicrophoneEnabled(true);
  await room.disconnect(); resolve(track);
  await assert.rejects(opening, error => error.name === 'AbortError');
  assert.ok(events.includes('close')); assert.equal(events.includes('publish'), false);
});