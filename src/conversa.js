import * as consultasReais from './consultas.js';
import { escolhaNumero, interpretar } from './interprete.js';
import { acharMaterial, comando, ehNao, ehSim, lerRequisicao, pareceSolicitacao } from './requisicao.js';
import { planilhaSolicitacao } from './planilha.js';
import * as R from './respostas.js';
import { log } from './log.js';

const DEZ_MIN = 10 * 60_000;

// Separa um pedido em itens por vírgula, ";", " e " ou " ou ". Vírgula entre números fica ("Fio 2,5mm").
export const dividirPedido = (texto) => String(texto || '').split(/\s+(?:e|ou)\s+|\s*[;]\s*|\s*,(?!\d)\s*/i).map((p) => p.trim()).filter(Boolean);

const ddmmaaaa = (d) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(d);
const nomeArquivo = (obra, d) => `Solicitacao de material - ${obra.nome.replace(/[\\/:*?"<>|]/g, '').slice(0, 60)} - ${ddmmaaaa(d).replace(/\//g, '-')}.xlsx`;

// Texto (digitado ou transcrito, já sem o "bot") → respostas. Uma resposta é texto ou { documento, nome, legenda }.
// Comandos: "solicitação:" (pronto), "cotação:" e "ordem:" (próximas etapas).
export function criarConversa({ consultas = consultasReais, agora = () => Date.now() } = {}) {
  const pendentes = new Map();

  const guardar = (contato, dados) => {
    if (pendentes.size > 100) pendentes.delete(pendentes.keys().next().value);
    pendentes.set(contato, { ...dados, ate: agora() + DEZ_MIN });
  };

  // Solicitação pronta para conferir: lê de volta e espera o "sim". Nada é salvo antes disso.
  function conferir(contato, req, obra) {
    const pronta = { ...req, obra };
    guardar(contato, { tipo: 'confirma', req: pronta });
    return R.textoRequisicao(pronta);
  }

  async function solicitacao(contato, resto, nome) {
    const pedido = lerRequisicao(resto, dividirPedido);
    if (!pedido.partes.length) return [R.REQ_COMO];
    const materiais = await consultas.listarMateriais();
    const itens = pedido.partes.map((p) => {
      const m = acharMaterial(p.texto, materiais);
      return { quantidade: p.quantidade, descricao: m ? m.nome : p.texto, unidade: m && (p.peca || !p.unidade) ? m.unidade : (p.unidade || 'un'), materialId: m?.id ?? null };
    });
    const req = { itens, solicitante: nome || 'WhatsApp' };
    const obras = await consultas.listarObras();
    if (!obras.length) return [R.REQ_SEM_OBRAS];
    let obra = null;
    if (pedido.obraTexto) {
      const r = interpretar(`obra ${pedido.obraTexto}`, obras, []);
      obra = r.obra || (r.candidatas?.length === 1 ? r.candidatas[0] : null);
    } else if (obras.length === 1) obra = obras[0];
    if (obra) return [conferir(contato, req, obra)];
    const lista = obras.slice(0, 9);
    guardar(contato, { tipo: 'obra', itens: lista, req });
    return [R.textoReqObras(lista)];
  }

  async function salvar(req) {
    const s = await consultas.criarSolicitacao({ obraId: req.obra.id, itens: req.itens, solicitante: req.solicitante });
    const d = new Date(agora());
    const documento = planilhaSolicitacao({ obra: req.obra.nome, data: ddmmaaaa(d), solicitante: req.solicitante, itens: req.itens });
    return [R.textoRequisicaoSalva(s, req.obra), { documento, nome: nomeArquivo(req.obra, d), legenda: R.LEGENDA_PLANILHA }];
  }

  async function responder(contato, texto, { nome } = {}) {
    try {
      const p = pendentes.get(contato);
      if (p && agora() < p.ate) {
        if (p.tipo === 'confirma' && ehSim(texto)) { pendentes.delete(contato); return await salvar(p.req); }
        if (p.tipo === 'confirma' && ehNao(texto)) { pendentes.delete(contato); return [R.REQ_CANCELADA]; }
        if (p.tipo === 'obra') {
          const n = escolhaNumero(texto, p.itens.length);
          const obra = n ? p.itens[n - 1] : interpretar(`obra ${texto}`, await consultas.listarObras(), []).obra;
          if (obra) return [conferir(contato, p.req, obra)];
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
    return Boolean(escolhaNumero(texto, p.itens.length));
  };

  return { responder, esperando };
}
