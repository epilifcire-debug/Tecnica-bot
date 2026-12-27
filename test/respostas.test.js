import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MENU, textoCandidatas, textoContas, textoEstoque, textoMaterial, textoMateriaisObra, textoObra, textoResumo } from '../src/respostas.js';

const sp = (s) => s.replace(/\u00a0/g, ' ');

test('resumo com os números do dashboard', () => {
  const t = sp(textoResumo({ hoje: '2026-12-27', obras_andamento: 4, obras_atrasadas: 1, recebido: 86400, gastos: 52180, saldo: 34220, a_receber: 41000, receber_vencido: 6500, a_pagar: 18730, tarefas_vencidas: 3, orcamentos_pendentes: 2 }));
  assert.match(t, /27\/12/);
  assert.match(t, /Saldo: \*R\$ 34\.220,00\*/);
  assert.match(t, /R\$ 6\.500,00 vencido/);
});

test('obra começa pelo nome e mostra o último diário', () => {
  const t = textoObra({ nome: 'Residencial Jardins', status: 'em_andamento', progresso: '62.4', previsao_termino: '2027-03-15', etapa: { nome: 'Alvenaria', percentual: 80 }, rdo: { data: new Date('2026-12-26T00:00:00Z'), efetivo_total: 6, servicos_executados: 'reboco', ocorrencias: null }, tarefasAbertas: 5 });
  assert.ok(t.startsWith('🏗️ *Residencial Jardins*'));
  assert.match(t, /62%/); assert.match(t, /15\/03/); assert.match(t, /26\/12/); assert.match(t, /6 pessoas/); assert.match(t, /5 tarefas abertas/);
  assert.match(textoObra({ nome: 'X', status: 'planejamento', progresso: 0, rdo: null, tarefasAbertas: 0 }), /Ainda não tem diário/);
});

test('candidatas e obra não achada', () => {
  assert.match(textoCandidatas([{ nome: 'Loja Centro' }, { nome: 'Edifício Centro Norte' }]), /Achei 2 obras[^]*1\. Loja Centro\n2\. Edifício Centro Norte[^]*número/);
  assert.match(textoCandidatas([]), /Não achei essa obra/);
});

test('contas separa vencidas, a pagar e a receber', () => {
  const t = sp(textoContas({ hoje: '2026-12-27', ate: '2027-01-03', itens: [
    { tipo: 'despesa', descricao: 'Concreto', valor: '4200', vencimento: '2026-12-23', obra: null },
    { tipo: 'despesa', descricao: 'Folha', valor: '9800', vencimento: '2026-12-30', obra: null },
    { tipo: 'receita', descricao: 'Medição 4', valor: '15000', vencimento: '2026-12-30', obra: 'Jardins' },
  ] }));
  assert.match(t, /🔴 Vencidas\n• Concreto/);
  assert.match(t, /📤 A pagar\n• Folha/);
  assert.match(t, /📥 A receber\n• Medição 4 · Jardins/);
  assert.match(t, /Total a pagar: \*R\$ 14\.000,00\*/);
  assert.match(textoContas({ hoje: '2026-12-27', ate: '2027-01-03', itens: [] }), /Nenhuma conta pendente/);
});

test('materiais: estoque baixo, item e obra', () => {
  assert.match(textoEstoque({ itens: [], total: 0 }), /Ainda não tem material/);
  assert.match(textoEstoque({ itens: [], total: 12 }), /nenhum dos 12/);
  assert.match(textoEstoque({ itens: [{ nome: 'Cimento', unidade: 'saco', estoque_atual: '3.000', estoque_minimo: '10.000' }], total: 12 }), /• Cimento: 3 saco \(mín\. 10\)/);
  const m = textoMaterial({ nome: 'Cimento', unidade: 'saco', categoria: null, estoque_atual: '3', estoque_minimo: '10', custo_unitario: '38.5', saidas: [{ quantidade: '5', obra: 'Jardins', created_at: new Date('2026-12-20T12:00:00Z') }] });
  assert.match(m, /abaixo do mínimo/); assert.match(m, /• 5 saco · Jardins · 20\/12/);
  const o = textoMateriaisObra({ nome: 'Jardins', saidas: [], compras: [{ descricao: 'Areia', quantidade: '6', unidade: 'm³', numero: 10, ano: 2026, data_emissao: '2026-12-18' }] });
  assert.match(o, /Nada lançado/); assert.match(o, /OC 010\/2026/);
  assert.match(MENU, /bot, solicitação:/);
});
