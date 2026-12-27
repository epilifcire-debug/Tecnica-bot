import { normalizar } from './texto.js';

// Assuntos da v1. Para pôr a agenda depois: acrescentar uma linha aqui, a consulta e a resposta.
const ASSUNTOS = [
  ['materiais', /\b(materia(l|is)|estoque|insumos?|compras?|comprado|comprou|ordens? de compra)\b/],
  ['contas', /\b(contas?|vence|vencem|vencimento|vencid[ao]s?|pagar|pagamentos?|receber|boletos?)\b/],
  ['resumo', /\b(resumo|geral|caixa|saldo|financeiro|entrou|entrada|faturamento|gastos?|gastei|saiu|obras|como (esta|estao|ta|tao) (tudo|as coisas))\b/],
  ['obra', /\b(obra|andamento|rdo|diario|etapa|progresso)\b/],
  ['menu', /^(menu|ajuda|oi|ola|opcoes|inicio|bom dia|boa tarde|boa noite)$/],
];

// Palavras que não ajudam a achar o nome da obra.
const VAZIAS = new Set('material materiais estoque insumo insumos compra compras comprado comprou ordem ordens tem tenho quanto quantos quantas falta faltando acabando a o as os da do das dos de e em no na nos nas um uma pra para por como ta esta estao tao que qual quais me mostra manda ver sobre obra obras andamento rdo diario etapa progresso hoje fizeram fez'.split(' '));

const palavras = (t) => normalizar(t).split(' ').filter((p) => p.length > 1 && !VAZIAS.has(p));

// Distância de edição curta: aguenta erro de transcrição ("jardim" × "jardins").
function distancia(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
const raiz = (p) => p.replace(/s$/, '');
export const parecida = (p, q) => {
  [p, q] = [raiz(p), raiz(q)];
  return p === q || (p.length >= 4 && q.length >= 4 && distancia(p, q) <= (Math.min(p.length, q.length) >= 7 ? 2 : 1));
};

// Quantas palavras do nome da obra aparecem no texto. Vale se bater pelo menos metade do nome.
export function pontuar(texto, nomeObra) {
  const doTexto = palavras(texto);
  const daObra = palavras(nomeObra);
  if (!daObra.length) return 0;
  const achadas = daObra.filter((w) => doTexto.some((t) => parecida(t, w))).length;
  return achadas * 3 >= daObra.length ? achadas : 0; // pelo menos 1/3 do nome
}

// Material: basta uma palavra do nome ("cimento" acha "Cimento CP-II 50kg").
const pontuarMaterial = (texto, nome) => {
  const doTexto = palavras(texto).filter((p) => p.length >= 3);
  return palavras(nome).filter((w) => w.length >= 3 && doTexto.some((t) => parecida(t, w))).length;
};

const melhoresPorNome = (t, lista, nota = pontuar) => {
  const notas = lista.map((o) => ({ o, n: nota(t, o.nome) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  return notas.length ? notas.filter((x) => x.n === notas[0].n).map((x) => x.o) : [];
};

// obras e materiais: [{ id, nome, ... }]. Devolve { assunto, obra?, material?, candidatas? }.
export function interpretar(texto, obras = [], materiais = []) {
  const t = normalizar(texto);
  if (!t) return { assunto: 'menu' };
  const notas = obras
    .map((o) => ({ o, n: pontuar(t, o.nome) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const assunto = ASSUNTOS.find(([, re]) => re.test(t))?.[0];
  if (assunto === 'materiais' || (!assunto && !notas.length)) {
    const obrasM = assunto === 'materiais' ? melhoresPorNome(t, obras) : [];
    if (obrasM.length === 1) return { assunto: 'materiais_obra', obra: obrasM[0] };
    if (obrasM.length > 1) return { assunto: 'materiais_obra', candidatas: obrasM.slice(0, 9) };
    // Material pelo nome exato (sem diferença de maiúscula e acento); o mais longo ganha ("areia media" antes de "areia").
    const exato = materiais.filter((m) => normalizar(m.nome) && ` ${t} `.includes(` ${normalizar(m.nome)} `))
      .sort((a, b) => normalizar(b.nome).length - normalizar(a.nome).length)[0];
    if (exato) return { assunto: 'material', material: exato };
    // Nome parecido: um só responde direto (com o nome certo); vários viram lista numerada.
    const mats = melhoresPorNome(t, materiais, pontuarMaterial);
    if (mats.length === 1) return { assunto: 'material', material: mats[0] };
    if (mats.length) return { assunto: 'material', candidatas: mats.slice(0, 9) };
    if (assunto === 'materiais') return { assunto: 'estoque' };
  }
  if (notas.length && (!assunto || assunto === 'obra' || assunto === 'resumo')) {
    const melhores = notas.filter((x) => x.n === notas[0].n);
    if (melhores.length > 1) return { assunto: 'obra', candidatas: melhores.slice(0, 9).map((x) => x.o) };
    return { assunto: 'obra', obra: notas[0].o };
  }
  if (assunto === 'obra') return { assunto: 'obra', candidatas: [] };
  return { assunto: assunto || 'menu' };
}

// Resposta "2" (ou "opção 2", "a segunda") a uma lista numerada que o bot mandou.
const ORDINAIS = { primeira: 1, primeiro: 1, segunda: 2, segundo: 2, terceira: 3, terceiro: 3, quarta: 4, quarto: 4, quinta: 5, quinto: 5, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9 };
export function escolhaNumero(texto, max) {
  const t = normalizar(texto).replace(/^(a |o |opcao |numero |item |e a |e o )+/, '').replace(/ (opcao|por favor|pfv)$/, '');
  const n = /^\d$/.test(t) ? Number(t) : ORDINAIS[t];
  return n >= 1 && n <= max ? n : null;
}
