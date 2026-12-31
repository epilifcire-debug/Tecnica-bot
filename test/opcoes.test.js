import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWAMessageFromContent, generateWAMessageContent, getInteractiveResponse } from 'baileys';
import { comOpcoes } from '../src/opcoes.js';

test('lista numerada vira botões ou lista; sim/não vira dois botões; o resto segue texto', () => {
  const poucas = comOpcoes('De qual obra?\n\n1. Jardins\n2. Atalaia\n\nResponde com o número');
  assert.deepEqual(poucas.replyButtons.buttons, [{ id: '1', text: 'Jardins' }, { id: '2', text: 'Atalaia' }]);
  assert.match(poucas.replyButtons.body, /Responde com o número/);
  const muitas = comOpcoes(`Qual?\n${[1, 2, 3, 4].map((n) => `${n}. Residencial com nome bem comprido ${n}`).join('\n')}`);
  assert.equal(muitas.list.sections[0].rows.length, 4);
  assert.ok(muitas.list.sections[0].rows.every((r) => r.title.length <= 24 && r.description));
  assert.equal(comOpcoes('Menu?\n1️⃣ Horário\n2️⃣ Endereço').replyButtons.buttons[1].id, '2');
  assert.deepEqual(comOpcoes('Confirma? Responde *sim* pra salvar ou *não* pra cancelar.').replyButtons.buttons.map((b) => b.id), ['sim', 'não']);
  const resumo = 'Resumo do dia:\n1. Cimento\n2. Areia'; assert.deepEqual(comOpcoes(resumo), { text: resumo });
});

test('a biblioteca aceita as mensagens montadas e devolve o id do toque', async () => {
  for (const t of ['Qual?\n1. A\n2. B', `Qual?\n${[1, 2, 3, 4, 5].map((n) => `${n}. Obra ${n}`).join('\n')}`, 'Confirma? *sim* ou *não*']) {
    const c = await generateWAMessageContent(comOpcoes(t), { upload: async () => ({}) });
    assert.ok(generateWAMessageFromContent('5579999999999@s.whatsapp.net', c, { userJid: '5579888888888@s.whatsapp.net' }).message);
  }
  assert.equal(getInteractiveResponse({ listResponseMessage: { title: 'Obra 2', singleSelectReply: { selectedRowId: '2' } } }).id, '2');
  assert.equal(getInteractiveResponse({ templateButtonReplyMessage: { selectedId: 'sim', selectedDisplayText: 'Sim' } }).id, 'sim');
});
