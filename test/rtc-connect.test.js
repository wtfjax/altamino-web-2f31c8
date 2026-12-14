import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectWithIceFallback} from '../src/rtc-connect.js';

function fixture(failures = []) {
  const calls = [];
  const room = {
    async connect(url, token, options) {
      calls.push({method:'connect',url,token,options});
      const failure = failures.shift();
      if (failure) throw failure;
    },
    async disconnect() { calls.push({method:'disconnect'}); },
  };
  return {room,calls};
}
test('conexão normal preserva padrão e não tenta relay desnecessariamente', async () => {
  const {room,calls} = fixture();
  assert.equal(await connectWithIceFallback(room,'wss://unit.invalid','test-only'), 'direct');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].options,{autoSubscribe:true,maxRetries:0,peerConnectionTimeout:10000,websocketTimeout:10000});
});
test('falha ICE tenta uma única rota TURN do serviço após encerrar a conexão antiga', async () => {
  const {room,calls} = fixture([new Error('could not establish pc connection')]);
  let notified = 0;
  assert.equal(await connectWithIceFallback(room,'wss://unit.invalid','test-only',{relayFallback:true,onRelay(){notified++;}}),'relay');
  assert.deepEqual(calls.map(c=>c.method),['connect','disconnect','connect']);
  assert.deepEqual(calls[2].options,{autoSubscribe:true,maxRetries:0,peerConnectionTimeout:10000,websocketTimeout:10000,rtcConfig:{iceTransportPolicy:'relay'}});
  assert.equal(calls[2].token,calls[0].token);
  assert.equal(calls[2].url,calls[0].url);
  assert.equal(notified,1);
  assert.equal('iceServers' in calls[2].options.rtcConfig,false);
});
test('falha TURN é propagada sem loop nem mudança de provedor', async () => {
  const finalError = new Error('could not establish subscriber connection');
  const {room,calls} = fixture([new Error('could not establish pc connection'),finalError]);
  await assert.rejects(connectWithIceFallback(room,'wss://unit.invalid','test-only',{relayFallback:true}),e=>e===finalError);
  assert.equal(calls.filter(c=>c.method==='connect').length,2);
});
test('negação, token inválido e sinalização não disparam fallback de mídia', async () => {
  for (const error of [
    new Error('invalid token'),
    new Error('websocket connection failed'),
    {message:'could not establish pc connection',reasonName:'NotAllowed'},
    {message:'could not establish pc connection',status:403},
    {message:'could not establish pc connection',reasonName:'Cancelled'},
  ]) {
    const {room,calls} = fixture([error]);
    await assert.rejects(connectWithIceFallback(room,'wss://unit.invalid','test-only'),e=>e===error);
    assert.equal(calls.length,1);
  }
});
test('cancelar sala durante a falha ou limpeza impede reconexão tardia', async () => {
  for (const when of ['failure','disconnect']) {
    let cancelled = false;
    const error = new Error('could not establish pc connection');
    let connects = 0;
    const room = {
      async connect(){ connects++; if(when==='failure') cancelled=true; throw error; },
      async disconnect(){cancelled=true;},
    };
    await assert.rejects(connectWithIceFallback(room,'wss://unit.invalid','test-only',{relayFallback:true,cancelled:()=>cancelled}),e=>e===error);
    assert.equal(connects,1);
  }
});

test('entrada padrão não acumula segunda tentativa TURN nem repetição interna do SDK', async () => {
  const error=new Error('could not establish pc connection');
  const {room,calls}=fixture([error]);
  await assert.rejects(connectWithIceFallback(room,'wss://unit.invalid','test-only'),e=>e===error);
  assert.equal(calls.length,1);
  assert.equal(calls[0].options.maxRetries,0);
  assert.equal(calls[0].options.peerConnectionTimeout,10000);
  assert.equal(calls[0].options.websocketTimeout,10000);
});
test('TURN explícito vai direto ao relay sem esperar falha da rota normal', async () => {
  const {room,calls}=fixture();
  assert.equal(await connectWithIceFallback(room,'wss://unit.invalid','test-only',{relayOnly:true}),'relay');
  assert.equal(calls.length,1);
  assert.equal(calls[0].options.rtcConfig.iceTransportPolicy,'relay');
  assert.equal(calls[0].options.rtcConfig.iceServers,undefined);
});
