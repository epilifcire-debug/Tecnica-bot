import makeWASocket, { Browsers, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, getInteractiveResponse, isJidBroadcast, isJidGroup, isJidNewsletter, isJidStatusBroadcast, jidNormalizedUser } from 'baileys';
import { config } from './config.js';
import { q } from './db.js';
import { limparSessao, usePgAuthState } from './auth-state.js';
import { log, logBaileys } from './log.js';
import { comOpcoes } from './opcoes.js';
import { criarConversa } from './conversa.js';
import { transcrever } from './transcricao.js';
import { faxina, marcarEnviado, marcarFalha, reservarLote } from './fila.js';
import { chamada, comandoGrupo, liberado, normalizarTelefone, semNonoDigito, tempoDigitando } from './texto.js';

const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const sorteio = (a, b) => Math.round(a + Math.random() * Math.max(0, b - a));
const ignorarJid = (jid) => isJidBroadcast(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid);
const foneDe = (...jids) => jids.find((j) => j?.endsWith('@s.whatsapp.net'))?.split('@')[0] ?? null;

const textoDa = (m) => getInteractiveResponse(m)?.id || m?.conversation || m?.extendedTextMessage?.text || m?.ephemeralMessage?.message?.extendedTextMessage?.text
  || m?.ephemeralMessage?.message?.conversation || m?.buttonsResponseMessage?.selectedDisplayText
  || m?.listResponseMessage?.title || m?.imageMessage?.caption || m?.videoMessage?.caption || '';

