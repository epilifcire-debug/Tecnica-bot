import * as consultasReais from './consultas.js';
import { escolhaNumero, interpretar } from './interprete.js';
import { acharMaterial, ehNao, ehSim, lerRequisicao } from './requisicao.js';
import * as R from './respostas.js';
import { log } from './log.js';

const DEZ_MIN = 10 * 60_000;

// Separa um pedido em itens por vírgula, ";", " e " ou " ou ". Vírgula entre números fica ("Fio 2,5mm").
export const dividirPedido = (texto) => String(texto || '').split(/\s+(?:e|ou)\s+|\s*[;]\s*|\s*,(?!\d)\s*/i).map((p) => p.trim()).filter(Boolean);

// Texto do dono (digitado ou transcrito) → respostas. Guarda por 10 min a lista numerada que o bot mandou.
export function criarConversa({ consultas = consultasReais, agora = () => Date.now() } = {}) {
  const escolhas = new Map();

  async function porAssunto(assunto, alvo) {
    if (assunto === 'obra') {
      const o = await consultas.obra(alvo.id);
      return o ? R.textoObra(o) : R.textoCandidatas([]);
    }
    if (assunto === 'materiais_obra') {
      const o = await consultas.materiaisDaObra(alvo.id);
      return o ? R.textoMateriaisObra(o) : R.textoCandidatas([]);
    }
    if (assunto === 'material') {
      const m = await consultas.material(alvo.id);
      return m ? R.textoMaterial(m) : R.textoEstoque(await consultas.estoqueBaixo());
    }
    return R.MENU;
  }

  function perguntar(contato, itens, resto = []) {
    if (escolhas.size > 100) escolhas.delete(escolhas.keys().next().value);
    escolhas.set(contato, { assunto: 'material', itens, resto, ate: agora() + DEZ_MIN });
    return R.textoMateriaisCandidatos(itens);
  }

  // "tem cimento e areia fina?" → uma resposta por material. Só entra quando 2+ pedaços são materiais.
  async function variosMateriais(contato, texto, obras, materiais) {
    const partes = dividirPedido(texto);
    if (partes.length < 2) return null;
    const achados = partes.map((p) => interpretar(p, obras, materiais))
      .filter((r) => r.assunto === 'material' && (r.material || r.candidatas?.length > 1));
    if (achados.length < 2) return null;
    const saida = [], listas = [], vistos = new Set();
    for (const r of achados) {
      if (r.material) { if (!vistos.has(r.material.id)) { vistos.add(r.material.id); saida.push(await porAssunto('material', r.material)); } }
      else listas.push(r.candidatas);
    }
    if (listas.length) saida.push(perguntar(contato, listas[0], listas.slice(1)));
    return saida;
  }

  const guardar = (contato, dados) => {
    if (escolhas.size > 100) escolhas.delete(escolhas.keys().next().value);
    escolhas.set(contato, { ...dados, ate: agora() + DEZ_MIN });
  };

  // Requisição pronta para conferir: lê de volta e espera o "sim". Nada é salvo antes disso.
  function conferir(contato, req, obra) {
    const pronta = { ...req, obra };
    guardar(contato, { assunto: 'req_confirma', itens: [], req: pronta });
    return R.textoRequisicao(pronta);
  }

  async function requisicao(contato, pedido, nome) {
    if (!pedido.partes.length) return [R.REQ_COMO];
    const materiais = await consultas.listarMateriais();
    const itens = pedido.partes.map((p) => {
      const m = acharMaterial(p.texto, materiais);
      return { quantidade: p.quantidade, descricao: m ? m.nome : p.texto, unidade: m && (p.peca || !p.unidade) ? m.unidade : (p.unidade || 'un') };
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
    guardar(contato, { assunto: 'req_obra', itens: lista, req });
    return [R.textoReqObras(lista)];
  }

  async function responder(contato, texto, { nome } = {}) {
    try {
      const pendente = escolhas.get(contato);
      if (pendente && agora() < pendente.ate && pendente.assunto === 'req_confirma') {
        if (ehSim(texto)) {
          escolhas.delete(contato);
          const oc = await consultas.criarRequisicao({ obraId: pendente.req.obra.id, itens: pendente.req.itens, solicitante: pendente.req.solicitante });
          return [R.textoRequisicaoSalva(oc, pendente.req.obra)];
        }
        if (ehNao(texto)) { escolhas.delete(contato); return [R.REQ_CANCELADA]; }
      }
      if (pendente && agora() < pendente.ate && pendente.assunto === 'req_obra') {
        const n = escolhaNumero(texto, pendente.itens.length);
        const r = n ? null : interpretar(`obra ${texto}`, await consultas.listarObras(), []);
        const obra = n ? pendente.itens[n - 1] : r?.obra;
        if (obra) return [conferir(contato, pendente.req, obra)];
      }
      if (pendente && agora() < pendente.ate && pendente.assunto !== 'req_confirma' && pendente.assunto !== 'req_obra') {
        const n = escolhaNumero(texto, pendente.itens.length);
        if (n) {
          escolhas.delete(contato);
          const saida = [await porAssunto(pendente.assunto, pendente.itens[n - 1])];
          // Pergunta com vários itens: depois de escolher um, vem a lista do próximo.
          if (pendente.resto?.length) saida.push(perguntar(contato, pendente.resto[0], pendente.resto.slice(1)));
          return saida;
        }
      }
      escolhas.delete(contato);

      const [obras, materiais] = await Promise.all([consultas.listarObras(), consultas.listarMateriais()]);
      const pedido = lerRequisicao(texto, dividirPedido);
      if (pedido) return await requisicao(contato, pedido, nome);
      const varios = await variosMateriais(contato, texto, obras, materiais);
      if (varios) return varios;
      const r = interpretar(texto, obras, materiais);
      if (r.candidatas?.length > 1) {
        if (escolhas.size > 100) escolhas.delete(escolhas.keys().next().value);
        escolhas.set(contato, { assunto: r.assunto, itens: r.candidatas, ate: agora() + DEZ_MIN });
        return [r.assunto === 'material' ? R.textoMateriaisCandidatos(r.candidatas) : R.textoCandidatas(r.candidatas)];
      }
      const alvo = r.obra || r.material || r.candidatas?.[0];
      if (r.assunto === 'resumo') return [R.textoResumo(await consultas.resumo())];
      if (r.assunto === 'contas') return [R.textoContas(await consultas.contas())];
      if (r.assunto === 'estoque') return [R.textoEstoque(await consultas.estoqueBaixo())];
      if (['obra', 'materiais_obra', 'material'].includes(r.assunto)) return [alvo ? await porAssunto(r.assunto, alvo) : R.textoCandidatas([])];
      return [R.MENU];
    } catch (e) {
      // Tabela da Técnica ainda não existe (antes da migração) ou sem permissão.
      if (e.code === '42P01' || e.code === '3F000' || e.code === '42883') { log.warn(`Técnica indisponível: ${e.message}`); return ['Ainda não estou ligado ao sistema da Técnica 🔌\nAssim que o banco estiver pronto eu já respondo.']; }
      log.error(`Consulta da Técnica falhou: ${e.message}`);
      return ['O sistema da Técnica não respondeu agora 😕\nTenta de novo em 1 minuto.'];
    }
  }

  // Tem lista numerada esperando resposta? Aí "2" vale mesmo sem dizer "bot".
  const esperando = (contato, texto) => {
    const p = escolhas.get(contato);
    if (!p || agora() >= p.ate) return false;
    if (p.assunto === 'req_confirma') return ehSim(texto) || ehNao(texto);
    return Boolean(escolhaNumero(texto, p.itens.length));
  };

  return { responder, esperando };
}
