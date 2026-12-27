import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

const DURACAO = 12 * 3600_000;
const igual = (a, b) => timingSafeEqual(createHash('sha256').update(String(a)).digest(), createHash('sha256').update(String(b)).digest());
const assinar = (dados) => createHmac('sha256', config.painel.segredo).update(dados).digest('base64url');

// Entra com o nome de usuário OU com o e-mail, mais a senha (do .env).
export function conferirLogin(usuario, senha) {
  const u = String(usuario ?? '').trim().toLowerCase();
  if (!u || !senha) return false;
  const nomeOk = config.painel.usuario && igual(u, config.painel.usuario);
  const emailOk = config.painel.email && igual(u, config.painel.email);
  const senhaOk = igual(senha, config.painel.senha);
  return Boolean((nomeOk || emailOk) && senhaOk);
}

export function criarSessao(agora = Date.now()) {
  const dados = Buffer.from(JSON.stringify({ u: config.painel.usuario || config.painel.email, exp: agora + DURACAO })).toString('base64url');
  return `${dados}.${assinar(dados)}`;
}

export function lerSessao(cookie, agora = Date.now()) {
  const valor = /(?:^|;\s*)bt_sessao=([^;]+)/.exec(cookie || '')?.[1];
  if (!valor) return null;
  const [dados, assinatura] = valor.split('.');
  if (!dados || !assinatura || !igual(assinatura, assinar(dados))) return null;
  try {
    const s = JSON.parse(Buffer.from(dados, 'base64url').toString());
    return s.exp > agora ? s : null;
  } catch { return null; }
}

export const cookieSessao = (valor, seguro, maxAge = DURACAO / 1000) =>
  `bt_sessao=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${seguro ? '; Secure' : ''}`;

export const conferirToken = (cabecalho) => {
  const t = /^Bearer\s+(.+)$/i.exec(cabecalho || '')?.[1];
  return Boolean(config.apiToken && t && igual(t, config.apiToken));
};

// Freio contra chute de senha: 8 erros em 15 min por IP e 20 no total (o painel tem uma conta só).
const erros = new Map();
const TOTAL = '*';
const conta = (k, agora) => { const e = erros.get(k); return !e || agora - e.inicio > 15 * 60_000 ? 0 : e.n; };
export function podeTentar(ip, agora = Date.now()) {
  return conta(ip, agora) < 8 && conta(TOTAL, agora) < 20;
}
export function registrarErro(ip, agora = Date.now()) {
  for (const k of [ip, TOTAL]) {
    const e = erros.get(k);
    if (!e || agora - e.inicio > 15 * 60_000) erros.set(k, { n: 1, inicio: agora });
    else e.n += 1;
  }
  if (erros.size > 1000) erros.delete([...erros.keys()].find((k) => k !== TOTAL));
}
export const limparErros = (ip) => erros.delete(ip);
