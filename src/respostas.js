// Dados → texto do WhatsApp. Puro: fácil de testar e de trocar o jeito de falar.
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = (d) => { if (!d) return '—'; const s = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10); return `${s.slice(8, 10)}/${s.slice(5, 7)}`; };
const pct = (v) => `${Math.round(Number(v || 0))}%`;
const STATUS = { orcamento: 'em orçamento', planejamento: 'em planejamento', em_andamento: 'em andamento', pausada: 'pausada', concluida: 'concluída', cancelada: 'cancelada' };
export const numerada = (lista) => lista.map((o, i) => `${i + 1}. ${o.nome}`).join('\n');
const corta = (t, n = 220) => { const s = String(t || '').trim().replace(/\s+/g, ' '); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

export const MENU = 'Me chame começando com *bot*, por exemplo: *bot, tem cimento e areia?*\n\nPosso te ajudar com:\n\n📊 *resumo* · obras e caixa do mês\n🏗️ *obra <nome>* · andamento e último diário\n📅 *contas* · o que vence na semana\n📦 *estoque* · o que está acabando, ou *estoque de* + nome do material\n🧾 *materiais da obra <nome>* · o que saiu e o que foi comprado\n🛒 *preciso de* + itens · requisição de compra (eu leio de volta antes de salvar)\n\nPode digitar ou mandar áudio 🎙️';

export function textoResumo(r) {
  const linhas = [
    `📊 *Resumo da Técnica* · ${ddmm(r.hoje)}`,
    '',
    `🏗️ Obras em andamento: *${r.obras_andamento ?? 0}*`,
    `⚠️ Atrasadas: *${r.obras_atrasadas ?? 0}*`,
    '',
    '💰 *Este mês até hoje*',
    `Entrou: ${moeda(r.recebido)}`,
    `Saiu: ${moeda(r.gastos)}`,
    `Saldo: *${moeda(r.saldo)}*`,
    '',
    `📥 A receber: ${moeda(r.a_receber)}${Number(r.receber_vencido) > 0 ? ` (${moeda(r.receber_vencido)} vencido)` : ''}`,
    `📤 A pagar: ${moeda(r.a_pagar)}`,
    `📝 Tarefas vencidas: ${r.tarefas_vencidas ?? 0} · Orçamentos aguardando: ${r.orcamentos_pendentes ?? 0}`,
  ];
  return linhas.join('\n');
}

export function textoObra(o) {
  const l = [`🏗️ *${o.nome}* · ${STATUS[o.status] || o.status}`, `Andamento: *${pct(o.progresso)}*${o.previsao_termino ? ` · previsão ${ddmm(o.previsao_termino)}` : ''}`];
  if (o.etapa) l.push(`Etapa atual: ${o.etapa.nome} (${pct(o.etapa.percentual)})`);
  if (o.rdo) {
    l.push('', `📋 Último diário (${ddmm(o.rdo.data)})`);
    if (o.rdo.efetivo_total != null) l.push(`Equipe: ${o.rdo.efetivo_total} ${o.rdo.efetivo_total === 1 ? 'pessoa' : 'pessoas'}`);
    else if (o.rdo.equipe) l.push(`Equipe: ${corta(o.rdo.equipe, 120)}`);
    if (o.rdo.servicos_executados) l.push(`Serviços: ${corta(o.rdo.servicos_executados)}`);
    if (o.rdo.ocorrencias) l.push(`Ocorrência: ${corta(o.rdo.ocorrencias, 160)}`);
  } else {
    l.push('', '📋 Ainda não tem diário de obra lançado.');
  }
  l.push('', o.tarefasAbertas ? `✅ ${o.tarefasAbertas} ${o.tarefasAbertas === 1 ? 'tarefa aberta' : 'tarefas abertas'}` : '✅ Nenhuma tarefa aberta');
  return l.join('\n');
}

export function textoCandidatas(lista) {
  if (!lista.length) return 'Não achei essa obra 🤔\nMe manda o nome dela como está no sistema, por exemplo: *obra Jardins*.';
  return `Achei ${lista.length} obras com esse nome. Qual delas?\n\n${numerada(lista)}\n\nResponde com o número 🙂`;
}

export function textoContas({ hoje, ate, itens }) {
  if (!itens.length) return `📅 Nenhuma conta pendente até ${ddmm(ate)} 👍`;
  const vencidas = itens.filter((i) => ddmm(i.vencimento) && String(i.vencimento instanceof Date ? i.vencimento.toISOString() : i.vencimento).slice(0, 10) < hoje);
  const resto = itens.filter((i) => !vencidas.includes(i));
  const linha = (i) => `• ${corta(i.descricao, 60)}${i.obra ? ` · ${corta(i.obra, 30)}` : ''} · ${moeda(i.valor)} · ${ddmm(i.vencimento)}`;
  const bloco = (titulo, lista) => (lista.length ? [titulo, ...lista.slice(0, 8).map(linha), ...(lista.length > 8 ? [`… e mais ${lista.length - 8}`] : []), ''] : []);
  const soma = (tipo) => itens.filter((i) => i.tipo === tipo).reduce((s, i) => s + Number(i.valor), 0);
  return [
    `📅 *Contas até ${ddmm(ate)}*`, '',
    ...bloco('🔴 Vencidas', vencidas),
    ...bloco('📤 A pagar', resto.filter((i) => i.tipo === 'despesa')),
    ...bloco('📥 A receber', resto.filter((i) => i.tipo === 'receita')),
    `Total a pagar: *${moeda(soma('despesa'))}* · a receber: *${moeda(soma('receita'))}*`,
  ].join('\n');
}

const qtd = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

export function textoEstoque({ itens, total }) {
  if (!total) return '📦 Ainda não tem material cadastrado no estoque.';
  if (!itens.length) return `📦 Estoque em dia: nenhum dos ${total} materiais está abaixo do mínimo 👍`;
  return [`📦 *Estoque baixo* · ${itens.length} de ${total} materiais`, '',
    ...itens.slice(0, 15).map((i) => `• ${corta(i.nome, 50)}: ${qtd(i.estoque_atual)} ${i.unidade} (mín. ${qtd(i.estoque_minimo)})`),
    ...(itens.length > 15 ? [`… e mais ${itens.length - 15}`] : []),
    '', 'Para ver um item, manda *bot, estoque de* e o nome do material.'].join('\n');
}

export function textoMaterial(m) {
  const alerta = Number(m.estoque_minimo) > 0 && Number(m.estoque_atual) <= Number(m.estoque_minimo) ? ' ⚠️ abaixo do mínimo' : '';
  const l = [`📦 *${m.nome}*${m.categoria ? ` · ${m.categoria}` : ''}`, `Em estoque: *${qtd(m.estoque_atual)} ${m.unidade}*${alerta}`];
  if (Number(m.estoque_minimo) > 0) l.push(`Mínimo: ${qtd(m.estoque_minimo)} ${m.unidade}`);
  if (m.custo_unitario != null) l.push(`Custo: ${moeda(m.custo_unitario)} por ${m.unidade}`);
  if (m.saidas?.length) {
    l.push('', '🚚 Últimas saídas');
    for (const s of m.saidas) l.push(`• ${qtd(s.quantidade)} ${m.unidade} · ${s.obra ? corta(s.obra, 30) : 'sem obra'} · ${ddmm(s.created_at)}`);
  }
  return l.join('\n');
}

export function textoMateriaisCandidatos(lista) {
  return `Achei ${lista.length} materiais parecidos. De qual você quer saber?\n\n${numerada(lista)}\n\nResponde com o número 🙂`;
}

export function textoMateriaisObra(o) {
  const l = [`🏗️ *${o.nome}* · materiais`];
  l.push('', '🚚 Saiu do estoque para a obra (30 dias)');
  if (o.saidas.length) for (const s of o.saidas) l.push(`• ${corta(s.nome, 45)}: ${qtd(s.quantidade)} ${s.unidade}`);
  else l.push('Nada lançado nos últimos 30 dias.');
  l.push('', '🧾 Últimas compras (ordens de compra)');
  if (o.compras.length) {
    for (const c of o.compras) l.push(`• ${corta(c.descricao, 45)}: ${qtd(c.quantidade)} ${c.unidade} · ${c.numero ? `OC ${String(c.numero).padStart(3, '0')}/${c.ano} · ` : ''}${ddmm(c.data_emissao)}`);
  } else l.push('Nenhuma ordem de compra lançada.');
  return l.join('\n');
}

export function textoRequisicao({ obra, itens, solicitante }) {
  return [`🧾 *Requisição de compra* · ${obra.nome}`, '',
    ...itens.map((i) => `• ${qtd(i.quantidade)} ${i.unidade} · ${corta(i.descricao, 50)}`), '',
    `Pedido por: ${solicitante}`, '', 'Confirma? Responde *sim* pra salvar ou *não* pra cancelar.'].join('\n');
}
export const textoRequisicaoSalva = (oc, obra) => `✅ Requisição salva na obra *${obra.nome}* como pedido de compra${oc.numero ? ` nº ${String(oc.numero).padStart(3, '0')}/${oc.ano}` : ''}, em rascunho.\nFalta escolher o fornecedor e emitir na aba *Compras* da obra.`;
export const REQ_COMO = 'Pra fazer uma requisição, manda assim:\n*bot, requisição: 10 sacos de cimento e 2 m³ de areia fina para a obra Jardins*';
export const REQ_SEM_OBRA = 'Pra qual obra é essa requisição? Manda de novo terminando com *para a obra* e o nome dela.';
export const REQ_SEM_OBRAS = 'Ainda não tem nenhuma obra cadastrada na Técnica 🏗️\nCadastre a obra no sistema e aí eu faço a requisição.';
export const REQ_CANCELADA = 'Beleza, cancelei. Nada foi salvo 👍';
export const textoReqObras = (obras) => `Pra qual obra é essa requisição?\n\n${numerada(obras)}\n\nResponde com o número 🙂`;
