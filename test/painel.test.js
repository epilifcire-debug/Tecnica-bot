import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.PAINEL_USUARIO = 'eric';
process.env.PAINEL_EMAIL = 'eric@exemplo.com';
process.env.PAINEL_SENHA = 'senha-forte-123';
process.env.SESSION_SECRET = 'x'.repeat(40);
process.env.API_TOKEN = 'token-123';
const a = await import('../src/painel-auth.js');

test('login com usuário ou e-mail', () => {
  assert.ok(a.conferirLogin('Eric', 'senha-forte-123'));
  assert.ok(a.conferirLogin('ERIC@exemplo.com ', 'senha-forte-123'));
  assert.ok(!a.conferirLogin('eric', 'errada'));
  assert.ok(!a.conferirLogin('outro', 'senha-forte-123'));
  assert.ok(!a.conferirLogin('', ''));
});

test('sessão assinada e com validade', () => {
  const s = a.criarSessao(1000);
  assert.ok(a.lerSessao(`x=1; bt_sessao=${s}`, 2000));
  assert.equal(a.lerSessao(`bt_sessao=${s}`, 1000 + 13 * 3600_000), null);
  assert.equal(a.lerSessao(`bt_sessao=${s.slice(0, -2)}aa`, 2000), null);
});

test('token da API e freio de tentativas', () => {
  assert.ok(a.conferirToken('Bearer token-123'));
  assert.ok(!a.conferirToken('Bearer outro'));
  for (let i = 0; i < 8; i++) a.registrarErro('1.1.1.1', 0);
  assert.ok(!a.podeTentar('1.1.1.1', 1000));
  assert.ok(a.podeTentar('1.1.1.1', 16 * 60_000));
});

test('freio geral: trocar de IP não libera chute de senha', () => {
  for (let i = 0; i < 20; i++) a.registrarErro(`9.9.9.${i}`, 100_000);
  assert.ok(!a.podeTentar('8.8.8.8', 101_000));
  assert.ok(a.podeTentar('8.8.8.8', 100_000 + 16 * 60_000));
});
