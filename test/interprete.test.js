import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escolhaNumero, interpretar, pontuar } from '../src/interprete.js';

const OBRAS = [
  { id: 1, nome: 'Residencial Jardins', status: 'em_andamento' },
  { id: 2, nome: 'Loja Centro', status: 'em_andamento' },
  { id: 3, nome: 'Edifício Centro Norte', status: 'planejamento' },
  { id: 4, nome: 'Casa Atalaia', status: 'concluida' },
];

test('assuntos sem obra', () => {
  assert.equal(interpretar('resumo', OBRAS).assunto, 'resumo');
  assert.equal(interpretar('Quanto entrou esse mês?', OBRAS).assunto, 'resumo');
  assert.equal(interpretar('o que vence essa semana', OBRAS).assunto, 'contas');
  assert.equal(interpretar('contas a pagar', OBRAS).assunto, 'contas');
  assert.equal(interpretar('Oi', OBRAS).assunto, 'menu');
  assert.equal(interpretar('e aí, tudo certo por aí?', OBRAS).assunto, 'menu');
  assert.equal(interpretar('', OBRAS).assunto, 'menu');
});

test('acha a obra pelo nome, com acento e erro de transcrição', () => {
  assert.equal(interpretar('como tá a obra jardins', OBRAS).obra.id, 1);
  assert.equal(interpretar('Como está a obra do jardim?', OBRAS).obra.id, 1);
  assert.equal(interpretar('o que fizeram hoje na atalaia', OBRAS).obra.id, 4);
  assert.equal(interpretar('edificio centro norte', OBRAS).obra.id, 3);
});

test('duas obras parecidas viram pergunta', () => {
  const r = interpretar('como está a obra do centro', OBRAS);
  assert.equal(r.assunto, 'obra');
  assert.deepEqual(r.candidatas.map((o) => o.id).sort(), [2, 3]);
});

test('"obra" sem nome conhecido pede o nome', () => {
  assert.deepEqual(interpretar('como está a obra do fulano', OBRAS), { assunto: 'obra', candidatas: [] });
});

test('pontuação parcial', () => {
  assert.equal(pontuar('jardins', 'Residencial Jardins'), 1);
  assert.equal(pontuar('centro norte', 'Edifício Centro Norte'), 2);
  assert.equal(pontuar('xyz', 'Loja Centro'), 0);
});

const MATS = [
  { id: 'a', nome: 'Cimento CP-II 50kg' },
  { id: 'b', nome: 'Areia média' },
  { id: 'c', nome: 'Tinta Bianco 18 L' },
];

test('materiais: estoque, material pelo nome e materiais da obra', () => {
  assert.equal(interpretar('como está o estoque', OBRAS, MATS).assunto, 'estoque');
  assert.equal(interpretar('falta material?', OBRAS, MATS).assunto, 'estoque');
  // Nome exato responde direto; nome pela metade só sugere os parecidos.
  assert.deepEqual(interpretar('estoque de Areia Média', OBRAS, MATS), { assunto: 'material', material: MATS[1] });
  assert.deepEqual(interpretar('tem cimento cp ii 50kg?', OBRAS, MATS), { assunto: 'material', material: MATS[0] });
  assert.deepEqual(interpretar('tem cimento?', OBRAS, MATS), { assunto: 'material', material: MATS[0] });
  const dois = [...MATS, { id: 'd', nome: 'Cimento CP-III 50kg' }];
  assert.deepEqual(interpretar('tem cimento?', OBRAS, dois).candidatas.map((m) => m.id).sort(), ['a', 'd']);
  const r = interpretar('materiais da obra jardins', OBRAS, MATS);
  assert.equal(r.assunto, 'materiais_obra'); assert.equal(r.obra.id, 1);
  assert.equal(interpretar('o que comprou pra loja centro', OBRAS, MATS).obra.id, 2);
  // Pergunta de obra continua indo para a obra.
  assert.equal(interpretar('como tá a obra jardins', OBRAS, MATS).assunto, 'obra');
});

test('escolha pelo número da lista', () => {
  assert.equal(escolhaNumero('2', 3), 2);
  assert.equal(escolhaNumero('Opção 3', 3), 3);
  assert.equal(escolhaNumero('a segunda', 3), 2);
  assert.equal(escolhaNumero('dois', 3), 2);
  assert.equal(escolhaNumero('4', 3), null);
  assert.equal(escolhaNumero('resumo', 3), null);
});
