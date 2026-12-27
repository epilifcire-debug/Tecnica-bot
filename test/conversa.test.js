import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarConversa, dividirPedido } from '../src/conversa.js';

const OBRAS = [{ id: 1, nome: 'Residencial Jardins' }, { id: 2, nome: 'Loja Centro' }];
const MATS = [
  { id: 'a', nome: 'Cimento CP II-E 32 50kg', unidade: 'saco' }, { id: 'v', nome: 'Cimento CP V ARI 40kg', unidade: 'saco' },
  { id: 'f', nome: 'Areia Fina', unidade: 'm³' }, { id: 'g', nome: 'Areia Grossa', unidade: 'm³' },
  { id: 'b0', nome: 'Brita 0', unidade: 'm³' }, { id: 'b1', nome: 'Brita 1', unidade: 'm³' },
  { id: 't', nome: 'Tubo PVC Esgoto 100mm 6m', unidade: 'barra' }, { id: 's', nome: 'Tubo PVC Soldável 25mm 6m', unidade: 'barra' },
];
const falso = (extra = {}) => {
  const salvas = [];
  return { salvas, listarObras: async () => OBRAS, listarMateriais: async () => MATS, criarSolicitacao: async (r) => { salvas.push(r); return { id: 'x' }; }, ...extra };
};
const EXEMPLO = 'solicitação: Estou precisando de 50 sacos de cimento CP5, 3 metros cúbicos de areia, 3 metros cúbicos de brita, 2 tubos de 100mm de esgoto e 10 tubos de 25mm para água fria.';

test('divide o pedido sem quebrar "2,5mm"', () => {
  assert.deepEqual(dividirPedido('Fio 2,5mm, brita 1 ou cimento CP II-E'), ['Fio 2,5mm', 'brita 1', 'cimento CP II-E']);
});

test('solicitação do exemplo do engenheiro: pergunta a obra, lê de volta, salva no sim e manda a planilha', async () => {
  const cs = falso();
  const c = criarConversa({ consultas: cs });
  const [p] = await c.responder('grupo', EXEMPLO, { nome: 'Ana' });
  assert.match(p, /Pra qual obra/);
  assert.equal(c.esperando('grupo', '2'), true);
  const [conf] = await c.responder('grupo', '2');
  assert.match(conf, /Solicitação de material\* · Loja Centro/);
  assert.match(conf, /50 saco · Cimento CP V ARI 40kg/);
  assert.match(conf, /3 m³ · Areia\n/);
  assert.match(conf, /3 m³ · Brita\n/);
  assert.match(conf, /2 barra · Tubo PVC Esgoto 100mm 6m/);
  assert.match(conf, /10 barra · Tubo PVC Soldável 25mm 6m/);
  assert.match(conf, /Pedido por: Ana/);
  assert.equal(cs.salvas.length, 0);
  const r = await c.responder('grupo', 'sim');
  assert.match(r[0], /Solicitação de material salva na obra \*Loja Centro\*/);
  assert.ok(Buffer.isBuffer(r[1].documento) && r[1].documento.subarray(0, 2).toString() === 'PK');
  assert.match(r[1].nome, /^Solicitacao de material - Loja Centro - .*\.xlsx$/);
  assert.equal(cs.salvas.length, 1);
  assert.equal(cs.salvas[0].obraId, 2);
  assert.equal(cs.salvas[0].itens[0].materialId, 'v');
  assert.equal(cs.salvas[0].itens[1].materialId, null); // "areia" genérica fica como texto livre
});

test('obra no fim da frase vai direto para a conferência; "não" cancela sem salvar', async () => {
  const cs = falso();
  const c = criarConversa({ consultas: cs });
  assert.match((await c.responder('dono', 'solicitacao 10 sacos de cimento para a obra Jardins'))[0], /Residencial Jardins/);
  assert.match((await c.responder('dono', 'não'))[0], /cancelei/);
  assert.equal(cs.salvas.length, 0);
});

test('sem comando: lista os comandos; pedido sem comando ensina o "solicitação"; cotação/ordem em breve', async () => {
  const c = criarConversa({ consultas: falso() });
  assert.match((await c.responder('dono', 'tem cimento?'))[0], /bot, solicitação:/);
  assert.match((await c.responder('dono', 'preciso de 10 sacos de cimento'))[0], /começa com o comando \*solicitação\*/);
  assert.match((await c.responder('dono', 'cotação: algo'))[0], /ainda está chegando/);
  assert.match((await c.responder('dono', 'ordem'))[0], /ainda está chegando/);
});

test('a conferência vence em 10 minutos', async () => {
  let t = 0;
  const cs = falso();
  const c = criarConversa({ consultas: cs, agora: () => t });
  await c.responder('dono', 'solicitação: 10 sacos de cimento para a obra Jardins');
  t = 11 * 60_000;
  assert.equal(c.esperando('dono', 'sim'), false);
  await c.responder('dono', 'sim');
  assert.equal(cs.salvas.length, 0);
});
