import * as consultasReais from './consultas.js';
import { escolhaNumero, interpretar } from './interprete.js';
import { acharMaterial, acharObra, comando, lerEntrega, ddmm, ehNao, ehSim, lerData, lerRequisicao, pareceSolicitacao } from './requisicao.js';
import { pdfRequisicao, pdfSolicitacao } from './pdf.js';
import { normalizar } from './texto.js';
import * as R from './respostas.js';
import { log } from './log.js';

const DEZ_MIN = 10 * 60_000;

// Separa um pedido em itens por vírgula, ";", " e " ou " ou ". Vírgula entre números fica ("Fio 2,5mm").
export const dividirPedido = (texto) => String(texto || '').split(/\s+(?:e|ou)\s+|\s*[;]\s*|\s*,(?!\d)\s*/i).map((p) => p.trim()).filter(Boolean);

const ddmmaaaa = (d) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(d);
const limpo = (obra) => obra.nome.replace(/[\\/:*?"<>|]/g, '').slice(0, 60);
const tres = (n) => String(n ?? '').padStart(3, '0');
const enderecoObra = (o) => (o.endereco || o.cidade ? [o.endereco, [o.cidade, o.uf].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') : null);

// Texto (digitado ou transcrito, já sem o "bot") → respostas. Uma resposta é texto ou { documento, nome, legenda }.
// Comandos: "solicitação:" (pronto), "cotação:" e "ordem:" (próximas etapas).
export function criarConversa({ consultas = consultasReais, agora = () => Date.now() } = {}) {
  const pendentes = new Map();

  const guardar = (contato, dados) => {
    if (pendentes.size > 100) pendentes.delete(pendentes.keys().next().value);
    pendentes.set(contato, { ...dados, ate: agora() + DEZ_MIN });
  };

  // Pergunta o que falta (obra, prazo de retorno, local de entrega, data necessária); com tudo, lê de volta e espera o "sim".
  async function proximo(contato, req) {
    if (!req.obra) {
      const lista = (req.candidatas || await consultas.listarObras()).slice(0, 9);
      guardar(contato, { tipo: 'obra', itens: lista, req });
      return R.textoReqObras(lista);
    }
    // Material pedido para a obra vai para a obra: usa o endereço dela, a não ser que a frase diga outro local.
    if (!req.localEntrega) req.localEntrega = enderecoObra(req.obra);
    if (!req.prazoRetorno) { guardar(contato, { tipo: 'retorno', req }); return R.PERGUNTA_RETORNO; }
    if (!req.localEntrega) { guardar(contato, { tipo: 'local', req }); return R.PERGUNTA_LOCAL; }
    if (!req.dataNecessaria) { guardar(contato, { tipo: 'necessaria', req }); return R.PERGUNTA_NECESSARIA; }
    guardar(contato, { tipo: 'confirma', req });
    return R.textoRequisicao(req);
  }

  // Resposta à pergunta pendente. Devolve a próxima mensagem, ou null se não serviu (aí segue como mensagem nova).
  async function responderPendente(contato, p, texto) {
    const req = { ...p.req };
    if (p.tipo === 'obra') {
      const n = escolhaNumero(texto, p.itens.length);
      const pelaFala = acharObra(texto, p.itens).obras;
      req.obra = n ? p.itens[n - 1] : pelaFala.length === 1 ? pelaFala[0] : null;
      return req.obra ? proximo(contato, req) : null;
    }
    if (p.tipo === 'retorno' || p.tipo === 'necessaria') {
      const d = lerData(texto, new Date(agora()));
      if (!d) return R.DATA_NAO_ENTENDI;
      req[p.tipo === 'retorno' ? 'prazoRetorno' : 'dataNecessaria'] = d;
      return proximo(contato, req);
    }
    if (p.tipo === 'local') {
      const t = String(texto).trim().slice(0, 120);
      if (t.length < 2) return null;
      req.localEntrega = /^(na )?obra$/.test(normalizar(t)) ? [req.obra.nome, [req.obra.cidade, req.obra.uf].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') : t;
      return proximo(contato, req);
    }
    return null;
  }

  async function solicitacao(contato, resto, nome) {
    const obras = await consultas.listarObras();
    const { entrega, resto: semEntrega } = lerEntrega(resto);
    const achou = acharObra(semEntrega, obras);
    const pedido = lerRequisicao(achou.resto, dividirPedido);
    if (!pedido.partes.length) return [R.REQ_COMO];
    const materiais = await consultas.listarMateriais();
    const itens = pedido.partes.map((p) => {
      const m = acharMaterial(p.texto, materiais);
      return { quantidade: p.quantidade, descricao: m ? m.nome : p.texto, unidade: (m && (p.peca || !p.unidade) ? m.unidade : p.unidade) || 'un', materialId: m?.id ?? null };
    });
    const req = { itens, solicitante: nome || 'WhatsApp', justificativa: pedido.justificativa, localEntrega: entrega };
    if (!obras.length) return [R.REQ_SEM_OBRAS];
    if (achou.obras.length === 1) req.obra = achou.obras[0];
    else if (achou.obras.length > 1) req.candidatas = achou.obras; // várias casaram: pergunta só entre elas
    else if (obras.length === 1) req.obra = obras[0];
    return [await proximo(contato, req)];
  }

  // Salva e devolve os dois PDFs: a requisição interna (R.M) e a solicitação de cotação (S.C) para os fornecedores.
  // R.M e S.C nascem juntas da mesma solicitação, então usam o mesmo número.
  async function salvar(req) {
    const s = await consultas.criarSolicitacao({ obraId: req.obra.id, itens: req.itens, solicitante: req.solicitante,
      prazoRetorno: req.prazoRetorno, localEntrega: req.localEntrega, dataNecessaria: req.dataNecessaria, observacoes: req.justificativa });
    const n = tres(s.numero), data = ddmmaaaa(new Date(agora()));
    const base = { numero: n, obra: req.obra.nome, data, solicitante: req.solicitante, localEntrega: req.localEntrega, dataNecessaria: `Até ${ddmm(req.dataNecessaria)}`, itens: req.itens };
    const [rm, sc] = await Promise.all([pdfRequisicao({ ...base, justificativa: req.justificativa }), pdfSolicitacao({ ...base, prazoRetorno: `Até ${ddmm(req.prazoRetorno)}` })]);
    return [R.textoRequisicaoSalva(n, req.obra),
      { documento: rm, nome: `R.M ${n} - Requisicao interna - Obra ${limpo(req.obra)}.pdf`, legenda: R.LEGENDA_RM, mimetype: 'application/pdf' },
      { documento: sc, nome: `S.C ${n} - Cotacao para fornecedores - Obra ${limpo(req.obra)}.pdf`, legenda: R.LEGENDA_PDF, mimetype: 'application/pdf' }];
  }

  async function responder(contato, texto, { nome } = {}) {
    try {
      const p = pendentes.get(contato);
      if (p && agora() < p.ate) {
        if (p.tipo === 'confirma' && ehSim(texto)) { pendentes.delete(contato); return await salvar(p.req); }
        if (p.tipo === 'confirma' && ehNao(texto)) { pendentes.delete(contato); return [R.REQ_CANCELADA]; }
        if (p.tipo !== 'confirma' && !comando(texto)) {
          const r = await responderPendente(contato, p, texto);
          if (r) return [r];
        }
      }
      pendentes.delete(contato);

      const cmd = comando(texto);
      if (cmd?.nome === 'solicitacao') return await solicitacao(contato, cmd.resto, nome);
      if (cmd?.nome === 'cotacao' || cmd?.nome === 'ordem') return [R.EM_BREVE];
      if (pareceSolicitacao(texto)) return [R.REQ_COMO];
      return [R.MENU];
    } catch (e) {
      // Tabela da Técnica ainda não existe (antes da migração) ou sem permissão.
      if (e.code === '42P01' || e.code === '3F000' || e.code === '42883' || e.code === '42501') { log.warn(`Técnica indisponível: ${e.message}`); return ['Ainda não consigo gravar no sistema da Técnica 🔌\nAvisa o Eric que eu já respondo assim que estiver liberado.']; }
      log.error(`Técnica falhou: ${e.message}`);
      return ['O sistema da Técnica não respondeu agora 😕\nTenta de novo em 1 minuto.'];
    }
  }

  // Esperando "sim"/"não" ou o número da obra? Aí vale mesmo sem dizer "bot".
  const esperando = (contato, texto) => {
    const p = pendentes.get(contato);
    if (!p || agora() >= p.ate) return false;
    if (p.tipo === 'confirma') return ehSim(texto) || ehNao(texto);
    if (p.tipo === 'obra') return Boolean(escolhaNumero(texto, p.itens.length));
    return true; // prazo, local e data: a próxima mensagem é a resposta

  };

  return { responder, esperando };
}
