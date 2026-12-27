import { config } from './config.js';

// Normaliza para comparar gatilhos: minúsculas, sem acento, sem pontuação nas pontas.
export const normalizar = (t = '') => String(t)
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}\s]/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim();

export function saudacao(agora = new Date(), fuso = config.fusoHorario) {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: fuso }).format(agora));
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

const primeiroNome = (nome) => {
  const p = String(nome || '').trim().split(/\s+/)[0] || '';
  return p && /\p{L}/u.test(p) ? p.slice(0, 30) : '';
};

// {nome} vira o primeiro nome do contato; sem nome, a frase continua natural ("Boa tarde! 👋").
export function preencher(texto, { nome, agora, horario = '' } = {}) {
  const n = primeiroNome(nome);
  let t = String(texto || '');
  t = n ? t.replaceAll('{nome}', n) : t.replace(/,?\s*\{nome\}/g, '');
  return t.replaceAll('{saudacao}', saudacao(agora)).replaceAll('{horario}', horario).replaceAll('{bot}', config.nome);
}

// Telefone em dígitos com DDI. Aceita "(79) 99999-0000", "79999990000", "+55 79 ...".
export function normalizarTelefone(v) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (d.length < 10 || d.length > 15) return null;
  return d;
}

// Brasil: alguns números antigos existem no WhatsApp sem o nono dígito.
export function semNonoDigito(d) {
  if (d.startsWith('55') && d.length === 13 && d[4] === '9') return d.slice(0, 4) + d.slice(5);
  return null;
}

// Tempo de "digitando…" proporcional ao tamanho da resposta, para a conversa soar natural.
export const tempoDigitando = (texto) => Math.min(3000, 700 + String(texto).length * 22);

// Só os números do dono conversam com o bot. Lista vazia = ninguém. Aceita com e sem o nono dígito.
export function liberado(telefone, donos) {
  if (!telefone || !donos?.length) return false;
  return donos.some((n) => n === telefone || semNonoDigito(n) === telefone || semNonoDigito(telefone) === n);
}

// Comando para ligar/desligar o bot num grupo. Só a frase sozinha, para não disparar no meio de conversa.
export function comandoGrupo(texto) {
  const t = normalizar(texto);
  if (/^(ativar|ligar) (o )?bot$/.test(t)) return 'ativar';
  if (/^(desativar|desligar) (o )?bot$/.test(t)) return 'desativar';
  return null;
}

// Palavra de chamada, como uma Alexa: "bot, tem cimento?" → "tem cimento?". Sem "bot" no começo → null.
// Aceita "ei bot", "ô bot" e o que o Whisper às vezes escreve ("boot", "bote").
export function chamada(texto) {
  const m = String(texto || '').match(/^\s*(?:(?:ei|oi|ô|o|e aí|alô)[\s,]+)?(?:bot|boot|bote|bóti)(?![\p{L}\p{N}])[\s,.:;!?-]*/iu);
  return m ? String(texto).slice(m[0].length).trim() : null;
}
