import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { log } from './log.js';
import { enfileirar, resumo } from './fila.js';
import { conferirLogin, conferirToken, cookieSessao, criarSessao, lerSessao, limparErros, podeTentar, registrarErro } from './painel-auth.js';

const PUBLICO = fileURLToPath(new URL('../public/', import.meta.url));
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.ico': 'image/x-icon' };
const SEGURANCA = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

const json = (res, status, corpo, extra = {}) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SEGURANCA, ...extra });
  res.end(JSON.stringify(corpo));
};
const erro = (status, codigo) => Object.assign(new Error(codigo), { status });

async function lerCorpo(req, limite = 64 * 1024) {
  if (!(req.headers['content-type'] || '').includes('application/json')) throw erro(415, 'use_json');
  let tamanho = 0; const partes = [];
  for await (const p of req) { tamanho += p.length; if (tamanho > limite) throw erro(413, 'corpo_grande'); partes.push(p); }
  try { return JSON.parse(Buffer.concat(partes).toString() || '{}'); } catch { throw erro(400, 'json_invalido'); }
}

async function servirArquivo(res, caminho, status = 200) {
  const arquivo = normalize(join(PUBLICO, caminho));
  if (!arquivo.startsWith(PUBLICO)) return false;
  try {
    const dados = await readFile(arquivo);
    const ext = extname(arquivo);
    const cache = ext === '.html' || caminho === '/sw.js' || ext === '.webmanifest' ? 'no-cache' : 'public, max-age=3600';
    res.writeHead(status, { 'content-type': TIPOS[ext] || 'application/octet-stream', 'cache-control': cache, ...SEGURANCA });
    res.end(dados);
    return true;
  } catch { return false; }
}

// O último valor do x-forwarded-for é o que o proxy da Shard põe; o primeiro qualquer um inventa.
const ipDe = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
const seguro = (req) => req.headers['x-forwarded-proto'] === 'https';

export function criarServidor(bot) {
  const estadoPublico = () => ({
    estado: bot?.estado.estado ?? 'iniciando',
    numero: bot?.estado.numero ?? null,
  });

  async function rota(req, res) {
    const url = new URL(req.url, 'http://local');
    const { pathname: p } = url;
    const m = req.method;

    if (p === '/health') return json(res, 200, { ok: true, versao: config.versao });
    if (p === '/api/versao') return json(res, 200, { versao: config.versao, nome: config.nome });

    // ——— API para o servidor do Técnica mandar o código de senha (Bearer API_TOKEN) ———
    if (p === '/api/enviar' && m === 'POST') {
      if (!conferirToken(req.headers.authorization)) throw erro(401, 'token_invalido');
      const c = await lerCorpo(req);
      const r = await enfileirar({ telefone: c.telefone, texto: c.texto, chave: c.chave, origem: c.origem || 'api', agendarPara: c.agendar_para || null });
      return json(res, r.repetida ? 200 : 202, { id: r.id, status: r.status, repetida: r.repetida, envio_ligado: config.envioLigado });
    }
    if (p === '/api/status' && m === 'GET') {
      if (!conferirToken(req.headers.authorization)) throw erro(401, 'token_invalido');
      return json(res, 200, { ...estadoPublico(), envio_ligado: config.envioLigado, fila_24h: await resumo() });
    }

    // ——— Painel ———
    if (p === '/api/login' && m === 'POST') {
      const ip = ipDe(req);
      if (!podeTentar(ip)) throw erro(429, 'muitas_tentativas');
      const c = await lerCorpo(req, 4096);
      if (!conferirLogin(c.usuario, c.senha)) { registrarErro(ip); throw erro(401, 'login_invalido'); }
      limparErros(ip);
      return json(res, 200, { ok: true }, { 'set-cookie': cookieSessao(criarSessao(), seguro(req)) });
    }
    if (p === '/api/sair' && m === 'POST') return json(res, 200, { ok: true }, { 'set-cookie': cookieSessao('', seguro(req), 0) });

    if (p.startsWith('/api/')) {
      if (!lerSessao(req.headers.cookie)) throw erro(401, 'entre_no_painel');
      if (m !== 'GET' && !(req.headers['content-type'] || '').includes('application/json')) throw erro(415, 'use_json');
      return rotaPainel(req, res, p, m);
    }

    // ——— Arquivos do painel ———
    if (m !== 'GET' && m !== 'HEAD') throw erro(405, 'metodo');
    const alvo = p === '/' ? '/index.html' : p;
    if (await servirArquivo(res, alvo)) return;
    if (!(await servirArquivo(res, '/404.html', 404))) json(res, 404, { erro: 'nao_encontrado' });
  }

  async function rotaPainel(req, res, p, m) {
    if (p === '/api/painel' && m === 'GET') {
      const e = bot.estado;
      return json(res, 200, {
        ...estadoPublico(), qr: e.estado === 'aguardando_qr' ? e.qrSvg : null, erro: e.erro,
        versao: config.versao, nome: config.nome,
        envio_ligado: config.envioLigado, donos: config.donos.length, transcricao: Boolean(config.groqKey),
        recebidas: e.recebidas, enviadas: e.enviadas,
        memoria_mb: Math.round(process.memoryUsage().rss / 1048576), no_ar_desde: new Date(e.desde).toISOString(),
        fila_24h: await resumo(),
      });
    }
    if (p === '/api/qr' && m === 'POST') return json(res, 200, { ok: await bot.novoQr() });
    if (p === '/api/desconectar' && m === 'POST') { await bot.desconectar(); return json(res, 200, { ok: true }); }
    throw erro(404, 'nao_encontrado');
  }

  const servidor = http.createServer((req, res) => {
    rota(req, res).catch((e) => {
      const status = e.status || 500;
      if (status >= 500) log.error(`${req.method} ${req.url}: ${e.message}`);
      if (!res.headersSent) json(res, status, { erro: status >= 500 ? 'erro_interno' : e.message });
      else res.end();
    });
  });
  servidor.headersTimeout = 15_000;
  servidor.requestTimeout = 30_000;
  return servidor;
}
