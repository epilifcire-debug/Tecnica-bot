import { crc32 } from 'node:zlib';

// Planilha .xlsx da solicitação de material, para o engenheiro mandar aos fornecedores preencherem o preço.
// Gerada à mão (zip sem compressão + XML) para não pôr biblioteca pesada no bot de 256 MB.
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const col = (i) => String.fromCharCode(65 + i);

function zip(arquivos) {
  const partes = [], central = [];
  let pos = 0;
  for (const [nome, texto] of arquivos) {
    const dados = Buffer.from(texto, 'utf8'), n = Buffer.from(nome, 'utf8'), crc = crc32(dados) >>> 0;
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt16LE(0x0800, 6); loc.writeUInt16LE(0, 8);
    loc.writeUInt32LE(crc, 14); loc.writeUInt32LE(dados.length, 18); loc.writeUInt32LE(dados.length, 22); loc.writeUInt16LE(n.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(dados.length, 20); cen.writeUInt32LE(dados.length, 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(pos, 42);
    partes.push(loc, n, dados); central.push(cen, n);
    pos += 30 + n.length + dados.length;
  }
  const tam = central.reduce((s, b) => s + b.length, 0), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10); fim.writeUInt32LE(tam, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, ...central, fim]);
}

// Estilos: 1 título, 2 rótulo, 3 cabeçalho da tabela, 4 texto com borda, 5 número com borda, 6 R$ com borda, 7 total em R$.
const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.###"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFE2DED6"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF09090B"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="8"><xf/><xf fontId="1" applyFont="1"/><xf fontId="2" applyFont="1"/><xf fontId="3" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf borderId="1" applyBorder="1"/><xf numFmtId="165" borderId="1" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="164" fontId="2" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function planilhaSolicitacao({ obra, data, solicitante, itens }) {
  const linhas = [];
  const txt = (c, v, s = 0) => `<c r="${c}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  const num = (c, v, s) => `<c r="${c}" s="${s}"><v>${Number(v)}</v></c>`;
  const vazio = (c, s) => `<c r="${c}" s="${s}"/>`;
  const add = (cells) => linhas.push(`<row r="${linhas.length + 1}">${cells.join('')}</row>`);
  add([txt('A1', 'Técnica Engenharia · Solicitação de material', 1)]);
  add([]);
  add([txt('A3', 'Obra', 2), txt('B3', obra)]);
  add([txt('A4', 'Data', 2), txt('B4', data)]);
  add([txt('A5', 'Solicitante', 2), txt('B5', solicitante)]);
  add([txt('A6', 'Fornecedor', 2), txt('B6', '')]);
  add([txt('A7', 'Prazo de entrega', 2), txt('B7', '')]);
  add([]);
  const cab = ['Item', 'Descrição', 'Unidade', 'Quantidade', 'Preço unitário', 'Total'];
  add(cab.map((h, i) => txt(`${col(i)}9`, h, 3)));
  const ini = 10;
  itens.forEach((it, k) => {
    const r = ini + k;
    add([num(`A${r}`, k + 1, 5), txt(`B${r}`, it.descricao, 4), txt(`C${r}`, it.unidade, 4), num(`D${r}`, it.quantidade, 5), vazio(`E${r}`, 6),
      `<c r="F${r}" s="6"><f>IF(E${r}="","",D${r}*E${r})</f></c>`]);
  });
  const fim = ini + itens.length;
  add([vazio(`A${fim}`, 4), vazio(`B${fim}`, 4), vazio(`C${fim}`, 4), vazio(`D${fim}`, 4), txt(`E${fim}`, 'Total geral', 3), `<c r="F${fim}" s="7"><f>SUM(F${ini}:F${fim - 1})</f></c>`]);
  add([]);
  add([txt(`A${fim + 2}`, 'Fornecedor: preencha o preço unitário de cada item e devolva para a Técnica.', 0)]);

  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>
<cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="2" width="46" customWidth="1"/><col min="3" max="3" width="11" customWidth="1"/><col min="4" max="4" width="12" customWidth="1"/><col min="5" max="5" width="16" customWidth="1"/><col min="6" max="6" width="16" customWidth="1"/></cols>
<sheetData>${linhas.join('')}</sheetData><pageSetup orientation="portrait" fitToWidth="1"/></worksheet>`;
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Solicitação" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', sheet],
    ['xl/styles.xml', ESTILOS],
  ]);
}
