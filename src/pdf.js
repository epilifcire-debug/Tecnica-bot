// PDF da solicitação de cotação no modelo da Técnica (S.C 001 - OBRA ...), para o engenheiro mandar aos fornecedores.
// pdfkit só carrega quando gera, para não pesar no bot de 256 MB.
const PRETO = '#1A1A1A', AMARELO = '#E9B927', CINZA = '#F2F2F2', BORDA = '#D9D9D9', TEXTO = '#222222', SUAVE = '#6B6B6B';
const ORIENTACOES = [
  'Enviar a proposta comercial em resposta separada, com preços unitários e totais dos materiais relacionados.',
  'Cotar exatamente as especificações, unidades e quantidades solicitadas; qualquer alternativa deve ser identificada.',
  'Informar marca ou fabricante ofertado, disponibilidade de estoque e prazo real de entrega.',
  'Indicar frete, tributos não inclusos, condição de pagamento e validade da proposta.',
];
const qtd = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

function barras(doc, x, y, w, h, cor) {
  const alt = h * 0.24, gap = (h - alt * 3) / 2;
  for (let i = 0; i < 3; i += 1) doc.roundedRect(x, y + i * (alt + gap), w, alt, alt * 0.15).fill(cor);
}

// "T≡CNICA": o E da marca são as três barras.
function logo(doc, x, y) {
  barras(doc, x, y + 2, 46, 34, '#FFFFFF');
  const lx = x + 62;
  doc.font('Helvetica-Bold').fontSize(36).fillColor('#FFFFFF');
  doc.text('T', lx, y, { lineBreak: false });
  const ex = lx + doc.widthOfString('T') + 1;
  barras(doc, ex, y + 6, 20, 25.5, '#FFFFFF');
  doc.text('CNICA', ex + 23, y, { lineBreak: false });
  doc.font('Helvetica').fontSize(10).fillColor('#FFFFFF').text('GESTÃO DE OBRAS', lx + 4, y + 38, { characterSpacing: 4.2, lineBreak: false });
}

export async function pdfSolicitacao({ numero, obra, data, solicitante, prazoRetorno, localEntrega, dataNecessaria, itens }) {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, info: { Title: `S.C ${numero} - Obra ${obra}`, Author: 'TÉCNICA Engenharia' } });
  const partes = [];
  doc.on('data', (b) => partes.push(b));
  const fim = new Promise((r) => doc.on('end', r));
  const W = doc.page.width, M = 40, CW = W - 2 * M;

  // Cabeçalho preto com a marca e a etiqueta amarela.
  doc.rect(0, 0, W, 64).fill(PRETO);
  doc.rect(0, 64, W, 3.5).fill(AMARELO);
  logo(doc, M, 13);
  const etiqueta = `S.C ${numero} - OBRA ${obra.toUpperCase()}`.slice(0, 60);
  doc.font('Helvetica-Bold').fontSize(7.5);
  const ew = Math.max(150, doc.widthOfString(etiqueta) + 28);
  doc.roundedRect(W - M - ew, 25, ew, 24, 5).fill(AMARELO);
  doc.fillColor(PRETO).text(etiqueta, W - M - ew, 33.5, { width: ew, align: 'center', lineBreak: false });

  // Quadro de dados.
  let y = 82;
  const linhaH = 27, c1 = 75, c2 = 165, c3 = 83, c4 = CW - c1 - c2 - c3;
  const campos = [['OBRA / CENTRO DE CUSTO', obra, 'DATA DA SOLICITAÇÃO', data], ['SOLICITANTE', solicitante, 'PRAZO PARA RETORNO', prazoRetorno],
    ['LOCAL DE ENTREGA', localEntrega, 'DATA NECESSÁRIA', dataNecessaria]];
  for (const [r1, v1, r2, v2] of campos) {
    const cols = [[M, c1, r1, true], [M + c1, c2, v1, false], [M + c1 + c2, c3, r2, true], [M + c1 + c2 + c3, c4, v2, false]];
    for (const [x, w, t, rot] of cols) {
      doc.rect(x, y, w, linhaH).fillAndStroke(rot ? CINZA : '#FFFFFF', BORDA);
      doc.fillColor(rot ? SUAVE : TEXTO).font(rot ? 'Helvetica-Bold' : 'Helvetica').fontSize(rot ? 6.5 : 8.5);
      const h = doc.heightOfString(t || '—', { width: w - 12 });
      doc.text(t || '—', x + 6, y + (linhaH - h) / 2 + 1, { width: w - 12 });
    }
    y += linhaH;
  }

  // Tabela de itens.
  y += 11;
  const cols = [['ITEM', 32, 'center'], ['CÓDIGO', 75, 'center'], ['DESCRIÇÃO TÉCNICA', CW - 32 - 75 - 43 - 54, 'left'], ['UNID.', 43, 'center'], ['QTD.', 54, 'right']];
  const cabecalho = () => {
    doc.rect(M, y, CW, 21).fill('#2E2E2E');
    let x = M;
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#FFFFFF');
    for (const [t, w] of cols) { doc.text(t, x, y + 7.5, { width: w, align: 'center' }); x += w; }
    y += 21;
  };
  cabecalho();
  itens.forEach((it, i) => {
    const vals = [String(i + 1), it.codigo || '—', it.descricao, it.unidade, qtd(it.quantidade)];
    doc.font('Helvetica').fontSize(7.5);
    const h = Math.max(20, doc.heightOfString(it.descricao, { width: cols[2][1] - 10 }) + 10);
    if (y + h > doc.page.height - 190) { doc.addPage(); y = M; cabecalho(); doc.font('Helvetica').fontSize(7.5); }
    let x = M;
    cols.forEach(([, w, align], k) => {
      doc.rect(x, y, w, h).fillAndStroke(i % 2 ? CINZA : '#FFFFFF', BORDA);
      doc.fillColor(TEXTO);
      const th = doc.heightOfString(vals[k], { width: w - 10 });
      doc.text(vals[k], x + 5, y + (h - th) / 2 + 1, { width: w - 10, align });
      x += w;
    });
    y += h;
  });

  // Orientações para cotação.
  y += 12;
  if (y > doc.page.height - 170) { doc.addPage(); y = M; }
  doc.rect(M, y, CW, 22).fill('#2E2E2E');
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF').text('ORIENTAÇÕES PARA COTAÇÃO', M + 12, y + 8);
  y += 22;
  ORIENTACOES.forEach((t, i) => {
    doc.rect(M, y, CW, 17).fillAndStroke(CINZA, BORDA);
    doc.font('Helvetica').fontSize(6.8).fillColor(SUAVE).text(`${i + 1}. ${t}`, M + 10, y + 5.5, { width: CW - 20, lineBreak: false });
    y += 17;
  });

  // Rodapé em todas as páginas.
  const { count } = doc.bufferedPageRange();
  for (let p = 0; p < count; p += 1) {
    doc.switchToPage(p);
    const fy = doc.page.height - 50;
    doc.moveTo(M, fy).lineTo(W - M, fy).lineWidth(0.6).stroke(BORDA);
    barras(doc, M, fy + 8, 22, 15, PRETO);
    doc.font('Helvetica').fontSize(6.8).fillColor(SUAVE).text('Solicitação de cotação — TÉCNICA Engenharia', M + 30, fy + 12, { lineBreak: false });
    doc.text(`Página ${p + 1}`, W - M - 80, fy + 12, { width: 80, align: 'right', lineBreak: false });
  }
  doc.end();
  await fim;
  return Buffer.concat(partes);
}
