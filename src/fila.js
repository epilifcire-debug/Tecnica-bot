import { config } from './config.js';
import { q } from './db.js';
import { normalizarTelefone } from './texto.js';

// Fila de saída: o servidor do Técnica põe aqui o código de recuperar senha; o bot envia com pausa.
export async function enfileirar({ telefone, texto, chave = null, origem = 'app', agendarPara = null }) {
  const fone = normalizarTelefone(telefone);
  const msg = String(texto ?? '').trim();
  if (!fone) throw Object.assign(new Error('telefone_invalido'), { status: 400 });
  if (!msg || msg.length > 4096) throw Object.assign(new Error('texto_invalido'), { status: 400 });
  const k = chave ? String(chave).slice(0, 200) : null;
  const { rows } = await q(
    `INSERT INTO saida(telefone, texto, chave, origem, agendado_para)
     VALUES ($1,$2,$3,$4,COALESCE($5::timestamptz, now()))
     ON CONFLICT (chave) DO UPDATE SET chave = excluded.chave
     RETURNING id, status, (xmax <> 0) AS repetida`,
    [fone, msg, k, String(origem).slice(0, 40), agendarPara],
  );
  return rows[0];
}

export async function reservarLote(n = config.fila.lote) {
  // Sobra de um envio interrompido (deploy no meio do envio) volta para a fila.
  await q(`UPDATE saida SET status='pendente' WHERE status='enviando' AND agendado_para < now() - interval '5 minutes'`);
  const { rows } = await q(
    `UPDATE saida SET status='enviando', tentativas = tentativas + 1, agendado_para = now()
     WHERE id IN (SELECT id FROM saida WHERE status='pendente' AND agendado_para <= now() ORDER BY agendado_para, id LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING id, telefone, texto, tentativas`,
    [n],
  );
  return rows;
}

export const marcarEnviado = (id) => q(`UPDATE saida SET status='enviado', enviado_em=now(), erro=NULL WHERE id=$1`, [id]);

export async function marcarFalha(item, erro) {
  const definitivo = erro === 'numero_sem_whatsapp' || item.tentativas >= 3;
  await q(
    `UPDATE saida SET status=$2, erro=$3, agendado_para = now() + ($4 || ' seconds')::interval WHERE id=$1`,
    [item.id, definitivo ? 'falhou' : 'pendente', String(erro).slice(0, 300), String(30 * 2 ** item.tentativas)],
  );
}

export async function resumo() {
  const { rows } = await q(`SELECT status, count(*)::int AS n FROM saida WHERE criado_em > now() - interval '24 hours' GROUP BY status`);
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

// As mensagens têm código de senha: depois de 1 dia não servem para nada e saem do banco.
export const faxina = () => q(`DELETE FROM saida WHERE status IN ('enviado','falhou') AND criado_em < now() - interval '1 day'`);
