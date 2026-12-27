import { normalizar } from './texto.js';
import { parecida } from './interprete.js';

// Comandos, sempre depois de "bot": "solicitação: ...", "cotação: ...", "ordem: ...", "estoque: ...". Com ou sem acento e dois-pontos.
const CMD = /^\s*(solicita(?:[cç](?:[aã]o|[oõ]es)|r)|requisi[cç](?:[aã]o|[oõ]es)|cota[cç](?:[aã]o|[oõ]es)|ordem(?:\s+de\s+compra)?|estoque)(?![\p{L}])[\s:,.-]*/iu;
export function comando(texto) {
  const m = String(texto || '').match(CMD);
  if (!m) return null;
  const c = normalizar(m[1]);
  const nome = /^(solicita|requisi)/.test(c) ? 'solicitacao' : c.startsWith('cota') ? 'cotacao' : c.startsWith('ordem') ? 'ordem' : 'estoque';
  return { nome, resto: String(texto).slice(m[0].length).trim() };
}
// Jeito de falar que sobra depois do comando: "estou precisando de", "preciso de"…
const FALA = /^\s*(?:(?:eu\s+)?(?:estou|to|tô|t[aá]|estamos|a\s+gente\s+(?:t[aá]|est[aá]))\s+precisando(?:\s+de)?|(?:eu\s+)?(?:preciso|precisamos|vou\s+precisar|vamos\s+precisar)(?:\s+de)?|(?:quero\s+)?(?:pedir|comprar))(?![\p{L}])[\s:,.-]*/iu;
// Sem comando, mas com cara de pedido: o bot ensina o comando em vez de salvar.
export const pareceSolicitacao = (texto) => FALA.test(String(texto || ''));

const OBRA = /\s*,?\s*(?:(?:para|pra|p\/|na|no)\s+(?:a\s+)?)?obra\s+(.+?)\s*[.!?]*$/i;

const UNIDADES = [
  ['m³', /^(m3|m³|metros? c[uú]bicos?)$/i], ['m²', /^(m2|m²|metros? quadrados?)$/i], ['saco', /^sacos?$/i],
  ['kg', /^(kg|quilos?|kilos?)$/i], ['barra', /^barras?$/i], ['un', /^(un|und|unid|unidades?|pe[cç]as?)$/i],
  ['lata', /^latas?$/i], ['rolo', /^rolos?$/i], ['milheiro', /^milheiros?$/i], ['balde', /^baldes?$/i],
  ['m', /^(m|metros?)$/i], ['l', /^(l|litros?)$/i], ['caixa', /^caixas?$/i], ['galão', /^gal(ão|ao|ões|oes)$/i],
  ['un', /^tubos?$/i, 'Tubo'], ['un', /^canos?$/i, 'Cano'], ['un', /^joelhos?$/i, 'Joelho'], ['un', /^luvas?$/i, 'Luva'],
];

// Separa "10 sacos de cimento" em { quantidade: 10, unidade: 'saco', texto: 'cimento' }. Sem número: quantidade 1.
export function lerItem(parte) {
  let t = String(parte).trim().replace(/[.!?]+$/, '');
  let quantidade = 1, unidade = null, peca = false;
  const n = t.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (n) { quantidade = Number(n[1].replace(',', '.')); t = n[2]; }
  for (const k of [3, 2, 1]) {
    const pal = t.split(/\s+/);
    const cab = pal.slice(0, k).join(' ');
    const u = UNIDADES.find(([, re]) => re.test(cab));
    if (u && pal.length > k) { unidade = u[0]; t = pal.slice(k).join(' '); if (u[2]) { t = `${u[2]} ${t.replace(/^de\s+/i, '')}`; peca = true; } break; }
  }
  t = t.replace(/^de\s+/i, '').trim();
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return t && quantidade > 0 ? { quantidade, unidade, texto: t, peca } : null;
}

// Texto depois de "solicitação:" → { obraTexto, partes }.
export function lerRequisicao(texto, dividir) {
  let resto = String(texto || '').replace(FALA, '');
  // "aplicação: laje do 2º pavimento" / "justificativa: ..." no fim vai para a requisição interna.
  let justificativa = null;
  const j = resto.match(/\s*[,.;]?\s*(?:aplica[cç][aã]o|justificativa|finalidade|uso)\s*:\s*(.+?)\s*$/i);
  if (j) { justificativa = j[1].replace(/[.!]+$/, '').slice(0, 300); resto = resto.slice(0, j.index); }
  let obraTexto = null;
  const o = resto.match(OBRA);
  if (o) { obraTexto = o[1]; resto = resto.slice(0, o.index); }
  return { obraTexto, justificativa, partes: dividir(resto).map(lerItem).filter(Boolean) };
}

export const ehSim = (t) => /^(sim|s|isso|confirmo|confirma|confirmado|pode|pode salvar|salva|salvar|ok|beleza|certo)$/.test(normalizar(t));
export const ehNao = (t) => /^(nao|n|cancela|cancelar|cancelado|deixa|esquece)$/.test(normalizar(t));

// Fala de obra → nome do cadastro: "CP5" = "CP V", "100 mm" = "100mm".
const fichas = (t) => normalizar(String(t)
  .replace(/\bcp\s*-?\s*(5|v)\b/gi, 'cp v').replace(/\bcp\s*-?\s*(4|iv)\b/gi, 'cp iv')
  .replace(/\bcp\s*-?\s*(3|iii)\b/gi, 'cp iii').replace(/\bcp\s*-?\s*(2|ii)\b/gi, 'cp ii')
  .replace(/(\d)\s+(mm|cm|kg|m)\b/gi, '$1$2'))
  .split(' ').filter((p) => p && !['de', 'da', 'do', 'para', 'pra', 'e', 'com', 'a', 'o'].includes(p));