export function criarBot() {
  const estado = { estado: 'iniciando', qr: null, qrSvg: null, numero: null, erro: null, desde: Date.now(), recebidas: 0, enviadas: 0 };
  const conversa = criarConversa();
  const jids = new Map();
  const minhas = new Set(); // ids das mensagens que o próprio bot mandou: nunca responder a si mesmo
  const vistas = new Set(); // ids já tratados: o WhatsApp reentrega mensagem depois de reconectar
  let grupoAtivo = null; // jid do grupo da Técnica, lido do banco
  let sock = null, credsRegistradas = false, codigoPedido = false, tentativa = 0, qrs = 0, parando = false, filaRodando = false, timerFila = null, timerFaxina = null, timerPedido = null, timerSinal = null;

  const gravarEstado = (e) => q('UPDATE wa_estado SET estado=$1, numero=$2, qr_svg=$3, atualizado_em=now() WHERE id=1', [e, estado.numero, estado.qrSvg]).catch(() => {});
  const mudar = (e, extra = {}) => { Object.assign(estado, { estado: e }, extra); gravarEstado(e); };

  async function conectar() {
    if (parando) return;
    clearTimeout(timerFila);
    mudar('conectando', { qr: null, qrSvg: null });
    try {
      const { state, saveCreds } = await usePgAuthState();
      credsRegistradas = Boolean(state.creds?.registered);
      const { version } = await fetchLatestBaileysVersion().catch(() => ({}));
      sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger: logBaileys,
        browser: Browsers.ubuntu(config.nome),
        printQRInTerminal: false,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        generateHighQualityLinkPreview: false,
        emitOwnEvents: false,
        // Com um grupo ativo, os outros nem são decifrados: era isso que enchia a memória. Sem grupo ativo, passam, para o "ativar bot".
        shouldIgnoreJid: (jid) => ignorarJid(jid) || Boolean(grupoAtivo && isJidGroup(jid) && jid !== grupoAtivo),
        enableRecentMessageCache: true,
        recentMessageCache: { maxMessages: 100, ttlMs: 30 * 60_000 },
        getMessage: async () => undefined,
      });
      const atual = sock;
      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('connection.update', (u) => aoMudarConexao(atual, u).catch((e) => log.error(`conexão: ${e.message}`)));
      sock.ev.on('messages.upsert', (u) => aoReceber(atual, u).catch((e) => log.error(`mensagem recebida: ${e.message}`)));
    } catch (e) {
      log.error(`Falha ao iniciar o WhatsApp: ${e.message}`);
      mudar('erro', { erro: e.message });
      setTimeout(conectar, 30_000);
    }
  }

  async function aoMudarConexao(atual, { connection, qr, lastDisconnect }) {
    if (atual !== sock) return;
    if (qr) {
      qrs += 1;
      if (qrs > config.qrMaxTentativas) {
        log.info('QR code expirou sem leitura; o bot fica parado até você pedir um novo QR no painel');
        mudar('qr_expirado', { qr: null, qrSvg: null });
        sock = null;
        atual.end(undefined);
        // Sem painel na web, ninguém aperta "novo QR": tenta de novo sozinho em 10 min com código novo.
        if (config.parearNumero) setTimeout(() => { qrs = 0; codigoPedido = false; conectar(); }, 10 * 60_000);
        return;
      }
      const QRCode = (await import('qrcode')).default; // só carrega quando precisa parear
      const qrSvg = await QRCode.toString(qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      mudar('aguardando_qr', { qr, qrSvg });
      if (config.parearNumero && !credsRegistradas && !codigoPedido) {
        codigoPedido = true;
        try {
          const codigo = await atual.requestPairingCode(config.parearNumero);
          estado.codigo = codigo;
          log.info(`CÓDIGO DE PAREAMENTO: ${codigo.slice(0, 4)}-${codigo.slice(4)} (WhatsApp do bot → Aparelhos conectados → Conectar com número de telefone)`);
        } catch (e) { codigoPedido = false; log.warn(`Não consegui pedir o código de pareamento: ${e.message}`); }
      } else if (!config.parearNumero) {
        log.info(`QR do WhatsApp ${qrs}/${config.qrMaxTentativas} (vale uns 20 s; o próximo sai logo abaixo):\n${await QRCode.toString(qr, { type: 'utf8', small: true })}`);
      }
    }
    if (connection === 'open') {
      tentativa = 0; qrs = 0; codigoPedido = false; estado.codigo = null; credsRegistradas = true;
      estado.numero = jidNormalizedUser(atual.user?.id || '').split('@')[0] || null;
      mudar('conectado', { qr: null, qrSvg: null, erro: null, desde: Date.now() });
      log.info(`WhatsApp conectado (${mascarar(estado.numero)})`);
      agendarFila(1000);
    }
    if (connection === 'close') {
      clearTimeout(timerFila);
      sock = null;
      codigoPedido = false; // o código de pareamento morre com a conexão
      const codigo = lastDisconnect?.error?.output?.statusCode;
      if (parando) return;
      if (codigo === DisconnectReason.loggedOut) {
        log.warn('Sessão encerrada pelo celular; apagando a sessão e gerando QR novo');
        await limparSessao();
        estado.numero = null; qrs = 0; codigoPedido = false; credsRegistradas = false;
        mudar('desconectado');
        setTimeout(conectar, 1500);
        return;
      }
      if (codigo === DisconnectReason.forbidden) {
        log.error('O WhatsApp recusou este número (403). O bot parou; confira o número no celular.');
        mudar('bloqueado', { erro: 'whatsapp_recusou_numero' });
        return;
      }
      const espera = codigo === DisconnectReason.connectionReplaced ? 60_000 : Math.min(60_000, 2000 * 2 ** tentativa++);
      log.warn(`Conexão caiu (código ${codigo ?? '?'}); reconectando em ${Math.round(espera / 1000)} s`);
      mudar('reconectando', { erro: lastDisconnect?.error?.message ?? null });
      setTimeout(conectar, espera);
    }
  }

  async function aoReceber(atual, { messages, type }) {
    for (const msg of messages) {
      if (msg.key?.fromMe) log.info(`Chegou do próprio chip: ${type}, ${msg.message ? Object.keys(msg.message).join('/') : 'sem conteúdo (stub ' + (msg.messageStubType ?? '?') + ')'}, ${isJidGroup(msg.key.remoteJid || '') ? 'grupo' : String(msg.key.remoteJid || '').split('@')[1]}`);
      // O que se digita no celular do próprio chip pode chegar como 'append'; aceita só se for de agora.
      const ts = Number(msg.messageTimestamp?.toNumber?.() ?? msg.messageTimestamp ?? 0); // pode vir como Long
      if (type !== 'notify' && !(msg.key?.fromMe && Date.now() / 1000 - ts < 120)) continue;
      const jid = msg.key?.remoteJid;
      if (!jid || ignorarJid(jid) || !msg.message) continue;
      const id = msg.key.id;
      if (id && minhas.has(id)) continue;
      // Diagnóstico (sem conteúdo): ajuda a ver por que algo não foi respondido.
      if (msg.key.fromMe || !isJidGroup(jid) || jid === grupoAtivo) {
        log.info(`Recebida: ${type}, ${msg.key.fromMe ? 'do próprio chip' : 'de contato'}, ${isJidGroup(jid) ? (jid === grupoAtivo ? 'grupo ativo' : 'outro grupo') : ehEuMesmo(atual, jid, msg.key.remoteJidAlt) ? 'chat consigo mesmo' : 'privado'}`);
      }
      // Mensagem digitada no celular do próprio chip: só conta se esse número é dono, e só no chat consigo mesmo ou no grupo.
      if (msg.key.fromMe && !(liberado(estado.numero, config.donos) && (isJidGroup(jid) || ehEuMesmo(atual, jid, msg.key.remoteJidAlt)))) continue;
      if (id && vistas.has(id)) continue;
      if (id) { vistas.add(id); if (vistas.size > 500) vistas.delete(vistas.values().next().value); }

      // Primeiro de tudo: só os números liberados. Os outros ficam sem resposta e sem "visto".
      const grupo = isJidGroup(jid);
      if (grupo && jid !== grupoAtivo && !comandoGrupo(textoDa(msg.message))) continue; // outro grupo: calado
      const telefone = msg.key.fromMe ? estado.numero : grupo ? foneDe(msg.key.participantAlt, msg.key.participant) : foneDe(msg.key.remoteJidAlt, jid);
      if (!liberado(telefone, config.donos)) {
        if (!grupo) log.info(`Mensagem de número não liberado (${telefone ? mascarar(telefone) : 'sem telefone'}) ignorada`);
        continue;
      }
      estado.recebidas += 1;
      atual.readMessages([msg.key]).catch(() => {});
      const comando = grupo && comandoGrupo(textoDa(msg.message));
      if (comando) { trocarGrupo(atual, jid, comando, msg).catch((e) => log.error(`Grupo: ${e.message}`)); continue; }
      tratar(atual, jid, telefone, msg, grupo).catch((e) => log.error(`Mensagem do dono: ${e.message}`));
    }
  }

  // "ativar bot" num grupo faz dele o grupo da Técnica (só um por vez); "desativar bot" desliga.
  async function trocarGrupo(atual, jid, comando, msg) {
    if (comando === 'ativar') {
      const nome = (await atual.groupMetadata(jid).catch(() => null))?.subject?.slice(0, 100) || 'Grupo';
      await q('UPDATE wa_estado SET grupo_jid=$1, grupo_nome=$2, atualizado_em=now() WHERE id=1', [jid, nome]);
      grupoAtivo = jid;
      log.info(`Grupo ativado: ${nome}`);
      return responder(atual, jid, '✅ Pronto! A partir de agora eu respondo aqui neste grupo quando me chamarem com *bot*.\nExemplo: *bot, solicitação: 50 sacos de cimento para a obra Jardins* · Manda *bot* pra ver os comandos.', msg);
    }
    if (jid !== grupoAtivo) return;
    await q('UPDATE wa_estado SET grupo_jid=NULL, grupo_nome=NULL, atualizado_em=now() WHERE id=1');
    grupoAtivo = null;
    log.info('Grupo desativado');
    return responder(atual, jid, '👋 Combinado, parei de responder neste grupo. Pra voltar, manda *ativar bot*.', msg);
  }

  async function tratar(atual, jid, telefone, msg, grupo = false) {
    const r = (texto) => responder(atual, jid, texto, grupo ? msg : undefined);
    // No grupo a conversa é do grupo: o que um pediu, o outro pode responder ("2").
    const contato = grupo ? jid : telefone;
    const m = msg.message.ephemeralMessage?.message || msg.message.viewOnceMessageV2?.message || msg.message;
    const audio = m.audioMessage || (m.documentMessage?.mimetype?.startsWith('audio/') ? m.documentMessage : null);
    let texto = textoDa(m).trim();
    if (audio) {
      const bytes = Number(audio.fileLength || 0), segundos = Number(audio.seconds || 0);
      if (bytes > config.audioMaxBytes || segundos > config.audioMaxSegundos) {
        return r(`Esse áudio ficou grande demais pra mim 😅\nManda um de até ${Math.round(config.audioMaxSegundos / 60)} minutos, ou digita.`);
      }
      try {
        const arquivo = await downloadMediaMessage({ ...msg, message: m }, 'buffer', {}, { logger: logBaileys, reuploadRequest: atual.updateMediaMessage });
        if (arquivo.length > config.audioMaxBytes) throw new Error('audio_grande');
        texto = await transcrever(arquivo, { mimetype: audio.mimetype || 'audio/ogg' });
      } catch (e) {
        log.warn(`Áudio não transcrito: ${e.message}`);
        return r('Não consegui ouvir esse áudio 🎧\nPode mandar de novo ou digitar?');
      }
      if (!texto) return; // áudio sem fala: sem "bot", fica calado
    }
    if (!texto) return;
    // Só responde quando chamam: "bot, ..." (como uma Alexa). Exceção: o número de uma lista que o bot mandou.
    const pedido = chamada(texto);
    if (pedido === null && !conversa.esperando(contato, texto)) return;
    if (audio) await r(`🎧 Entendi: "${texto.slice(0, 300)}"`);
    for (const t of await conversa.responder(contato, pedido ?? texto, { nome: msg.pushName })) {
      if (typeof t === 'string') await r(t);
      else await atual.sendMessage(jid, { document: t.documento, fileName: t.nome, caption: t.legenda,
        mimetype: t.mimetype }).then((m) => m?.key?.id && minhas.add(m.key.id))
        .catch((e) => log.warn(`Arquivo não enviado: ${e.message}`));
    }
  }

  async function enviarTexto(atual, jid, texto, citar, conteudo = { text: texto }) {
    if (atual !== sock || estado.estado !== 'conectado') throw new Error('whatsapp_desconectado');
    await atual.sendPresenceUpdate('composing', jid).catch(() => {});
    await dorme(tempoDigitando(texto));
    await atual.sendPresenceUpdate('paused', jid).catch(() => {});
    const opcoes = citar ? { quoted: citar } : undefined;
    const enviada = await atual.sendMessage(jid, conteudo, opcoes).catch((e) => {
      if (conteudo.text) throw e;
      log.warn(`Botões recusados (${e.message}); mandando só o texto`);
      return atual.sendMessage(jid, { text: texto }, opcoes);
    });
    if (enviada?.key?.id) { minhas.add(enviada.key.id); if (minhas.size > 500) minhas.delete(minhas.values().next().value); }
    estado.enviadas += 1;
  }

  const responder = (atual, jid, texto, citar) => enviarTexto(atual, jid, texto, citar, config.botoes ? comOpcoes(texto) : undefined).catch((e) => log.warn(`Não consegui responder: ${e.message}`));

  async function resolverJid(fone) {
    if (jids.has(fone)) return jids.get(fone);
    const tentar = async (n) => (await sock.onWhatsApp(n).catch(() => null))?.[0];
    let achado = await tentar(fone);
    if (!achado?.exists) { const alt = semNonoDigito(fone); if (alt) achado = await tentar(alt); }
    if (!achado?.exists) throw new Error('numero_sem_whatsapp');
    if (jids.size > 2000) jids.delete(jids.keys().next().value);
    jids.set(fone, achado.jid);
    return achado.jid;
  }

  // Conta que o WhatsApp já trata por LID recusa o envio pelo número com "bad-request": tenta de novo pelo LID (mesmo caso do bot do Wine).
  async function enviarComLid(jid, texto) {
    try { return await enviarTexto(sock, jid, texto); } catch (e) {
      if (!/bad-request/i.test(e.message)) throw e;
      const lid = await Promise.resolve(sock.signalRepository?.lidMapping?.getLIDForPN?.(jid)).catch(() => null);
      if (!lid) throw e;
      log.info('Envio pelo número recusado; tentando pelo LID');
      return enviarTexto(sock, lid, texto);
    }
  }

  function agendarFila(ms = config.fila.intervaloMs) {
    clearTimeout(timerFila);
    if (!config.envioLigado || parando) return;
    timerFila = setTimeout(cicloFila, ms);
  }

  async function cicloFila() {
    if (filaRodando || !sock || estado.estado !== 'conectado') return agendarFila();
    filaRodando = true;
    try {
      const lote = await reservarLote();
      for (const item of lote) {
        if (!sock || estado.estado !== 'conectado') { await marcarFalha({ ...item, tentativas: 0 }, 'whatsapp_desconectado'); continue; }
        try {
          const jid = await resolverJid(normalizarTelefone(item.telefone));
          await enviarComLid(jid, item.texto);
          await marcarEnviado(item.id);
        } catch (e) {
          await marcarFalha(item, e.message);
          log.warn(`Envio #${item.id} falhou: ${e.message}`);
        }
        await dorme(sorteio(config.fila.pausaMinMs, config.fila.pausaMaxMs));
      }
    } catch (e) {
      log.error(`Fila de envio: ${e.message}`);
    } finally {
      filaRodando = false;
      agendarFila();
    }
  }

  // Chat "Você" (consigo mesmo): o jid vem pelo telefone ou pelo LID do próprio número.
  function ehEuMesmo(atual, jid, alt) {
    const meus = [atual.user?.id, atual.user?.lid].filter(Boolean).map((j) => jidNormalizedUser(j).split('@')[0]);
    return [jid, alt].some((j) => j && meus.includes(jidNormalizedUser(j).split('@')[0]));
  }

  function mascarar(n) { return n ? `${n.slice(0, 4)}…${n.slice(-4)}` : 'sem número'; }

  const lerGrupo = () => q('SELECT grupo_jid FROM wa_estado WHERE id = 1').then(({ rows }) => { grupoAtivo = rows[0]?.grupo_jid ?? null; }).catch(() => {});

  return {
    estado,
    async iniciar() {
      await lerGrupo();
      await conectar();
      timerFaxina = setInterval(() => { faxina().catch(() => {}); }, 6 * 3600_000);
      timerFaxina.unref();
      // Botão "Gerar novo QR" da tela de admin do Técnica.
      timerPedido = setInterval(async () => {
        await lerGrupo(); // o Técnica pode desativar o grupo pela tela de admin
        const { rowCount } = await q('UPDATE wa_estado SET pedir_qr = false WHERE id = 1 AND pedir_qr RETURNING 1').catch(() => ({ rowCount: 0 }));
        if (rowCount && estado.estado !== 'conectado') { log.info('QR novo pedido pela tela do Técnica'); await this.novoQr().catch(() => {}); }
      }, 10_000);
      timerPedido.unref();
      // sinal de vida: quem lê o banco sabe se o bot está de pé pelo atualizado_em
      timerSinal = setInterval(() => gravarEstado(estado.estado), 30_000);
    },
    async novoQr() {
      if (estado.estado === 'conectado') return false;
      qrs = 0; tentativa = 0; codigoPedido = false;
      const antigo = sock; sock = null; antigo?.end(undefined);
      await conectar();
      return true;
    },
    async desconectar() {
      const antigo = sock; sock = null;
      try { await antigo?.logout(); } catch { /* sessão já encerrada */ }
      await limparSessao();
      estado.numero = null; qrs = 0; tentativa = 0; codigoPedido = false; credsRegistradas = false;
      mudar('desconectado');
      setTimeout(conectar, 1500);
    },
    parar() {
      parando = true;
      clearTimeout(timerFila); clearInterval(timerFaxina); clearInterval(timerPedido); clearInterval(timerSinal);
      sock?.end(undefined);
    },
  };
}
