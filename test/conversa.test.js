import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarConversa } from '../src/conversa.js';

const OBRAS = [{ id: 1, nome: 'Residencial Jardins', status: 'em_andamento' }, { id: 2, nome: 'Loja Centro' }, { id: 3, nome: 'Edifício Centro Norte' }];
const MATS = [{ id: 'a', nome: 'Cimento CP-II 50kg' }, { id: 'd', nome: 'Cimento CP-III 50kg' }, { id: 'b', nome: 'Areia média' }];
const falso = (extra = {}) => ({
  listarObras: async () => OBRAS,
  listarMateriais: async () => MATS,
  obra: async (id) => ({ nome: OBRAS.find((o) => o.id === id).nome, status: 'em_andamento', progresso: 50, rdo: null, tarefasAbertas: 0 }),
  material: async (id) => ({ nome: MATS.find((m) => m.id === id).nome, unidade: 'saco', estoque_atual: 7, estoque_minimo: 0, saidas: [] }),
  materiaisDaObra: async (id) => ({ nome: OBRAS.find((o) => o.id === id).nome, saidas: [], compras: [] }),
  estoqueBaixo: async () => ({ itens: [], total: 3 }),
  resumo: async () => ({ hoje: '2026-12-27', saldo: 10 }),
  contas: async () => ({ hoje: '2026-12-27', ate: '2027-01-03', itens: [] }),
  ...extra,
});

test('vários cimentos: pergunta com lista e responde o número escolhido', async () => {
  const c = criarConversa({ consultas: falso() });
  const [p] = await c.responder('dono', 'tem cimento?');
  assert.match(p, /1\. Cimento CP-II 50kg\n2\. Cimento CP-III 50kg/);
  const [r] = await c.responder('dono', '2');
  assert.match(r, /\*Cimento CP-III 50kg\*/);
  // A escolha vale uma vez: "2" de novo cai no menu.
  assert.match((await c.responder('dono', '2'))[0], /Posso te ajudar/);
});

test('obra ambígua também pergunta; a escolha é por contato e vence em 10 min', async () => {
  let t = 0;
  const c = criarConversa({ consultas: falso(), agora: () => t });
  assert.match((await c.responder('dono', 'obra do centro'))[0], /Qual delas/);
  assert.match((await c.responder('outro', '1'))[0], /Posso te ajudar/);
  t = 11 * 60_000;
  assert.match((await c.responder('dono', '1'))[0], /Posso te ajudar/);
});

test('um material parecido responde direto, com o nome certo', async () => {
  const c = criarConversa({ consultas: falso() });
  assert.match((await c.responder('dono', 'estoque de areia'))[0], /\*Areia média\*/);
});

test('banco da Técnica ainda sem tabelas ou fora do ar', async () => {
  const semTabela = criarConversa({ consultas: falso({ listarObras: async () => { throw Object.assign(new Error('relation does not exist'), { code: '42P01' }); } }) });
  assert.match((await semTabela.responder('dono', 'resumo'))[0], /Ainda não estou ligado/);
  const fora = criarConversa({ consultas: falso({ resumo: async () => { throw new Error('timeout'); } }) });
  assert.match((await fora.responder('dono', 'resumo'))[0], /não respondeu agora/);
});

test('vários materiais numa mensagem: responde cada um e pergunta só o ambíguo', async () => {
  const { dividirPedido } = await import('../src/conversa.js');
  assert.deepEqual(dividirPedido('tem cimento e areia fina?'), ['tem cimento', 'areia fina?']);
  assert.deepEqual(dividirPedido('Fio 2,5mm, brita 1 ou cimento CP II-E'), ['Fio 2,5mm', 'brita 1', 'cimento CP II-E']);
  const c = criarConversa({ consultas: falso() });
  const r = await c.responder('dono', 'tem areia e cimento?');
  assert.equal(r.length, 2);
  assert.match(r[0], /\*Areia média\*/);
  assert.match(r[1], /1\. Cimento CP-II 50kg/);
  assert.match((await c.responder('dono', '1'))[0], /\*Cimento CP-II 50kg\*/);
  // Só um material no pedido: segue o caminho de sempre.
  assert.match((await c.responder('dono', 'estoque de areia'))[0], /\*Areia média\*/);
});

test('esperando: número de uma lista vale sem "bot"', async () => {
  const c = criarConversa({ consultas: falso() });
  assert.equal(c.esperando('dono', '2'), false);
  await c.responder('dono', 'tem cimento?');
  assert.equal(c.esperando('dono', '2'), true);
  assert.equal(c.esperando('dono', 'beleza'), false);
});
