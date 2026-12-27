// PDFs do bot no visual do modelo da Técnica: cabeçalho preto com a logo, etiqueta amarela, fonte DejaVu Sans.
//  - Solicitação de cotação (S.C): vai para os fornecedores.
//  - Requisição de material (R.M): documento interno da obra, com assinaturas.
// pdfkit só carrega quando gera, para não pesar no bot de 256 MB.
const PRETO = '#1A1A1A', AMARELO = '#E9B927', CINZA = '#F2F2F2', BORDA = '#D9D9D9', TEXTO = '#222222', SUAVE = '#6B6B6B', ESCURO = '#2E2E2E';
const ORIENTACOES = [
  'Enviar a proposta comercial em resposta separada, com preços unitários e totais dos materiais relacionados.',
  'Cotar exatamente as especificações, unidades e quantidades solicitadas; qualquer alternativa deve ser identificada.',
  'Informar marca ou fabricante ofertado, disponibilidade de estoque e prazo real de entrega.',
  'Indicar frete, tributos não inclusos, condição de pagamento e validade da proposta.',
];
const qtd = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

// Logo e fonte oficiais, tiradas do modelo de solicitação de cotação da Técnica.
const ARQ = {
  logo: new URL('../assets/logo-header.png', import.meta.url), icone: new URL('../assets/logo-rodape.png', import.meta.url),
  fonte: new URL('../assets/fonts/DejaVuSans.ttf', import.meta.url), fonteB: new URL('../assets/fonts/DejaVuSans-Bold.ttf', import.meta.url),
};
let arquivos;
async function carregar() {
  if (arquivos) return arquivos;
  const { readFile } = await import('node:fs/promises');
  arquivos = Object.fromEntries(await Promise.all(Object.entries(ARQ).map(async ([k, u]) => [k, await readFile(u)])));
  return arquivos;
}

async function documento({ titulo, etiqueta, rodape, campos, colunas, linhas, depois }) {
  const { default: PDFDocument } = await import('pdfkit');
  const img = await carregar();
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, info: { Title: titulo, Author: 'TÉCNICA Engenharia' } });
  doc.registerFont('Sans', img.fonte);
  doc.registerFont('SansB', img.fonteB);
  const partes = [];
  doc.on('data', (b) => partes.push(b));
  const fim = new Promise((r) => doc.on('end', r));
  const W = doc.page.width, H = doc.page.height, M = 40, CW = W - 2 * M;

  // Cabeçalho.
  doc.rect(0, 0, W, 66).fill(PRETO);
  doc.rect(0, 66, W, 3.5).fill(AMARELO);
  doc.image(img.logo, M + 2, 16, { width: 222 });
  const et = etiqueta.slice(0, 60);
  doc.font('SansB').fontSize(7.5);
  const ew = Math.max(150, doc.widthOfString(et) + 28);
  doc.roundedRect(W - M - ew, 27, ew, 25, 5).fill(AMARELO);
  doc.fillColor(PRETO).text(et, W - M - ew, 36, { width: ew, align: 'center', lineBreak: false });

  // Quadro de dados: pares rótulo/valor, dois por linha.
  let y = 88;
  const linhaH = 27, c1 = 75, c2 = 165, c3 = 83, c4 = CW - c1 - c2 - c3;
  for (const [r1, v1, r2, v2] of campos) {
    const cols = [[M, c1, r1, true], [M + c1, c2, v1, false], [M + c1 + c2, c3, r2, true], [M + c1 + c2 + c3, c4, v2, false]];
    for (const [x, w, t, rot] of cols) {
      doc.rect(x, y, w, linhaH).fillAndStroke(rot ? CINZA : '#FFFFFF', BORDA);
      doc.fillColor(rot ? SUAVE : TEXTO).font(rot ? 'SansB' : 'Sans').fontSize(rot ? 6.5 : 8.5);
      const h = doc.heightOfString(t || '—', { width: w - 12 });
      doc.text(t || '—', x + 6, y + (linhaH - h) / 2 + 1, { width: w - 12 });
    }
    y += linhaH;
  }

  // Tabela de itens (colunas: [título, largura ou null = o que sobra, alinhamento]).
  y += 11;
  const fixas = colunas.reduce((s, c) => s + (c[1] || 0), 0);
  const cols = colunas.map(([t, w, a]) => [t, w || CW - fixas, a]);
  const larga = cols.findIndex((c, i) => !colunas[i][1]);
  const cabecalho = () => {
    doc.rect(M, y, CW, 21).fill(ESCURO);
    let x = M;
    doc.font('SansB').fontSize(7).fillColor('#FFFFFF');
    for (const [t, w] of cols) { doc.text(t, x, y + 7.5, { width: w, align: 'center' }); x += w; }
    y += 21;
  };
  cabecalho();
  linhas.forEach((vals, i) => {
    doc.font('Sans').fontSize(7.5);
    const h = Math.max(20, doc.heightOfString(vals[larga] || '', { width: cols[larga][1] - 10 }) + 10);
    if (y + h > H - 190) { doc.addPage(); y = M; cabecalho(); doc.font('Sans').fontSize(7.5); }
    let x = M;
    cols.forEach(([, w, align], k) => {
      doc.rect(x, y, w, h).fillAndStroke(i % 2 ? CINZA : '#FFFFFF', BORDA);
      doc.fillColor(TEXTO);
      const v = vals[k] ?? '';
      const th = doc.heightOfString(v, { width: w - 10 });
      doc.text(v, x + 5, y + (h - th) / 2 + 1, { width: w - 10, align });
      x += w;
    });
    y += h;
  });

  y = depois(doc, { y: y + 12, M, CW, H });

  // Rodapé em todas as páginas.
  const { count } = doc.bufferedPageRange();
  for (let p = 0; p < count; p += 1) {
    doc.switchToPage(p);
    const fy = H - 50;
    doc.moveTo(M, fy).lineTo(W - M, fy).lineWidth(0.6).stroke(BORDA);
    doc.image(img.icone, M, fy + 7, { width: 19 });
    doc.font('Sans').fontSize(6.8).fillColor(SUAVE).text(rodape, M + 30, fy + 12, { lineBreak: false });
    doc.text(`Página ${p + 1}`, W - M - 80, fy + 12, { width: 80, align: 'right', lineBreak: false });
  }
  doc.end();
  await fim;
  return Buffer.concat(partes);
}

