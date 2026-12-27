import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarConversa, dividirPedido } from '../src/conversa.js';

const OBRAS = [{ id: 1, nome: 'Residencial Jardins', endereco: 'Rua A, 10', cidade: 'Aracaju', uf: 'SE' }, { id: 2, nome: 'Loja Centro' }];
const MATS = [
  { id: 'a', nome: 'Cimento CP II-E 32 50kg', unidade: 'saco' }, { id: 'v', nome: 'Cimento CP V ARI 40kg', unidade: 'saco' },
  { id: 'f', nome: 'Areia Fina', unidade: 'm³' }, { id: 'g', nome: 'Areia Grossa', unidade: 'm³' },
  { id: 'b0', nome: 'Brita 0', unidade: 'm³' }, { id: 'b1', nome: 'Brita 1', unidade: 'm³' },
  { id: 't', nome: 'Tubo PVC Esgoto 100mm 6m', unidade: 'barra' }, { id: 's', nome: 'Tubo PVC Soldável 25mm 6m', unidade: 'barra' },
];
const falso = (extra = {}) => {
  const salvas = [];
  return { salvas, listarObras: async () => OBRAS, listarMateriais: async () => MATS, criarSolicitacao: async (r) => { salvas.push(r); return { id: 'x', numero: 1 }; }, solicitacoesAbertas: async () => [], ...extra };
};
const EXEMPLO = 'solicitação: Estou precisando de 50 sacos de cimento CP5, 3 metros cúbicos de areia, 3 metros cúbicos de brita, 2 tubos de 100mm de esgoto e 10 tubos de 25mm para água fria.';

test('divide o pedido sem quebrar "2,5mm"', () => {
  assert.deepEqual(dividirPedido('Fio 2,5mm, brita 1 ou cimento CP II-E'), ['Fio 2,5mm', 'brita 1', 'cimento CP II-E']);
});

test('solicitação do exemplo do engenheiro: pergunta obra, prazos e local, lê de volta, salva no sim e manda o PDF', async () => {
  const cs = falso();
  const c = criarConversa({ consultas: cs, agora: () => Date.parse('2026-12-27T15:00:00Z') });
  const [p] = await c.responder('grupo', EXEMPLO, { nome: 'Ana' });
  assert.match(p, /Pra qual obra/);
  assert.equal(c.esperando('grupo', '2'), true);
  assert.match((await c.responder('grupo', '2'))[0], /Até quando os fornecedores/);
  assert.equal(c.esperando('grupo', '29/12'), true);
  assert.match((await c.responder('grupo', 'xyz'))[0], /Não entendi a data/);
  assert.match((await c.responder('grupo', '29/12'))[0], /local de entrega/);
  assert.match((await c.responder('grupo', 'Barra dos Coqueiros / SE'))[0], /necessário na obra/);
  const [conf] = await c.responder('grupo', '05/01');
  assert.match(conf, /Solicitação de cotação\* · Loja Centro/);
  assert.match(conf, /50 saco · Cimento CP V ARI 40kg/);
  assert.match(conf, /3 m³ · Areia\n/);
  assert.match(conf, /3 m³ · Brita\n/);
  assert.match(conf, /2 barra · Tubo PVC Esgoto 100mm 6m/);
  assert.match(conf, /10 barra · Tubo PVC Soldável 25mm 6m/);
  assert.match(conf, /Solicitante: Ana/);
  assert.match(conf, /até: 29\/12\/2026/);
  assert.match(conf, /Local de entrega: Barra dos Coqueiros \/ SE/);
  assert.match(conf, /Data necessária: até 05\/01\/2027/);
  assert.equal(cs.salvas.length, 0);
  const r = await c.responder('grupo', 'sim');
  assert.match(r[0], /Solicitação \*001\* salva na obra \*Loja Centro\*/);
  assert.equal(r[1].documento.subarray(0, 4).toString(), '%PDF');
  assert.equal(r[1].nome, 'R.M 001 - Requisicao interna - Obra Loja Centro.pdf');
  assert.equal(r[2].documento.subarray(0, 4).toString(), '%PDF');
  assert.equal(r[2].nome, 'S.C 001 - Cotacao para fornecedores - Obra Loja Centro.pdf');
  assert.equal(cs.salvas.length, 1);
  assert.equal(cs.salvas[0].obraId, 2);
  assert.equal(cs.salvas[0].prazoRetorno, '2026-12-29');
  assert.equal(cs.salvas[0].dataNecessaria, '2027-01-05');
  assert.equal(cs.salvas[0].itens[0].materialId, 'v');
  assert.equal(cs.salvas[0].itens[1].materialId, null); // "areia" genérica fica como texto livre
});

