import * as consultasReais from './consultas.js';
import { escolhaNumero, interpretar } from './interprete.js';
import { acharMaterial, acharObra, comando, lerEntrega, ddmm, ehNao, ehSim, lerData, lerRequisicao, pareceSolicitacao } from './requisicao.js';
import { pdfComparativo, pdfOrdem, pdfRequisicao, pdfSolicitacao } from './pdf.js';
import { comparar, lerCotacao, lerOrdem, ligarPrecos, mesmoFornecedor, numeroSC } from './cotacao.js';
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

  // ---- Escolher a S.C (cotação e ordem): pelo número, pela obra ou da lista das abertas.
  async function comSC(contato, texto, cont) {
    const todas = await consultas.solicitacoesAbertas();
    if (!todas.length) return [R.SEM_SC];
    const n = numeroSC(texto);
    const obras = [...new Map(todas.map((s) => [s.obra_id, { id: s.obra_id, nome: s.obra_nome }])).values()];
    // A obra vem antes do "fornecedor ..." (o nome do fornecedor pode parecer nome de obra, ex.: "Depósito Coroa").
    const corte = String(texto).search(/\bfornecedor/i);
    const cabeca = corte >= 0 ? texto.slice(0, corte) : texto, cauda = corte >= 0 ? texto.slice(corte) : '';
    const achouCab = acharObra(cabeca, obras);
    const achou = { obras: achouCab.obras, resto: `${achouCab.resto} ${cauda}`.trim() };
    let lista = todas;
    if (achou.obras.length) lista = lista.filter((s) => achou.obras.some((o) => o.id === s.obra_id));
    if (n) lista = lista.filter((s) => s.numero === n);
    if (lista.length === 1) return cont(lista[0], achou.resto);
    if (!lista.length) return [R.SEM_SC];
    const itens = lista.slice(0, 9).map((s) => ({ ...s, nome: `S.C ${tres(s.numero)} · ${s.obra_nome}` }));
    guardar(contato, { tipo: 'sc', itens, cont: (sc) => cont(sc, achou.resto) });
    return [R.textoQualSC(itens)];
  }

  async function cotacao(contato, resto) {
    return comSC(contato, resto, async (sc, texto) => {
      const c = lerCotacao(texto, dividirPedido);
      if (!c.fornecedor) return [R.COT_COMO];
      const itens = await consultas.itensDaSolicitacao(sc.id);
      const { ligados, perdidos } = ligarPrecos(c.precos, itens);
      if (!ligados.length) return [R.COT_SEM_PRECO];
      const dados = { ...c, sc, itens, ligados, perdidos };
      guardar(contato, { tipo: 'confirma', fazer: () => salvarCotacao(dados) });
      return [R.textoCotacao(dados)];
    });
  }

  async function salvarCotacao(d) {
    await consultas.salvarCotacao({ solicitacaoId: d.sc.id, fornecedor: d.fornecedor, contato: d.contato, frete: d.frete, prazo: d.prazo, pagamento: d.pagamento,
      precos: d.ligados.map((l) => ({ itemId: l.item.id, valor: l.valor })) });
    const cots = await consultas.cotacoesDaSolicitacao(d.sc.id);
    if (cots.length < 2) return [R.textoCotacaoSalvaUma(tres(d.sc.numero), d.fornecedor)];
    const comp = comparar(d.itens, cots);
    const n = tres(d.sc.numero);
    const documento = await pdfComparativo({ numero: n, obra: d.sc.obra_nome, data: ddmmaaaa(new Date(agora())), comp, itens: d.itens });
    return [R.textoComparativo(n, comp), { documento, nome: `COT ${n} - Comparativo de cotacoes - Obra ${limpo({ nome: d.sc.obra_nome })}.pdf`, legenda: R.LEGENDA_COT, mimetype: 'application/pdf' }];
  }

  async function ordem(contato, resto, nome) {
    return comSC(contato, resto, async (sc, texto) => {
      const cots = await consultas.cotacoesDaSolicitacao(sc.id);
      if (!cots.length) return [R.textoSemCotacao(tres(sc.numero))];
      const itens = await consultas.itensDaSolicitacao(sc.id);
      const comp = comparar(itens, cots);
      const pedido = lerOrdem(texto);
      if (!pedido.modo && cots.length === 1) { pedido.modo = 'fornecedor'; pedido.fornecedor = cots[0].fornecedor; }
      if (!pedido.modo) {
        guardar(contato, { tipo: 'escolha_oc', itens: comp.por, sc, comp, itensSc: itens, nome });
        return [R.textoQualFornecedor(comp)];
      }
      return montarOrdens(contato, { sc, comp, itens, pedido, nome });
    });
  }

  function montarOrdens(contato, { sc, comp, itens, pedido, nome }) {
    let ocs;
    if (pedido.modo === 'item') {
      // Cada item com quem deu o melhor preço; o que ninguém cotou vai "a cotar" na OC do menor total.
      const grupos = new Map();
      for (const i of itens) {
        const m = comp.melhor.get(i.id);
        const f = m ? comp.por.find((x) => x.fornecedor === m.fornecedor) : comp.menor;
        if (!grupos.has(f.fornecedor)) grupos.set(f.fornecedor, { f, itens: [] });
        grupos.get(f.fornecedor).itens.push({ ...i, valor: m?.valor ?? 0, aCotar: !m });
      }
      ocs = [...grupos.values()];
    } else {
      const f = pedido.modo === 'menor' ? comp.menor : comp.por.find((x) => mesmoFornecedor(pedido.fornecedor, x.fornecedor));
      if (!f) return [R.textoFornecedorNaoAchado(pedido.fornecedor, comp)];
      ocs = [{ f, itens: itens.map((i) => ({ ...i, valor: f.preco.get(i.id) ?? 0, aCotar: !f.preco.has(i.id) })) }];
    }
    for (const o of ocs) if (o.f.frete > 0) o.itens.push({ descricao: 'Frete', unidade: 'vb', quantidade: 1, valor: o.f.frete, aCotar: false });
    const dados = { sc, ocs, solicitante: nome || 'WhatsApp' };
    guardar(contato, { tipo: 'confirma', fazer: () => salvarOrdens(dados) });
    return [R.textoOrdens(dados)];
  }

  async function salvarOrdens({ sc, ocs, solicitante }) {
    const saida = [];
    const data = ddmmaaaa(new Date(agora()));
    for (const o of ocs) {
      const itens = o.itens.map((i) => ({ descricao: i.descricao, unidade: i.unidade, quantidade: Number(i.quantidade), valor: i.valor, aCotar: i.aCotar }));
      const oc = await consultas.criarOrdem({ sol: sc, fornecedor: o.f.fornecedor, contato: o.f.contato, prazo: o.f.prazo_entrega, pagamento: o.f.condicao_pagamento, solicitante, itens });
      const referencia = `cotação da S.C ${tres(sc.numero)}`;
      const documento = await pdfOrdem({ oc, obra: sc.obra_nome, data, fornecedor: o.f.fornecedor, contato: o.f.contato, solicitante, localEntrega: sc.local_entrega,
        prazo: o.f.prazo_entrega, pagamento: o.f.condicao_pagamento, referencia, itens });
      const num = `OC ${tres(oc.numero)}-${oc.ano}`;
      saida.push({ oc, f: o.f, arquivo: { documento, nome: `${num} - Minuta - ${limpo({ nome: o.f.fornecedor })} - Obra ${limpo({ nome: sc.obra_nome })}.pdf`, legenda: R.LEGENDA_OC, mimetype: 'application/pdf' } });
    }
    return [R.textoOrdensSalvas(saida.map((x) => ({ numero: `${tres(x.oc.numero)}/${x.oc.ano}`, fornecedor: x.f.fornecedor })), sc.obra_nome), ...saida.map((x) => x.arquivo)];
  }

  async function responder(contato, texto, { nome } = {}) {
    try {
      const p = pendentes.get(contato);
      if (p && agora() < p.ate) {
        if (p.tipo === 'confirma' && ehSim(texto)) { pendentes.delete(contato); return p.fazer ? await p.fazer() : await salvar(p.req); }
        if (p.tipo === 'sc' && !comando(texto)) {
          const n = escolhaNumero(texto, p.itens.length);
          if (n) { pendentes.delete(contato); return await p.cont(p.itens[n - 1]); }
        }
        if (p.tipo === 'escolha_oc' && !comando(texto)) {
          const n = escolhaNumero(texto, p.itens.length);
          const ped = lerOrdem(texto);
          const pedido = n ? { modo: 'fornecedor', fornecedor: p.itens[n - 1].fornecedor } : ped.modo ? ped : null;
          if (pedido) { pendentes.delete(contato); return montarOrdens(contato, { sc: p.sc, comp: p.comp, itens: p.itensSc, pedido, nome: p.nome }); }
        }
        if (p.tipo === 'confirma' && ehNao(texto)) { pendentes.delete(contato); return [R.REQ_CANCELADA]; }
        if (['obra', 'retorno', 'local', 'necessaria'].includes(p.tipo) && !comando(texto)) {
          const r = await responderPendente(contato, p, texto);
          if (r) return [r];
        }
      }
      pendentes.delete(contato);

      const cmd = comando(texto);
      if (cmd?.nome === 'solicitacao') return await solicitacao(contato, cmd.resto, nome);
      if (cmd?.nome === 'cotacao') return await cotacao(contato, cmd.resto);
      if (cmd?.nome === 'ordem') return await ordem(contato, cmd.resto, nome);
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
    if (p.tipo === 'obra' || p.tipo === 'sc') return Boolean(escolhaNumero(texto, p.itens.length));
    if (p.tipo === 'escolha_oc') return Boolean(escolhaNumero(texto, p.itens.length) || lerOrdem(texto).modo);
    return true; // prazo, local e data: a próxima mensagem é a resposta

  };

  return { responder, esperando };
}