// Bloco com faixa escura de título e linhas cinza (orientações, justificativa).
function bloco(doc, { y, M, CW, H }, titulo, textos) {
  if (y > H - 170) { doc.addPage(); y = M; }
  doc.rect(M, y, CW, 22).fill(ESCURO);
  doc.font('SansB').fontSize(8).fillColor('#FFFFFF').text(titulo, M + 12, y + 7);
  y += 22;
  for (const t of textos) {
    doc.font('Sans').fontSize(6.8);
    const h = Math.max(17, doc.heightOfString(t, { width: CW - 20 }) + 10);
    doc.rect(M, y, CW, h).fillAndStroke(CINZA, BORDA);
    doc.fillColor(SUAVE).text(t, M + 10, y + 5.5, { width: CW - 20 });
    y += h;
  }
  return y;
}

export function pdfSolicitacao({ numero, obra, data, solicitante, prazoRetorno, localEntrega, dataNecessaria, itens }) {
  return documento({
    titulo: `S.C ${numero} - Obra ${obra}`, etiqueta: `S.C ${numero} - OBRA ${obra.toUpperCase()}`, rodape: 'Solicitação de cotação — TÉCNICA Engenharia',
    campos: [['OBRA / CENTRO DE CUSTO', obra, 'DATA DA SOLICITAÇÃO', data], ['SOLICITANTE', solicitante, 'PRAZO PARA RETORNO', prazoRetorno],
      ['LOCAL DE ENTREGA', localEntrega, 'DATA NECESSÁRIA', dataNecessaria]],
    colunas: [['ITEM', 32, 'center'], ['CÓDIGO', 75, 'center'], ['DESCRIÇÃO TÉCNICA', null, 'left'], ['UNID.', 43, 'center'], ['QTD.', 54, 'right']],
    linhas: itens.map((it, i) => [String(i + 1), it.codigo || '—', it.descricao, it.unidade, qtd(it.quantidade)]),
    depois: (doc, p) => bloco(doc, p, 'ORIENTAÇÕES PARA COTAÇÃO', ORIENTACOES.map((t, i) => `${i + 1}. ${t}`)),
  });
}

// Requisição interna: sem orientações ao fornecedor; justificativa (se houver) e assinaturas.
export function pdfRequisicao({ numero, obra, data, solicitante, localEntrega, dataNecessaria, justificativa, itens }) {
  return documento({
    titulo: `R.M ${numero} - Obra ${obra}`, etiqueta: `R.M ${numero} - OBRA ${obra.toUpperCase()}`, rodape: 'Requisição de material — TÉCNICA Engenharia',
    campos: [['OBRA / CENTRO DE CUSTO', obra, 'DATA DA REQUISIÇÃO', data], ['SOLICITANTE', solicitante, 'DATA NECESSÁRIA', dataNecessaria],
      ['LOCAL DE ENTREGA', localEntrega, 'COTAÇÃO', `S.C ${numero}`]],
    colunas: [['ITEM', 32, 'center'], ['CÓDIGO', 66, 'center'], ['DESCRIÇÃO', null, 'left'], ['UNID.', 40, 'center'], ['QTD.', 46, 'right'], ['OBSERVAÇÃO', 105, 'left']],
    linhas: itens.map((it, i) => [String(i + 1), it.codigo || '—', it.descricao, it.unidade, qtd(it.quantidade), it.observacao || '']),
    depois: (doc, p) => {
      let y = bloco(doc, p, 'JUSTIFICATIVA / APLICAÇÃO', [justificativa || 'Não informada.']);
      const { M, CW, H } = p;
      if (y > H - 150) { doc.addPage(); y = M; }
      y += 50;
      const w = (CW - 40) / 2;
      [['Solicitado por', solicitante], ['Aprovado por', '']].forEach(([rot, nome], i) => {
        const x = M + i * (w + 40);
        doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.7).stroke(SUAVE);
        doc.font('SansB').fontSize(7).fillColor(SUAVE).text(rot.toUpperCase(), x, y + 6, { width: w, align: 'center' });
        if (nome) doc.font('Sans').fontSize(8).fillColor(TEXTO).text(nome, x, y + 17, { width: w, align: 'center' });
        doc.font('Sans').fontSize(6.8).fillColor(SUAVE).text('Data: ____/____/______', x, y + 31, { width: w, align: 'center' });
      });
      return y + 45;
    },
  });
}
