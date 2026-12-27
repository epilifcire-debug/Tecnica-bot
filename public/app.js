import { transicaoTela } from '/transicoes-login.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const TIPO_TRANSICAO = 'cortina';
let versao = '', timer = null;

const MENSAGENS = {
  login_invalido: 'Usuário, e-mail ou senha não conferem.',
  muitas_tentativas: 'Muitas tentativas. Espere uns minutos e tente de novo.',
};
const ESTADOS = {
  conectado: ['Conectado', 'ok'], aguardando_qr: ['Aguardando QR', 'atencao'], conectando: ['Conectando', 'atencao'],
  reconectando: ['Reconectando', 'atencao'], iniciando: ['Iniciando', 'atencao'], desconectado: ['Desconectado', 'ruim'],
  qr_expirado: ['QR expirou', 'ruim'], bloqueado: ['Número recusado', 'ruim'], erro: ['Com erro', 'ruim'],
};

async function api(caminho, { metodo = 'GET', corpo } = {}) {
  const r = await fetch(caminho, {
    method: metodo, credentials: 'same-origin',
    headers: corpo ? { 'content-type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401 && caminho !== '/api/login') { mostrarLogin(); throw new Error('entre_no_painel'); }
  if (!r.ok) throw new Error(dados.erro || `http_${r.status}`);
  return dados;
}
const avisar = (texto) => {
  const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: texto, role: 'status' });
  document.body.append(t); setTimeout(() => t.remove(), 3200);
};
const msg = (e) => MENSAGENS[e.message] || 'Não deu certo agora. Tente de novo em instantes.';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fone = (n) => (n ? `+${n.slice(0, 2)} ${n.slice(2, 4)} ${n.slice(4, -4)}-${n.slice(-4)}` : '—');

function mostrarLogin() {
  clearInterval(timer);
  $('#tela-app').classList.add('oculto');
  $('#tela-login').classList.remove('oculto');
  $('#usuario').focus();
}
function mostrarApp() {
  $('#tela-login').classList.add('oculto');
  $('#tela-app').classList.remove('oculto');
  atualizarPainel();
  clearInterval(timer);
  timer = setInterval(() => document.visibilityState === 'visible' && atualizarPainel(), 4000);
}

// ——— Login (entra com usuário OU e-mail) ———
$('#form-login').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const botao = ev.submitter || $('button[type=submit]', ev.target);
  const dados = Object.fromEntries(new FormData(ev.target));
  $('#erro-login').textContent = '';
  if (!dados.usuario.trim() || !dados.senha) { $('#erro-login').textContent = 'Preencha usuário (ou e-mail) e senha.'; return; }
  botao.disabled = true;
  try {
    await api('/api/login', { metodo: 'POST', corpo: dados });
    ev.target.reset();
    await transicaoTela(TIPO_TRANSICAO, async () => { mostrarApp(); await atualizarPainel(); }, { cores: { corpo: '#09090B', borda: '#E2DED6' }, origem: ev.submitter ? { x: 50, y: 70 } : undefined });
  } catch (e) {
    $('#erro-login').textContent = msg(e);
  } finally { botao.disabled = false; }
});
$('#sair').addEventListener('click', async () => { await api('/api/sair', { metodo: 'POST', corpo: {} }).catch(() => {}); mostrarLogin(); });

