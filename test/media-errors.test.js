import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mediaFailure, roomConnectionFailure } from '../src/media-errors.js';
import { AltAmino } from '../server/upstream.js';

test('erro WebRTC de pc connection nunca é atribuído à permissão do dispositivo', () => {
  const result = mediaFailure(new Error('could not establish pc connection'));
  assert.equal(result.kind, 'connection'); assert.equal(result.retry, true);
  assert.match(result.message, /WebRTC/); assert.match(result.message, /não significa/);
});
test('permissão negada pelo navegador recebe orientação específica', () => {
  assert.equal(mediaFailure({ name: 'NotAllowedError' }).kind, 'permission');
  assert.match(mediaFailure({ name: 'NotAllowedError' }, 'camera').message, /câmera/);
  assert.equal(mediaFailure({ code: 'PERMISSION_DENIED' }).kind, 'permission');
});
test('microfone ausente, ocupado e constraints não são confundidos com permissão', () => {
  assert.equal(mediaFailure({ name: 'NotFoundError' }).kind, 'device');
  assert.equal(mediaFailure({ name: 'NotReadableError' }).kind, 'busy');
  assert.equal(mediaFailure({ name: 'OverconstrainedError' }).kind, 'constraints');
});
test('conexão encerrada e credencial expirada permitem reconectar, sem ativar captura', () => {
  assert.equal(mediaFailure({ name: 'AbortError' }).retry, true);
  assert.equal(mediaFailure({ code: 'TOKEN_EXPIRED' }).kind, 'credentials');
  assert.equal(mediaFailure({ name: 'ConnectionError', message: 'could not establish signal connection: invalid token' }).kind, 'credentials');
});
test('permissão de publicar na sala é separada da permissão do microfone', () => {
  assert.equal(mediaFailure(new Error('not allowed to publish')).kind, 'role');
});
test('mensagem do SDK não expõe tokens, SDP nem informações privadas na interface', () => {
  const secret = 'private_token_not_for_display';
  const result = mediaFailure(new Error(secret));
  assert.equal(result.kind, 'unknown'); assert.equal(result.message.includes(secret), false);
  assert.equal(mediaFailure({ code: 'NETWORK_ERROR', message: secret }).message.includes(secret), false);
});
test('transporte padrão segue o cabeçalho encontrado no APK, sem desviar para canal Agora vazio', () => {
  const native = new AltAmino({ rtcTransport: 'native' }), bridge = new AltAmino();
  assert.equal(native.headers()['X-Kioraa-RTC'], undefined);
  assert.equal(bridge.headers()['X-Kioraa-RTC'], 'livekit/1');
  native.close(); bridge.close();
});

test('chunk de versão antiga pede atualização, não permissão nem reconexão WebRTC', () => {
  const result = mediaFailure(new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1:4317/assets/old.js'));
  assert.equal(result.kind, 'update'); assert.equal(result.retry, false); assert.match(result.message, /versão anterior/);
  assert.equal(result.message.includes('old.js'), false);
});

test('falha ao ouvir não é descrita como falha de envio ou captura', () => {
  const issue = roomConnectionFailure(new Error('could not establish pc connection'));
  assert.equal(issue.kind, 'connection');
  assert.match(issue.message, /RTC-ICE/);
  assert.doesNotMatch(issue.message, /enviar|ativar o microfone falhou/);
});
test('diagnóstico de conexão preserva etapa sem refletir SDP, token ou contexto', () => {
  for (const [error, expected] of [
    [{message:'could not establish subscriber connection private-token'},'RTC-RECEPCAO'],
    [{message:'could not establish publisher connection private-token'},'RTC-PUBLICADOR'],
    [{reasonName:'WebSocket',message:'private-token'},'RTC-SINALIZACAO'],
    [{reasonName:'Timeout',message:'private-token'},'RTC-TEMPO'],
    [{reasonName:'ServerUnreachable',message:'private-token'},'RTC-SERVIDOR'],
  ]) {
    const issue = roomConnectionFailure({...error, context:'private-context'});
    assert.ok(issue.message.includes(expected));
    assert.doesNotMatch(issue.message, /private-token|private-context/);
  }
});
test('conexão preserva erros específicos de credencial e versão antiga', () => {
  assert.equal(roomConnectionFailure({code:'TOKEN_EXPIRED'}).kind,'credentials');
  assert.equal(roomConnectionFailure({message:'Failed to fetch dynamically imported module'}).kind,'update');
});
