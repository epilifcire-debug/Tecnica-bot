import { normalizar } from './texto.js';
import { acharMaterial } from './requisicao.js';

// "38,90", "1.234,56", "R$ 38.90", "38 reais e 90 centavos", "38 e 90" → número. Senão null.
export function lerValor(t) {
  const s = String(t || '').toLowerCase().replace(/r\$\s*/g, '');
  const r = s.match(/(\d+)\s*rea(?:l|is)(?:\s*e\s*(\d{1,2})\s*(?:centavos?)?)?/);
  if (r) return Number(r[1]) + (r[2] ? Number(r[2].padEnd(2, '0')) / 100 : 0);
  const m = s.match(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[,.]\d{1,2})?)(?!\d)/);
  if (!m) return null;
  let v = m[1];
  v = v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : (/^\d{1,3}(\.\d{3})+$/.test(v) ? v.replace(/\./g, '') : v);
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export const numeroSC = (t) => {
  const m = String(t || '').match(/\b(?:s\.?\s*c\.?|solicita[cç][aã]o|sc)\s*(?:n[ºo°.]?\s*)?0*(\d{1,4})\b/i);
  return m ? Number(m[1]) : null;
};

// "fornecedor Casa do Construtor: cimento 38,90; areia 120; frete 50; prazo 3 dias; pagamento 28 dias"
export function lerCotacao(texto, dividir) {
  // "37 reais e 50 centavos" vira "37,50" antes de separar os itens no " e ".
  let t = String(texto || '').replace(/(\d+)\s*rea(?:l|is)\s*e\s*(\d{1,2})\s*(?:centavos?)?/gi, (_, r, c) => `${r},${c.padStart(2, '0')}`)
    .replace(/(\d+)\s*rea(?:l|is)\b/gi, '$1');
  const sc = numeroSC(t);
  t = t.replace(/\b(?:s\.?\s*c\.?|sc)\s*(?:n[ºo°.]?\s*)?0*\d{1,4}\b/i, ' ');
  const f = t.match(/fornecedor(?:a)?\s*:?\s*([^:;\n]+?)\s*(?:[:;\n]|,\s|\.\s|\s-\s|$)/i);
  const fornecedor = f ? f[1].trim().replace(/[.,]$/, '').slice(0, 80) : null;
  if (f) t = t.slice(0, f.index) + ' ' + t.slice(f.index + f[0].length);
  const out = { sc, fornecedor, contato: null, frete: null, prazo: null, pagamento: null, precos: [] };
  for (const parte of dividir(t.replace(/\n+/g, '; '))) {
    const p = parte.trim().replace(/^[-•*]\s*/, '');
    if (!p) continue;
    const n = normalizar(p);
    if (/^frete\b/.test(n)) { out.frete = /gr[aá]tis|incluso|cif|sem frete/i.test(p) ? 0 : lerValor(p); continue; }
    if (/^(prazo|entrega)\b/.test(n)) { out.prazo = p.replace(/^(prazo( de entrega)?|entrega)\s*:?\s*/i, '').slice(0, 80); continue; }
    if (/^(pagamento|condicao|cond)\b/.test(n)) { out.pagamento = p.replace(/^(condi[cç][aã]o( de pagamento)?|pagamento|cond\.?)\s*:?\s*/i, '').slice(0, 80); continue; }
    if (/^(contato|telefone|fone|whats)/.test(n)) { out.contato = p.replace(/^(contato|telefone|fone|whatsapp|whats)\s*:?\s*/i, '').slice(0, 80); continue; }
    // Item com preço: o valor é o último número da parte ("tubo 100mm 79,90" → 79,90).
    const valores = [...p.matchAll(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[,.]\d{1,2})?)(?:\s*rea(?:l|is)(?:\s*e\s*\d{1,2}\s*(?:centavos?)?)?)?/gi)];
    const ult = valores.at(-1);
    if (!ult) { out.precos.push({ texto: p, valor: null }); continue; }
    out.precos.push({ texto: p.slice(0, ult.index).replace(/(?:\s+(?:a|o|por|cada|custa|sai)|\s*[=:-])\s*$/i, '').trim() || p, valor: lerValor(ult[0]) });
  }
  return out;
}

// Liga cada preço a um item da solicitação: "item 2 120" ou pelo nome ("areia 120" → "Areia").
export function ligarPrecos(precos, itens) {
  const lista = itens.map((i) => ({ id: i.id, nome: i.descricao }));
  const ligados = [], perdidos = [];
  for (const p of precos) {
    const n = p.texto.match(/^\s*(?:item\s*)?0*(\d{1,2})\s*$/i) || p.texto.match(/^\s*item\s*0*(\d{1,2})\b/i);
    let item = n ? itens[Number(n[1]) - 1] : null;
    if (!item) { const m = acharMaterial(p.texto, lista); item = m && itens.find((i) => i.id === m.id); }
    if (!item && itens.length) {
      // Nome curto que só um item contém ("areia" quando só há uma areia).
      const t = normalizar(p.texto);
      const so = itens.filter((i) => t && normalizar(i.descricao).includes(t));
      if (so.length === 1) item = so[0];
    }
    if (item && p.valor != null && !ligados.some((l) => l.item.id === item.id)) ligados.push({ item, valor: p.valor });
    else perdidos.push(p.texto);
  }
  return { ligados, perdidos };
}

// Comparativo: total por fornecedor, melhor preço por item e itens que cada um não cotou.
export function comparar(itens, cotacoes) {
  const por = cotacoes.map((c) => {
    const preco = new Map(c.precos.map((p) => [p.item_id, Number(p.valor_unitario)]));
    const subtotal = itens.reduce((s, i) => s + (preco.has(i.id) ? preco.get(i.id) * Number(i.quantidade) : 0), 0);
    const faltando = itens.filter((i) => !preco.has(i.id));
    const frete = Number(c.frete || 0);
    return { ...c, preco, subtotal, frete, total: subtotal + frete, faltando };
  });
  const melhor = new Map();
  for (const i of itens) {
    for (const f of por) {
      if (!f.preco.has(i.id)) continue;
      const v = f.preco.get(i.id);
      if (!melhor.has(i.id) || v < melhor.get(i.id).valor) melhor.set(i.id, { fornecedor: f.fornecedor, valor: v });
    }
  }
  const completos = por.filter((f) => !f.faltando.length);
  const menor = [...(completos.length ? completos : por)].sort((a, b) => a.total - b.total)[0] || null;
  return { por, melhor, menor, semPreco: itens.filter((i) => !melhor.has(i.id)) };
}

// "bot, ordem: S.C 001 fornecedor Casa do Construtor" | "menor preço" | "por item"
export function lerOrdem(texto) {
  const t = String(texto || '');
  const n = normalizar(t);
  const modo = /\b(por item|dividir|dividido|item a item|separad)/.test(n) ? 'item' : /\b(menor|mais barato|melhor preco)\b/.test(n) ? 'menor' : null;
  const f = t.match(/fornecedor(?:a)?\s*:?\s*([^,;\n]+?)\s*(?:[,;\n]|$)/i);
  return { sc: numeroSC(t), modo: modo || (f ? 'fornecedor' : null), fornecedor: f ? f[1].trim() : null };
}

export const mesmoFornecedor = (a, b) => {
  const x = normalizar(a), y = normalizar(b);
  return x === y || (x.length >= 4 && (y.includes(x) || x.includes(y)));
};
