import { test, after } from 'node:test';
import assert from 'node:assert/strict';

// Roda só com TEST_DATABASE_URL (Postgres de teste). Usa um schema próprio e apaga no fim.
const url = process.env.TEST_DATABASE_URL;
if (url) { process.env.DATABASE_URL = url; process.env.DB_SCHEMA = 'tecnica_bot_teste'; }
const { q, fecharBanco } = await import('../src/db.js');
const { garantirTabelas } = await import('../src/schema.js');
const fila = await import('../src/fila.js');

after(async () => { if (url) { await q('DROP SCHEMA IF EXISTS tecnica_bot_teste CASCADE'); await fecharBanco(); } });

test('tabelas do bot (idempotente)', { skip: !url }, async () => {
  await q('DROP SCHEMA IF EXISTS tecnica_bot_teste CASCADE');
  await garantirTabelas(); await garantirTabelas();
  const r = await q(`SELECT table_name FROM information_schema.tables WHERE table_schema='tecnica_bot_teste' ORDER BY 1`);
  assert.deepEqual(r.rows.map((x) => x.table_name), ['saida', 'wa_auth', 'wa_estado']);
});

test('fila do código de senha: não duplica pela chave e reserva sem pegar duas vezes', { skip: !url }, async () => {
  const a = await fila.enfileirar({ telefone: '(79) 99999-0000', texto: 'Seu código: 123456', chave: 'otp-1' });
  const b = await fila.enfileirar({ telefone: '79999990000', texto: 'Seu código: 123456', chave: 'otp-1' });
  assert.equal(a.id, b.id); assert.equal(b.repetida, true);
  const [l1, l2] = await Promise.all([fila.reservarLote(5), fila.reservarLote(5)]);
  assert.equal(l1.length + l2.length, 1);
});
