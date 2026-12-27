import * as consultasReais from './consultas.js';
import { escolhaNumero, interpretar } from './interprete.js';
import * as R from './respostas.js';
import { log } from './log.js';

const DEZ_MIN = 10 * 60_000;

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

  async function responder(contato, texto) {
    try {
      const pendente = escolhas.get(contato);
      if (pendente && agora() < pendente.ate) {
        const n = escolhaNumero(texto, pendente.itens.length);
        if (n) { escolhas.delete(contato); return [await porAssunto(pendente.assunto, pendente.itens[n - 1])]; }
      }
      escolhas.delete(contato);

      const [obras, materiais] = await Promise.all([consultas.listarObras(), consultas.listarMateriais()]);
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

  return { responder };
}
