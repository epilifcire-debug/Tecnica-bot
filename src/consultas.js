import { config } from './config.js';
import { db, q } from './db.js';

// Leitura no schema da Técnica. A única escrita é a requisição de compra (rascunho de OC), liberada só para isso.
const T = () => config.banco.tecnica;

// "Hoje" no fuso de Aracaju, como AAAA-MM-DD.
export function dia(agora = new Date(), somarDias = 0, fuso = config.fusoHorario) {
  const d = new Date(agora.getTime() + somarDias * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

let cacheObras = null;
export async function listarObras() {
  if (cacheObras && Date.now() - cacheObras.em < 60_000) return cacheObras.lista;
  const { rows } = await q(`SELECT id, nome, status FROM ${T()}.obras WHERE status <> 'cancelada'`);
  cacheObras = { em: Date.now(), lista: rows };
  return rows;
}

// Mesma função e mesma fórmula do Dashboard do app.
export async function resumo(agora = new Date()) {
  const hoje = dia(agora);
  const { rows } = await q(`SELECT ${T()}.dashboard_resumo($1::date, $2::date) AS r`, [`${hoje.slice(0, 8)}01`, hoje]);
  return { hoje, ...rows[0].r };
}

export async function obra(id) {
  const [o, etapa, rdo, tarefas] = await Promise.all([
    q(`SELECT nome, status, progresso, previsao_termino FROM ${T()}.obras WHERE id = $1`, [id]),
    q(`SELECT nome, percentual FROM ${T()}.obra_etapas WHERE obra_id = $1 AND status <> 'concluida' ORDER BY ordem, inicio_previsto NULLS LAST LIMIT 1`, [id]),
    q(`SELECT data, efetivo_total, equipe, servicos_executados, ocorrencias FROM ${T()}.rdos WHERE obra_id = $1 ORDER BY data DESC LIMIT 1`, [id]),
    q(`SELECT count(*)::int AS n FROM ${T()}.tarefas WHERE obra_id = $1 AND status IN ('pendente','em_andamento')`, [id]),
  ]);
  if (!o.rows[0]) return null;
  return { ...o.rows[0], etapa: etapa.rows[0] || null, rdo: rdo.rows[0] || null, tarefasAbertas: tarefas.rows[0].n };
}

// Contas pendentes vencidas e dos próximos 7 dias.
export async function contas(agora = new Date()) {
  const hoje = dia(agora); const ate = dia(agora, 7);
  const { rows } = await q(
    `SELECT l.tipo, l.descricao, l.valor, l.vencimento, o.nome AS obra
       FROM ${T()}.lancamentos l LEFT JOIN ${T()}.obras o ON o.id = l.obra_id
      WHERE l.status = 'pendente' AND l.vencimento <= $1::date
      ORDER BY l.vencimento, l.valor DESC`,
    [ate],
  );
  return { hoje, ate, itens: rows };
}

let cacheMateriais = null;
export async function listarMateriais() {
  if (cacheMateriais && Date.now() - cacheMateriais.em < 60_000) return cacheMateriais.lista;
  const { rows } = await q(`SELECT id, nome FROM ${T()}.materiais WHERE ativo`);
  cacheMateriais = { em: Date.now(), lista: rows };
  return rows;
}

// Materiais ativos no mínimo ou abaixo dele.
export async function estoqueBaixo() {
  const [baixo, total] = await Promise.all([
    q(`SELECT nome, unidade, estoque_atual, estoque_minimo FROM ${T()}.materiais
        WHERE ativo AND estoque_minimo > 0 AND estoque_atual <= estoque_minimo ORDER BY (estoque_atual / estoque_minimo), nome LIMIT 30`),
    q(`SELECT count(*)::int AS n FROM ${T()}.materiais WHERE ativo`),
  ]);
  return { itens: baixo.rows, total: total.rows[0].n };
}

// Um material: saldo, mínimo, custo e as últimas saídas para obra.
export async function material(id) {
  const [m, saidas] = await Promise.all([
    q(`SELECT nome, unidade, categoria, estoque_atual, estoque_minimo, custo_unitario FROM ${T()}.materiais WHERE id = $1`, [id]),
    q(`SELECT mv.quantidade, mv.created_at, o.nome AS obra FROM ${T()}.material_movimentos mv LEFT JOIN ${T()}.obras o ON o.id = mv.obra_id
        WHERE mv.material_id = $1 AND mv.tipo = 'saida' ORDER BY mv.created_at DESC LIMIT 3`, [id]),
  ]);
  return m.rows[0] ? { ...m.rows[0], saidas: saidas.rows } : null;
}

// Material que foi para a obra nos últimos 30 dias e as últimas compras (ordens de compra) dela.
export async function materiaisDaObra(id) {
  const [o, saidas, compras] = await Promise.all([
    q(`SELECT nome FROM ${T()}.obras WHERE id = $1`, [id]),
    q(`SELECT m.nome, m.unidade, sum(mv.quantidade) AS quantidade FROM ${T()}.material_movimentos mv JOIN ${T()}.materiais m ON m.id = mv.material_id
        WHERE mv.obra_id = $1 AND mv.tipo = 'saida' AND mv.created_at >= now() - interval '30 days'
        GROUP BY m.nome, m.unidade ORDER BY sum(mv.quantidade * coalesce(mv.custo_unitario, m.custo_unitario, 0)) DESC, m.nome LIMIT 10`, [id]),
    q(`SELECT i.descricao, i.quantidade, i.unidade, oc.data_emissao, oc.numero, oc.ano, oc.fornecedor_nome FROM ${T()}.oc_itens i JOIN ${T()}.ordens_compra oc ON oc.id = i.oc_id
        WHERE oc.obra_id = $1 AND oc.situacao <> 'cancelada' ORDER BY oc.data_emissao DESC, i.ordem LIMIT 6`, [id]),
  ]);
  return o.rows[0] ? { nome: o.rows[0].nome, saidas: saidas.rows, compras: compras.rows } : null;
}

// Requisição de compra pelo WhatsApp = OC em rascunho, fornecedor a definir. O engenheiro completa na aba Compras.
export async function criarRequisicao({ obraId, itens, solicitante }) {
  const c = await db().connect();
  try {
    await c.query('BEGIN');
    const objeto = itens.map((i) => i.descricao).join('; ').slice(0, 300);
    // created_by vai nulo de propósito: o bot não tem login na Técnica.
    const { rows: [oc] } = await c.query(
      `INSERT INTO ${T()}.ordens_compra (obra_id, situacao, fornecedor_nome, objeto, solicitante, observacoes, created_by)
       VALUES ($1, 'rascunho', 'A definir', $2, $3, 'Requisição feita pelo WhatsApp (bot)', NULL) RETURNING id, numero, ano`,
      [obraId, objeto, String(solicitante || 'WhatsApp').slice(0, 80)]);
    for (const [ordem, i] of itens.entries()) {
      await c.query(`INSERT INTO ${T()}.oc_itens (oc_id, ordem, descricao, unidade, quantidade) VALUES ($1, $2, $3, $4, $5)`,
        [oc.id, ordem + 1, i.descricao.slice(0, 200), i.unidade, i.quantidade]);
    }
    await c.query('COMMIT');
    return oc;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}
