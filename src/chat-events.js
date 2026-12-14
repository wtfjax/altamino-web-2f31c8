const START = { 107: 1, 108: 4, 109: 3, 114: 5 };
const END = new Set([110, 111, 112, 115]);

export function channelTypeFromMessage(message) {
  const type = Number(message.type);
  if (Object.hasOwn(START, type)) return START[type];
  if (END.has(type)) return 0;
  return null;
}

export function describeSystemMessage(message) {
  const name = message.author?.nickname || 'Uma pessoa';
  const type = Number(message.type);
  const descriptions = {
    100: ['Mensagem apagada', 'deleted'],
    101: [`${name} entrou na conversa`, 'join'],
    102: [`${name} saiu da conversa`, 'leave'],
    104: [`${name} alterou o fundo da conversa`, 'update'],
    105: [`${name} alterou o nome da conversa`, 'update'],
    106: [`${name} alterou a imagem da conversa`, 'update'],
    107: [`${name} iniciou uma chamada de voz`, 'call-start'],
    108: [`${name} iniciou uma chamada de vídeo`, 'call-start'],
    109: [`${name} iniciou o modo live`, 'call-start'],
    110: ['A chamada de voz foi encerrada', 'call-end'],
    111: ['A chamada de vídeo foi encerrada', 'call-end'],
    112: ['O modo live foi encerrado', 'call-end'],
    113: [`${name} alterou a descrição da conversa`, 'update'],
    114: [`${name} iniciou uma sala de projeção`, 'call-start'],
    115: ['A sala de projeção foi encerrada', 'call-end'],
    116: [`${name} transferiu a organização da conversa`, 'update'],
    117: ['Mensagem removida', 'deleted'],
    118: ['Mensagem removida', 'deleted'],
    119: ['Mensagem removida pela moderação', 'deleted'],
  };
  const value = descriptions[type];
  return value ? { text: value[0], kind: value[1], channelType: channelTypeFromMessage(message) } : null;
}

export function roomDescription(channelType) {
  return {
    1: { mode: 'voice', label: 'Chamada de voz em andamento' },
    3: { mode: 'voice', label: 'Modo live em andamento' },
    4: { mode: 'video', label: 'Chamada de vídeo em andamento' },
    5: { mode: 'projection', label: 'Sala de projeção em andamento' },
  }[Number(channelType)] || null;
}
