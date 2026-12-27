import pg from 'pg';
import { config } from './config.js';
import { log } from './log.js';

// TimeZone de Aracaju: o current_date das funções da Técnica vira o dia na hora certa, não às 21h.
export const conexao = () => ({
  connectionString: config.banco.url,
  options: `-c search_path=${config.banco.schema} -c TimeZone=${config.fusoHorario} -c statement_timeout=10000`,
  ssl: config.banco.ssl ? { rejectUnauthorized: false } : undefined,
});

let pool;
export const db = () => {
  if (pool) return pool;
  pool = new pg.Pool({ ...conexao(), max: 3, idleTimeoutMillis: 30_000 });
  // Conexão parada que cai (reinício do banco) não pode derrubar o bot.
  pool.on('error', (e) => log.warn(`Banco: conexão caiu (${e.message})`));
  return pool;
};
export const q = (text, params) => db().query(text, params);
export const fecharBanco = () => pool?.end().catch(() => {});
