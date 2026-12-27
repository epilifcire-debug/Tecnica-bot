import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizar, normalizarTelefone, preencher, saudacao, semNonoDigito } from '../src/texto.js';

test('normaliza acento, caixa e pontuação', () => {
  assert.equal(normalizar('  Endereço?! '), 'endereco');
  assert.equal(normalizar('Quanto CUSTA, moço'), 'quanto custa moco');
});

test('saudação pelo horário de Aracaju', () => {
  assert.equal(saudacao(new Date('2026-12-20T12:00:00Z')), 'Bom dia'); // 9h
  assert.equal(saudacao(new Date('2026-12-20T18:00:00Z')), 'Boa tarde'); // 15h
  assert.equal(saudacao(new Date('2026-12-20T23:30:00Z')), 'Boa noite'); // 20h30
});

test('preenche nome e saudação, e some com {nome} quando não tem nome', () => {
  const agora = new Date('2026-12-20T12:00:00Z');
  assert.equal(preencher('{saudacao}, {nome}! 👋', { nome: 'Maria Souza', agora }), 'Bom dia, Maria! 👋');
  assert.equal(preencher('{saudacao}, {nome}! 👋', { nome: '', agora }), 'Bom dia! 👋');
  assert.equal(preencher('{saudacao}, {nome}!', { nome: '🔥🔥', agora }), 'Bom dia!');
});

test('telefone em dígitos com DDI 55', () => {
  assert.equal(normalizarTelefone('(79) 99999-0000'), '5579999990000');
  assert.equal(normalizarTelefone('+55 79 99999-0000'), '5579999990000');
  assert.equal(normalizarTelefone('123'), null);
  assert.equal(semNonoDigito('5579999990000'), '557999990000');
  assert.equal(semNonoDigito('557933330000'), null);
});

test('só o dono conversa; lista vazia é ninguém', async () => {
  const { liberado } = await import('../src/texto.js');
  assert.equal(liberado('5579999990000', []), false);
  assert.equal(liberado(null, ['5579999990000']), false);
  assert.equal(liberado('5579999990000', ['5579999990000']), true);
  assert.equal(liberado('557999990000', ['5579999990000']), true); // WhatsApp sem o nono dígito
  assert.equal(liberado('5579988887777', ['5579999990000']), false);
});

test('comandoGrupo só aceita a frase sozinha', async () => {
  const { comandoGrupo } = await import('../src/texto.js');
  assert.equal(comandoGrupo('Ativar bot'), 'ativar');
  assert.equal(comandoGrupo('ativar o bot!'), 'ativar');
  assert.equal(comandoGrupo('Desativar Bot'), 'desativar');
  assert.equal(comandoGrupo('vou ativar bot amanhã'), null);
  assert.equal(comandoGrupo('tem cimento?'), null);
});

test('chamada: só responde quando começa com "bot"', async () => {
  const { chamada } = await import('../src/texto.js');
  assert.equal(chamada('Bot, tem cimento?'), 'tem cimento?');
  assert.equal(chamada('bot tem areia fina e brita 1'), 'tem areia fina e brita 1');
  assert.equal(chamada('Ei bot: materiais'), 'materiais');
  assert.equal(chamada('Boot, tem cimento.'), 'tem cimento.');
  assert.equal(chamada('bot'), '');
  assert.equal(chamada('tem cimento?'), null);
  assert.equal(chamada('o robô bot tem'), null);
  assert.equal(chamada('botafogo ganhou'), null);
});

test('lerData entende dia/mês, hoje, amanhã e N dias (vira o ano em dezembro)', async () => {
  const { lerData } = await import('../src/requisicao.js');
  const agora = new Date('2026-12-27T15:00:00Z');
  assert.equal(lerData('29/12', agora), '2026-12-29');
  assert.equal(lerData('até 05/01', agora), '2027-01-05');
  assert.equal(lerData('15/08/2027', agora), '2027-08-15');
  assert.equal(lerData('amanhã', agora), '2026-12-28');
  assert.equal(lerData('3 dias', agora), '2026-12-30');
  assert.equal(lerData('31/02', agora), null);
  assert.equal(lerData('sei lá', agora), null);
});

test('lerRequisicao separa a aplicação e a obra', async () => {
  const { lerRequisicao } = await import('../src/requisicao.js');
  const { dividirPedido } = await import('../src/conversa.js');
  const r = lerRequisicao('preciso de 10 sacos de cimento para a obra Atalaia, aplicação: laje do 2º pavimento.', dividirPedido);
  assert.equal(r.justificativa, 'laje do 2º pavimento');
  assert.equal(r.obraTexto, 'Atalaia');
  assert.equal(r.partes.length, 1);
});