// ——— Conexão ———
async function atualizarPainel() {
  let d;
  try { d = await api('/api/painel'); } catch { return; }
  const [rotulo, tom] = ESTADOS[d.estado] || [d.estado, 'atencao'];
  const chip = $('#chip'); chip.textContent = rotulo; chip.className = `chip ${tom}`;
  $('#n-recebidas').textContent = d.recebidas; $('#n-enviadas').textContent = d.enviadas;
  $('#n-codigos').textContent = Object.values(d.fila_24h || {}).reduce((a, b) => a + b, 0);
  $('#n-memoria').textContent = d.memoria_mb;
  $('#l-donos').textContent = d.donos ? `${d.donos} ${d.donos === 1 ? 'número' : 'números'}` : 'Nenhum (ninguém é atendido)';
  $('#l-audio').textContent = d.transcricao ? 'Ligada' : 'Falta a chave do Groq';
  $('#l-envio').textContent = d.envio_ligado ? 'Ligado' : 'Desligado';

  const caixa = $('#conexao'), sub = $('#conexao-sub');
  if (d.estado === 'aguardando_qr' && d.qr) {
    sub.textContent = 'Leia o QR com o celular do número que vai ser o bot.';
    caixa.innerHTML = `<div class="qr" aria-label="QR code do WhatsApp">${d.qr}</div>
      <ol class="passos"><li>Abra o WhatsApp no celular.</li><li>Toque em <b>Aparelhos conectados</b> e depois em <b>Conectar aparelho</b>.</li><li>Aponte a câmera para este QR. Ele se renova sozinho.</li></ol>`;
  } else if (d.estado === 'conectado') {
    sub.textContent = 'Tudo certo. O bot responde só os números do dono.';
    caixa.innerHTML = `<div class="estado-grande">${esc(fone(d.numero))}</div>
      <ul class="linhas" style="width:100%"><li><span>No ar desde</span><b>${new Date(d.no_ar_desde).toLocaleString('pt-BR')}</b></li></ul>
      <div class="acoes"><button class="botao perigo" data-acao="desconectar">Desconectar este número</button></div>`;
  } else if (d.estado === 'qr_expirado') {
    sub.textContent = 'O QR ficou sem leitura e o bot parou para economizar.';
    caixa.innerHTML = `<div class="estado-grande">QR expirado</div><div class="acoes"><button class="botao" data-acao="qr">Gerar novo QR</button></div>`;
  } else if (d.estado === 'bloqueado') {
    sub.textContent = 'O WhatsApp recusou este número. Confira o celular antes de tentar de novo.';
    caixa.innerHTML = `<div class="estado-grande">Número recusado</div><div class="acoes"><button class="botao claro" data-acao="desconectar">Apagar sessão e começar de novo</button></div>`;
  } else {
    sub.textContent = 'Conectando ao WhatsApp. Leva poucos segundos.';
    caixa.innerHTML = `<div class="esqueleto" style="width:240px;height:240px"></div>`;
  }
}
$('#conexao').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-acao]'); if (!b) return;
  if (b.dataset.acao === 'desconectar' && !confirm('Desconectar este número do bot? Para voltar, será preciso ler um QR novo.')) return;
  b.disabled = true;
  try {
    await api(b.dataset.acao === 'qr' ? '/api/qr' : '/api/desconectar', { metodo: 'POST', corpo: {} });
    avisar(b.dataset.acao === 'qr' ? 'Gerando QR novo…' : 'Número desconectado. Gerando QR novo…');
    setTimeout(atualizarPainel, 1500);
  } catch (e) { avisar(msg(e)); b.disabled = false; }
});

// ——— Início, versão e atualização do PWA ———
(async () => {
  try {
    const v = await (await fetch('/api/versao')).json();
    versao = v.versao;
    $$('[data-versao]').forEach((el) => { el.textContent = `v${versao}`; });
    $$('[data-nome]').forEach((el) => { el.textContent = v.nome; });
  } catch { /* segue sem versão */ }
  try { await api('/api/painel'); mostrarApp(); } catch { mostrarLogin(); }

  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(versao || '0')}`).catch(() => null);
    const avisarVersao = (w) => { $('#aviso-versao').classList.remove('oculto'); $('#atualizar').onclick = () => w.postMessage('atualizar'); };
    if (reg?.waiting && navigator.serviceWorker.controller) avisarVersao(reg.waiting);
    reg?.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) avisarVersao(w); });
    });
    let recarregou = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!recarregou) { recarregou = true; location.reload(); } });
  }
})();
