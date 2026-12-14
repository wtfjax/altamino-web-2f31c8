import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {installRtcHandshake} from '../src/rtc-handshake.js';

function fixture() {
  const room=new EventEmitter();let negotiated=0;
  const transport=()=>({getICEConnectionState:()=> 'new',getSignallingState:()=> 'stable'});
  room.engine={pcManager:{mode:'subscriber-primary',needsPublisher:false,publisher:transport(),subscriber:transport()},
    async negotiate(){negotiated++;}};
  return {room,negotiated:()=>negotiated};
}
test('sinalização pronta com RX/TX new/stable inicia uma negociação de dados', () => {
  const f=fixture();const guard=installRtcHandshake(f.room);
  assert.equal(f.negotiated(),0);f.room.emit('signalConnected');
  assert.equal(f.negotiated(),1);
  f.room.emit('signalConnected');assert.equal(f.negotiated(),1);
  guard.dispose();
});
test('não interfere com oferta do servidor, fastPublish, ICE em curso ou transporte único', () => {
  for(const change of [
    m=>m.mode='publisher-only',
    m=>m.mode='publisher-primary',
    m=>m.needsPublisher=true,
    m=>m.publisher.getICEConnectionState=()=> 'checking',
    m=>m.subscriber.getICEConnectionState=()=> 'connected',
    m=>m.subscriber.getSignallingState=()=> 'have-remote-offer',
    m=>m.publisher.getSignallingState=()=> 'have-local-offer',
    m=>m.subscriber=undefined,
  ]) {
    const f=fixture();change(f.room.engine.pcManager);
    const guard=installRtcHandshake(f.room);f.room.emit('signalConnected');
    assert.equal(f.negotiated(),0);guard.dispose();
  }
});
test('sair/cancelar impede bootstrap tardio; outro transporte permite negociação própria', () => {
  const f=fixture();let cancelled=true;
  const guard=installRtcHandshake(f.room,{cancelled:()=>cancelled});
  f.room.emit('signalConnected');assert.equal(f.negotiated(),0);
  cancelled=false;f.room.emit('signalConnected');assert.equal(f.negotiated(),1);
  f.room.engine.pcManager.publisher={getICEConnectionState:()=> 'new',getSignallingState:()=> 'stable'};
  f.room.emit('signalConnected');assert.equal(f.negotiated(),2);
  guard.dispose();f.room.emit('signalConnected');assert.equal(f.negotiated(),2);
  assert.equal(f.room.listenerCount('signalConnected'),0);
});
test('falha de negociação não vaza erro bruto nem deixa rejeição sem tratamento', async () => {
  const f=fixture();let errors=0;
  f.room.engine.negotiate=async()=>{throw Error('private-sdk-context');};
  const guard=installRtcHandshake(f.room,{onError(...args){assert.equal(args.length,0);errors++;}});
  f.room.emit('signalConnected');await Promise.resolve();await Promise.resolve();
  assert.equal(errors,1);guard.dispose();
});
test('caminho de audiência só usa negotiate; não chama captura, publish ou envia pacotes', () => {
  const f=fixture();
  f.room.localParticipant=new Proxy({}, {get(){throw Error('must not access capture/publication');}});
  const guard=installRtcHandshake(f.room);f.room.emit('signalConnected');
  assert.equal(f.negotiated(),1);guard.dispose();
});
