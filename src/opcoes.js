// Transforma pergunta com lista numerada em botões ou lista do WhatsApp. O texto vai inteiro no corpo:
// num aparelho que não mostrar os botões, a pessoa responde com o número, como antes.
const LINHA = /^(\d{1,2})(?:[.)]|\uFE0F?\u20E3)\s+(.+)$/;
const corta = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export function comOpcoes(texto) {
  if (/\*sim\*.*\*n[aã]o\*/i.test(texto)) {
    return { replyButtons: { body: texto, buttons: [{ id: 'sim', text: '✅ Sim' }, { id: 'não', text: '❌ Não' }] } };
  }
  const itens = texto.split('\n').map((l) => LINHA.exec(l.trim())).filter(Boolean).map(([, id, t]) => ({ id, t: t.replace(/\*/g, '').trim() }));
  if (itens.length < 2 || itens.length > 10 || !/n[uú]mero|\?/i.test(texto)) return { text: texto };
  if (itens.length <= 3 && itens.every((i) => i.t.length <= 20)) return { replyButtons: { body: texto, buttons: itens.map((i) => ({ id: i.id, text: i.t })) } };
  return { list: { title: '', body: texto, buttonText: 'Ver opções', sections: [{ title: 'Opções', rows: itens.map((i) => ({ id: i.id, title: corta(i.t, 24), ...(i.t.length > 24 ? { description: corta(i.t, 72) } : {}) })) }] } };
}
