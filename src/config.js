import { readFileSync } from 'node:fs';

const env = process.env;
const num = (v, padrao) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : padrao);
const sim = (v, padrao = false) => (v == null || v === '' ? padrao : ['1', 'true', 'sim', 'on', 'yes'].includes(String(v).toLowerCase()));
const nomeSchema = (v, padrao) => (v || padrao).replace(/[^a-z0-9_]/gi, '').toLowerCase() || padrao;

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const config = {
  versao: pkg.version,
  nome: env.BOT_NOME || 'Bot Técnica',
  porta: num(env.PORT, 3000),
  banco: {
    url: env.DATABASE_URL,
    ssl: sim(env.DATABASE_SSL),
    schema: nomeSchema(env.DB_SCHEMA, 'tecnica_bot'),
    tecnica: nomeSchema(env.TECNICA_SCHEMA, 'tecnica'),
    // Usuário de banco do app Técnica: mesmo prefixo do bot (<id do banco>.) + tecnica_dono.
    papelApp: env.APP_DB_ROLE || (() => { try { const u = decodeURIComponent(new URL(env.DATABASE_URL).username); return u.includes('.') ? `${u.split('.')[0]}.tecnica_dono` : 'tecnica_dono'; } catch { return ''; } })(),
  },
  // Só estes números conversam com o bot (com DDD, separados por vírgula). Vazio = ninguém.
  donos: (env.DONO_TELEFONES || '').split(',').map((n) => n.replace(/\D/g, '')).filter(Boolean).map((n) => (n.length <= 11 ? `55${n}` : n)),
  // Sem página web na Shard: o número do bot pareia por código (WhatsApp → Conectar com número de telefone).
  parearNumero: (env.PAREAR_NUMERO || '').replace(/\D/g, '').replace(/^(\d{10,11})$/, '55$1'),
  groqKey: env.GROQ_API_KEY || '',
  audioMaxSegundos: num(env.AUDIO_MAX_SEGUNDOS, 180),
  audioMaxBytes: 5 * 1024 * 1024,
  envioLigado: sim(env.SEND_ENABLED),
  botoes: env.BOTOES !== 'false', // BOTOES=false volta para só texto
  fusoHorario: env.TZ_BOT || 'America/Sao_Paulo',
  painel: {
    usuario: (env.PAINEL_USUARIO || '').trim().toLowerCase(),
    email: (env.PAINEL_EMAIL || '').trim().toLowerCase(),
    senha: env.PAINEL_SENHA || '',
    segredo: env.SESSION_SECRET || '',
  },
  apiToken: env.API_TOKEN || '',
  fila: {
    intervaloMs: num(env.QUEUE_INTERVAL_MS, 5000),
    pausaMinMs: num(env.SEND_DELAY_MIN_MS, 1500),
    pausaMaxMs: num(env.SEND_DELAY_MAX_MS, 3500),
    lote: num(env.QUEUE_BATCH, 5),
  },
  qrMaxTentativas: num(env.QR_MAX_TENTATIVAS, 6),
  logNivel: (env.LOG_LEVEL || 'info').toLowerCase(),
  baileysLogNivel: (env.BAILEYS_LOG_LEVEL || 'silent').toLowerCase(),
};

export function faltando() {
  const f = [];
  if (!config.banco.url) f.push('DATABASE_URL');
  if (!config.painel.usuario && !config.painel.email) f.push('PAINEL_USUARIO');
  if (config.painel.senha.length < 8) f.push('PAINEL_SENHA (mínimo 8 caracteres)');
  if (config.painel.segredo.length < 32) f.push('SESSION_SECRET (mínimo 32 caracteres)');
  return f;
}