test('obra no fim da frase pula a pergunta da obra; "não" na conferência cancela sem salvar', async () => {
  const cs = falso();
  const c = criarConversa({ consultas: cs });
  assert.match((await c.responder('dono', 'solicitacao 10 sacos de cimento para a obra Jardins'))[0], /Até quando/);
  assert.match((await c.responder('dono', 'amanhã'))[0], /necessário na obra/); // Jardins tem endereço: não pergunta o local
  assert.match((await c.responder('dono', '7 dias'))[0], /Local de entrega: Rua A, 10 · Aracaju \/ SE/);
  assert.match((await c.responder('dono', 'não'))[0], /cancelei/);
  assert.equal(cs.salvas.length, 0);
});

test('sem comando: lista os comandos; pedido sem comando ensina o "solicitação"', async () => {
  const c = criarConversa({ consultas: falso() });
  assert.match((await c.responder('dono', 'tem cimento?'))[0], /bot, solicitação:/);
  assert.match((await c.responder('dono', 'preciso de 10 sacos de cimento'))[0], /começa com o comando \*solicitação\*/);
  assert.match((await c.responder('dono', 'cotação: algo'))[0], /Não achei solicitação aberta/);
});

test('a pergunta pendente vence em 10 minutos', async () => {
  let t = 0;
  const cs = falso();
  const c = criarConversa({ consultas: cs, agora: () => t });
  await c.responder('dono', 'solicitação: 10 sacos de cimento para a obra Jardins');
  assert.equal(c.esperando('dono', '29/12'), true);
  t = 11 * 60_000;
  assert.equal(c.esperando('dono', '29/12'), false);
});

test('acha a obra em qualquer parte da frase, ignorando "TESTE" e maiúsculas', async () => {
  const OB = [{ id: 7, nome: 'TESTE Residencial Atalaia' }, { id: 8, nome: 'TESTE Galpão Coroa do Meio' }, { id: 9, nome: 'Residencial Jardins' }];
  for (const frase of [
    'solicitação: 10 sacos de cimento para obra residencial Atalaia',
    'solicitação 10 sacos de cimento para o residencial atalaia',
    'solicitação para a obra residencial atalaia: 10 sacos de cimento',
    'solicitação obra Residencial Atalaia, 10 sacos de cimento.',
    'solicitação: 10 sacos de cimento pra Atalaia',
  ]) {
    const c = criarConversa({ consultas: falso({ listarObras: async () => OB }) });
    const [r] = await c.responder('x', frase);
    assert.match(r, /Até quando/, frase);
  }
  const c = criarConversa({ consultas: falso({ listarObras: async () => OB }) });
  const [r] = await c.responder('x', 'solicitação: 10 sacos de cimento para o residencial');
  assert.match(r, /1\. TESTE Residencial Atalaia\n2\. Residencial Jardins\n\n/);
  assert.doesNotMatch(r, /Galpão/);
});

test('"entregar em" na frase vale no lugar do endereço da obra', async () => {
  const c = criarConversa({ consultas: falso() });
  await c.responder('x', 'solicitação: 10 sacos de cimento para a obra Jardins, entregar em Barra dos Coqueiros');
  await c.responder('x', 'amanhã');
  assert.match((await c.responder('x', '7 dias'))[0], /Local de entrega: Barra dos Coqueiros\n/);
});

