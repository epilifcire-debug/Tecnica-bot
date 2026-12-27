import { config } from './config.js';
import { q } from './db.js';

// Só as tabelas do bot, no schema dele. Os dados da Técnica são lidos, nunca criados aqui.
export async function garantirTabelas() {
  const s = config.banco.schema;
  // O schema já vem criado pelo scripts/acesso-banco.mjs; o usuário do bot não pode criar schema no banco.
  const { rowCount } = await q('SELECT 1 FROM pg_namespace WHERE nspname = $1', [s]);
  if (!rowCount) await q(`CREATE SCHEMA ${s}`);
  await q(`CREATE TABLE IF NOT EXISTS ${s}.wa_auth(chave text PRIMARY KEY, valor text NOT NULL, atualizado_em timestamptz NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS ${s}.wa_estado(id int PRIMARY KEY CHECK (id = 1), estado text NOT NULL DEFAULT 'desconectado', numero text, atualizado_em timestamptz NOT NULL DEFAULT now())`);
  await q(`INSERT INTO ${s}.wa_estado(id) VALUES (1) ON CONFLICT DO NOTHING`);
  // Fila usada só pelo servidor do Técnica para mandar o código de recuperar senha.
  await q(`CREATE TABLE IF NOT EXISTS ${s}.saida(
    id bigserial PRIMARY KEY,
    telefone text NOT NULL,
    texto text NOT NULL CHECK (length(texto) BETWEEN 1 AND 4096),
    chave text UNIQUE,
    origem text NOT NULL DEFAULT 'app',
    status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','enviando','enviado','falhou')),
    tentativas int NOT NULL DEFAULT 0,
    erro text,
    agendado_para timestamptz NOT NULL DEFAULT now(),
    criado_em timestamptz NOT NULL DEFAULT now(),
    enviado_em timestamptz)`);
  await q(`CREATE INDEX IF NOT EXISTS saida_pendentes ON ${s}.saida(agendado_para) WHERE status = 'pendente'`);
}