// Acha o material do cadastro. Só devolve quando um ganha sozinho; empate ("areia", "brita") fica como texto livre.
export function acharMaterial(texto, materiais) {
  const doTexto = fichas(texto);
  const notas = materiais.map((m) => {
    const doNome = fichas(m.nome);
    const batem = doNome.filter((w) => doTexto.some((t) => (t.length >= 4 && w.length >= 4 ? parecida(t, w) : t === w)));
    return { m, n: batem.length, forte: batem.some((w) => w.length >= 3 && /\p{L}/u.test(w)) };
  }).filter((x) => x.n > 0 && x.forte).sort((a, b) => b.n - a.n);
  if (!notas.length || (notas[1] && notas[1].n === notas[0].n)) return null;
  return notas[0].m;
}

// "13/08", "13/08/2026", "hoje", "amanhã", "em 3 dias", "até 15/08" → 'AAAA-MM-DD' (fuso de Aracaju). Senão null.
export function lerData(texto, agora = new Date()) {
  const t = normalizar(texto).replace(/^(ate|para|pra|dia|no dia|em)\s+/, '');
  const hoje = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora) + 'T12:00:00Z');
  const somar = (n) => new Date(hoje.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  if (t === 'hoje') return somar(0);
  if (t === 'amanha') return somar(1);
  if (t === 'depois de amanha') return somar(2);
  const d = t.match(/^(\d{1,3}) dias?$/);
  if (d) return somar(Number(d[1]));
  const m = String(texto).match(/(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?/);
  if (!m) return null;
  const dia = Number(m[1]), mes = Number(m[2]);
  let ano = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : hoje.getUTCFullYear();
  if (!m[3] && new Date(Date.UTC(ano, mes - 1, dia)) < new Date(hoje.getTime() - 86_400_000)) ano += 1; // "05/01" em dezembro = ano que vem
  const dt = new Date(Date.UTC(ano, mes - 1, dia, 12));
  return dt.getUTCDate() === dia && dt.getUTCMonth() === mes - 1 ? dt.toISOString().slice(0, 10) : null;
}
export const ddmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

// Acha a obra em qualquer parte da frase ("para a obra Residencial Atalaia", "pro residencial atalaia", "obra Atalaia: ...").
// Compara sem maiúscula/acento e ignora o "TESTE" do nome. Devolve as obras que casaram e o texto sem o trecho da obra.
const LIGA = new Set(['obra', 'obras', 'para', 'pra', 'pro', 'p', 'a', 'o', 'na', 'no', 'da', 'do', 'em']);
const IGNORA = new Set(['teste', 'obra', 'de', 'da', 'do', 'das', 'dos', 'e']);
export function acharObra(texto, obras) {
  const toks = [...String(texto || '').matchAll(/[^\s,;:.!?]+/g)].map((m) => ({ t: normalizar(m[0]), i: m.index, f: m.index + m[0].length }));
  let melhor = [], nota = 0, trecho = null;
  const palavrasDe = (o) => normalizar(o.nome).split(' ').filter((w) => w.length >= 3 && !IGNORA.has(w));
  // Palavra que só uma obra tem ("galpao", "atalaia") basta sozinha para achar a obra.
  const vezes = new Map();
  for (const o of obras) for (const w of new Set(palavrasDe(o))) vezes.set(w, (vezes.get(w) || 0) + 1);
  for (const o of obras) {
    const nomes = palavrasDe(o);
    if (!nomes.length) continue;
    const pares = nomes.map((w) => [w, toks.findIndex((k) => k.t.length >= 3 && (k.t === w || (w.length >= 4 && parecida(k.t, w))))]).filter(([, k]) => k >= 0);
    const achados = pares.map(([, k]) => k);
    const unica = pares.some(([w]) => vezes.get(w) === 1 && w.length >= 4);
    if (!achados.length || (achados.length * 2 < nomes.length && !unica)) continue;
    const n = achados.length / nomes.length + achados.length * 0.01;
    if (n > nota) { melhor = [o]; nota = n; trecho = achados; } else if (n === nota) melhor.push(o);
  }
  if (!melhor.length) return { obras: [], resto: texto };
  if (melhor.length > 1) return { obras: melhor, resto: texto };
  // Tira do texto o trecho da obra com as palavras de ligação antes dele ("para a obra").
  let ini = Math.min(...trecho), fim = Math.max(...trecho);
  while (ini > 0 && LIGA.has(toks[ini - 1].t)) ini -= 1;
  const s = String(texto);
  const resto = `${s.slice(0, toks[ini].i)} ${s.slice(toks[fim].f).replace(/^\s*[:,;.-]+/, '')}`.replace(/\s+/g, ' ').trim();
  return { obras: melhor, resto };
}

// "entregar em Barra dos Coqueiros" / "local de entrega: depósito" na frase. Sem isso, a entrega é na própria obra.
export function lerEntrega(texto) {
  const m = String(texto || '').match(/\s*[,.;]?\s*(?:entregar|entrega|local de entrega)\s*(?:em|na|no|:)\s*([^,;.]+(?:\.\d[^,;.]*)?)/i);
  if (!m) return { entrega: null, resto: texto };
  return { entrega: m[1].trim().slice(0, 120), resto: `${texto.slice(0, m.index)} ${texto.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim() };
}