test('cotação de 2 fornecedores → comparativo em PDF → ordem pelo menor preço (minuta)', async () => {
  const SC = { id: 's1', numero: 1, obra_id: 2, obra_nome: 'TESTE Galpão Coroa do Meio', local_entrega: 'Rua X · Aracaju / SE' };
  const ITENS = [{ id: 'i1', descricao: 'Cimento CP V ARI 40kg', unidade: 'saco', quantidade: 50 }, { id: 'i2', descricao: 'Areia', unidade: 'm³', quantidade: 3 }, { id: 'i3', descricao: 'Tubo PVC Esgoto 100mm 6m', unidade: 'barra', quantidade: 2 }];
  const cots = [], ocs = [];
  const c = criarConversa({ consultas: falso({
    solicitacoesAbertas: async () => [SC], itensDaSolicitacao: async () => ITENS,
    salvarCotacao: async (x) => { cots.push({ id: `c${cots.length}`, fornecedor: x.fornecedor, frete: x.frete, prazo_entrega: x.prazo, condicao_pagamento: x.pagamento, contato: x.contato, created_at: cots.length, precos: x.precos.map((p) => ({ item_id: p.itemId, valor_unitario: p.valor })) }); return {}; },
    cotacoesDaSolicitacao: async () => cots,
    criarOrdem: async (x) => { ocs.push(x); return { id: 'o1', numero: 1, ano: 2026 }; },
  }) });
  const [r1] = await c.responder('g', 'cotação: S.C 001, fornecedor Casa do Construtor: cimento 38,90; areia 120; tubo 100mm 79,90; frete 50; prazo 3 dias; pagamento 28 dias');
  assert.match(r1, /Casa do Construtor/);
  assert.match(r1, /Cimento CP V ARI 40kg: R\$\s?38,90\/saco × 50 = R\$\s?1\.945,00/);
  assert.match((await c.responder('g', 'sim'))[0], /Manda a do próximo fornecedor/);
  await c.responder('g', 'cotação: S.C 1 fornecedor Depósito Coroa: cimento 37 reais e 50 centavos, areia 125, frete grátis');
  const r2 = await c.responder('g', 'sim');
  assert.match(r2[0], /Comparativo da \*S\.C 001\* com 2 fornecedores/);
  assert.match(r2[0], /Menor total entre quem cotou tudo: \*Casa do Construtor\*/); // o Depósito é mais barato, mas não cotou o tubo
  assert.equal(r2[1].documento.subarray(0, 4).toString(), '%PDF');
  assert.match(r2[1].nome, /^COT 001 - Comparativo/);
  const [q] = await c.responder('g', 'ordem: S.C 001');
  assert.match(q, /Pra qual fornecedor/);
  const [conf] = await c.responder('g', 'menor preço');
  assert.match(conf, /minuta/);
  const r3 = await c.responder('g', 'sim');
  assert.match(r3[0], /OC 001\/2026\* · Casa do Construtor/);
  assert.equal(ocs[0].itens.at(-1).descricao, 'Frete');
  assert.equal(r3[1].documento.subarray(0, 4).toString(), '%PDF');
  assert.equal(ocs.length, 1);
});

test('obra por uma palavra que só ela tem; nome do fornecedor não confunde a obra', async () => {
  const { acharObra } = await import('../src/requisicao.js');
  const OB = [{ id: 7, nome: 'TESTE Residencial Atalaia' }, { id: 8, nome: 'TESTE Galpão Coroa do Meio' }];
  assert.equal(acharObra('S.C 001 Galpão,', OB).obras[0]?.id, 8);
  assert.equal(acharObra('para o residencial', OB).obras[0]?.id, 7);
  assert.equal(acharObra('tem cimento', OB).obras.length, 0);
});
