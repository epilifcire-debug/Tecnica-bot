// Dados → texto do WhatsApp. Puro: fácil de testar e de trocar o jeito de falar.
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = (d) => { if (!d) return '—'; const s = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10); return `${s.slice(8, 10)}/${s.slice(5, 7)}`; };
const pct = (v) => `${Math.round(Number(v || 0))}%`;
const STATUS = { orcamento: 'em orçamento', planejamento: 'em planejamento', em_andamento: 'em andamento', pausada: 'pausada', concluida: 'concluída', cancelada: 'cancelada' };
export const numerada = (lista) => lista.map((o, i) => `${i + 1}. ${o.nome}`).join('\n');
const corta = (t, n = 220) => { const s = String(t || '').trim().replace(/\s+/g, ' '); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

export const MENU = 'Oi! Eu entendo estes comandos, sempre começando com *bot*:\n\n🛒 *bot, solicitação:* + o material e a obra\n   ex.: *bot, solicitação: 50 sacos de cimento CP5 e 3 m³ de areia para a obra Jardins*\n📊 *bot, cotação:* + a S.C, o fornecedor e os preços\n   ex.: *bot, cotação: S.C 001, fornecedor Casa do Construtor: cimento 38,90; areia 120; frete 50*\n🧾 *bot, ordem:* + a S.C e o fornecedor (ou *menor preço* / *por item*)\n   ex.: *bot, ordem: S.C 001 menor preço*\n\nPode digitar ou mandar áudio 🎙️';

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

const dmy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
export function textoRequisicao({ obra, itens, solicitante, justificativa, prazoRetorno, localEntrega, dataNecessaria }) {
  return [`🛒 *Solicitação de cotação* · ${obra.nome}`, '',
    ...itens.map((i) => `• ${qtd(i.quantidade)} ${i.unidade} · ${corta(i.descricao, 50)}`), '',
    `Solicitante: ${solicitante}`, ...(justificativa ? [`Aplicação: ${justificativa}`] : []), `Retorno dos fornecedores até: ${dmy(prazoRetorno)}`, `Local de entrega: ${localEntrega}`, `Data necessária: até ${dmy(dataNecessaria)}`, '',
    'Confirma? Responde *sim* pra salvar ou *não* pra cancelar.'].join('\n');
}
export const PERGUNTA_RETORNO = '📅 Até quando os fornecedores devem mandar o preço? (ex.: *29/12*, *amanhã*, *3 dias*)';
export const PERGUNTA_LOCAL = '📍 Qual o local de entrega? (ou responde *obra* pra usar a própria obra)';
export const PERGUNTA_NECESSARIA = '🗓️ Pra quando o material é necessário na obra? (ex.: *05/01*, *7 dias*)';
export const DATA_NAO_ENTENDI = 'Não entendi a data 🤔 Manda no formato *dia/mês*, por exemplo *29/12*, ou *amanhã*, *3 dias*.';
export const textoRequisicaoSalva = (numero, obra) => `✅ Solicitação *${numero}* salva na obra *${obra.nome}* (aba *Compras*).\nSeguem os dois PDFs 👇\n• *R.M ${numero}*: requisição interna da obra, para assinar e arquivar\n• *S.C ${numero}*: solicitação de cotação, para mandar aos fornecedores`;
export const LEGENDA_PDF = 'S.C · Solicitação de cotação para os fornecedores';
export const LEGENDA_RM = 'R.M · Requisição de material interna da obra';
export const REQ_COMO = 'Pra pedir material, começa com o comando *solicitação*:\n*bot, solicitação: 50 sacos de cimento CP5 e 3 m³ de areia para a obra Jardins*';
export const REQ_SEM_OBRAS = 'Ainda não tem nenhuma obra cadastrada na Técnica 🏗️\nCadastre a obra no sistema e aí eu faço a solicitação.';
export const REQ_CANCELADA = 'Beleza, cancelei. Nada foi salvo 👍';
export const textoReqObras = (obras) => `Pra qual obra é essa solicitação?\n\n${numerada(obras)}\n\nResponde com o número 🙂`;

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const n3 = (n) => String(n ?? '').padStart(3, '0');
export const SEM_SC = 'Não achei solicitação aberta pra isso 🤔\nConfere o número da *S.C* ou faz antes a *bot, solicitação:*.';
export const textoQualSC = (lista) => `De qual solicitação?\n\n${numerada(lista)}\n\nResponde com o número 🙂`;
export const COT_COMO = 'Pra registrar a cotação, manda assim:\n*bot, cotação: S.C 001, fornecedor Casa do Construtor: cimento 38,90; areia 120; frete 50; prazo 3 dias; pagamento 28 dias*';
export const COT_SEM_PRECO = 'Não consegui ligar os preços aos itens da solicitação 🤔\nManda o nome do item e o preço, separados por *;* ex.: *cimento 38,90; areia 120*';
export function textoCotacao({ sc, fornecedor, ligados, perdidos, itens, frete, prazo, pagamento, contato }) {
  const faltando = itens.filter((i) => !ligados.some((l) => l.item.id === i.id));
  return [`📊 *Cotação* · S.C ${n3(sc.numero)} · ${sc.obra_nome}`, `Fornecedor: *${fornecedor}*`, '',
    ...ligados.map((l) => `• ${corta(l.item.descricao, 40)}: ${brl(l.valor)}/${l.item.unidade} × ${qtd(l.item.quantidade)} = ${brl(l.valor * Number(l.item.quantidade))}`),
    ...(frete != null ? [`• Frete: ${brl(frete)}`] : []), '',
    ...(prazo ? [`Prazo: ${prazo}`] : []), ...(pagamento ? [`Pagamento: ${pagamento}`] : []), ...(contato ? [`Contato: ${contato}`] : []),
    ...(faltando.length ? [`Não cotou: ${faltando.map((i) => corta(i.descricao, 30)).join(', ')}`] : []),
    ...(perdidos.length ? [`⚠️ Não entendi: ${perdidos.join(', ')}`] : []), '',
    'Confirma? Responde *sim* pra salvar ou *não* pra cancelar.'].join('\n');
}
export const textoCotacaoSalvaUma = (n, f) => `✅ Cotação de *${f}* salva na S.C ${n}.\nManda a do próximo fornecedor que eu monto o comparativo 📊`;
export function textoComparativo(n, comp) {
  return [`✅ Cotação salva. Comparativo da *S.C ${n}* com ${comp.por.length} fornecedores:`, '',
    ...comp.por.map((f) => `• ${f.fornecedor}: *${brl(f.total)}*${f.faltando.length ? ` (não cotou ${f.faltando.length} ${f.faltando.length === 1 ? 'item' : 'itens'})` : ''}`), '',
    comp.menor ? `🏆 Menor total${!comp.menor.faltando.length && comp.por.some((f) => f.faltando.length) ? ' entre quem cotou tudo' : ''}: *${comp.menor.fornecedor}*` : '', '',
    `Pra gerar a ordem: *bot, ordem: S.C ${n} menor preço* (ou o nome do fornecedor, ou *por item*).`].filter((l, i, a) => l || a[i - 1]).join('\n');
}
export const LEGENDA_COT = 'COT · Comparativo de cotações (★ = melhor preço do item)';
export const textoSemCotacao = (n) => `A S.C ${n} ainda não tem cotação 📊\nRegistra antes com *bot, cotação: S.C ${n}, fornecedor ...*`;
export const textoQualFornecedor = (comp) => `Pra qual fornecedor é a ordem?\n\n${comp.por.map((f, i) => `${i + 1}. ${f.fornecedor} · ${brl(f.total)}${f.faltando.length ? ' (incompleta)' : ''}`).join('\n')}\n\nResponde com o número, ou *menor preço*, ou *por item* (cada item com quem cobrou menos).`;
export const textoFornecedorNaoAchado = (f, comp) => `Não achei a cotação de *${f}* 🤔\nCotações dessa S.C: ${comp.por.map((x) => x.fornecedor).join(', ')}.`;
export function textoOrdens({ sc, ocs }) {
  const l = [`🧾 *Ordem de compra* · S.C ${n3(sc.numero)} · ${sc.obra_nome}`, `(vai como *minuta*; quem emite é o admin no sistema)`];
  for (const o of ocs) {
    const total = o.itens.filter((i) => !i.aCotar).reduce((s, i) => s + i.valor * Number(i.quantidade), 0);
    l.push('', `*${o.f.fornecedor}*`, ...o.itens.map((i) => `• ${qtd(i.quantidade)} ${i.unidade} · ${corta(i.descricao, 36)}: ${i.aCotar ? 'A COTAR' : brl(i.valor * Number(i.quantidade))}`), `Total: *${brl(total)}*`);
  }
  l.push('', `Confirma? Responde *sim* pra criar ${ocs.length > 1 ? `as ${ocs.length} ordens` : 'a ordem'} ou *não* pra cancelar.`);
  return l.join('\n');
}
export const textoOrdensSalvas = (lista, obra) => `✅ ${lista.length > 1 ? 'Ordens criadas' : 'Ordem criada'} na obra *${obra}*, como minuta:\n${lista.map((x) => `• *OC ${x.numero}* · ${x.fornecedor}`).join('\n')}\nUm admin aprova e emite na aba *Compras*. Segue o PDF 👇`;
export const LEGENDA_OC = 'OC · Ordem de compra (minuta)';
