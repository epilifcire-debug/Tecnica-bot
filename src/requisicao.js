import { normalizar } from './texto.js';
import { parecida } from './interprete.js';

// "bot, requisição: 10 sacos de cimento..." ou do jeito que o engenheiro fala: "bot, estou precisando de 50 sacos de cimento CP5, ..."
const GATILHO = new RegExp('^\\s*(?:(?:fazer|faz|abrir|abre|nova|quero)\\s+)?(?:uma\\s+)?(?:'
  + 'requisi[cç](?:[aã]o|oes|ões)(?:\\s+de\\s+compras?)?'
  + '|pedido\\s+de\\s+compras?|solicita(?:[cç][aã]o|r)\\s+(?:de\\s+)?compras?'
  + '|(?:eu\\s+)?(?:estou|to|tô|t[aá]|estamos|a\\s+gente\\s+(?:t[aá]|est[aá]))\\s+precisando(?:\\s+de)?'
  + '|(?:eu\\s+)?(?:preciso|precisamos|vou\\s+precisar|vamos\\s+precisar)(?:\\s+de)?'
  + '|(?:quero\\s+|pode\\s+)?(?:pedir|comprar|encomendar)'
  + ')(?![\\p{L}])[\\s:,.-]*', 'iu');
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

// Devolve null se não é requisição; senão { obraTexto, partes }.
export function lerRequisicao(texto, dividir) {
  const m = String(texto || '').match(GATILHO);
  if (!m) return null;
  let resto = String(texto).slice(m[0].length);
  let obraTexto = null;
  const o = resto.match(OBRA);
  if (o) { obraTexto = o[1]; resto = resto.slice(0, o.index); }
  return { obraTexto, partes: dividir(resto).map(lerItem).filter(Boolean) };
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
