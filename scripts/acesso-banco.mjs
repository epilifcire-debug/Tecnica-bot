// Cria (ou confere) o usuário do bot no Postgres efcsys, só com acesso à Técnica.
// Roda com um usuário administrador do banco, uma vez agora e de novo depois da migração da Técnica:
//   ADMIN_DATABASE_URL=postgres://admin:...@host/database node scripts/acesso-banco.mjs
// A senha do usuário do bot sai do DATABASE_URL do próprio bot. Nada de senha é impresso.
import pg from 'pg';

const admin = process.env.ADMIN_DATABASE_URL;
const bot = process.env.DATABASE_URL;
if (!admin || !bot) { console.error('Faltam ADMIN_DATABASE_URL e DATABASE_URL'); process.exit(1); }
const { username, password } = new URL(bot);
// Na Shard o proxy do Postgres só aceita usuário "<id do banco>.<nome>", por isso o nome vai sempre entre aspas.
const usuario = decodeURIComponent(username);
const senha = decodeURIComponent(password);
const papel = `"${usuario}"`;
const SCHEMA = process.env.DB_SCHEMA || 'tecnica_bot';
const TECNICA = process.env.TECNICA_SCHEMA || 'tecnica';
if (!/^([a-z0-9]+\.)?[a-z_][a-z0-9_]*$/.test(usuario) || ![SCHEMA, TECNICA].every((n) => /^[a-z_][a-z0-9_]*$/.test(n))) { console.error('Nome de usuário ou schema inválido'); process.exit(1); }
if (senha.length < 16) { console.error('A senha do DATABASE_URL do bot precisa de 16+ caracteres'); process.exit(1); }

// Só leitura, e só o que o bot responde (dashboard_resumo lê clientes, vistorias e laudos).
const TABELAS = ['obras', 'obra_etapas', 'rdos', 'tarefas', 'lancamentos', 'clientes', 'orcamentos', 'vistorias', 'laudos', 'materiais', 'material_movimentos', 'ordens_compra', 'oc_itens', 'solicitacoes_material', 'solicitacao_itens', 'cotacoes', 'cotacao_precos'];

const c = new pg.Client({ connectionString: admin, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
await c.connect();
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
try {
  await c.query('BEGIN');
  const existe = (await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [usuario])).rowCount;
  await c.query(`${existe ? 'ALTER' : 'CREATE'} ROLE ${papel} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD ${lit(senha)}`);
  const banco = (await c.query('SELECT current_database() AS d')).rows[0].d;
  await c.query(`GRANT CONNECT ON DATABASE "${banco}" TO ${papel}`);
  await c.query(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA} AUTHORIZATION ${papel}`);
  await c.query(`ALTER SCHEMA ${SCHEMA} OWNER TO ${papel}`);
  await c.query(`REVOKE CREATE ON SCHEMA public FROM ${papel}`).catch(() => {});

  const temTecnica = (await c.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [TECNICA])).rowCount;
  const feitas = [];
  if (temTecnica) {
    await c.query(`GRANT USAGE ON SCHEMA ${TECNICA} TO ${papel}`);
    for (const t of TABELAS) {
      const r = await c.query('SELECT relrowsecurity FROM pg_class WHERE relname = $1 AND relnamespace = $2::regnamespace', [t, TECNICA]);
      if (!r.rowCount) continue;
      await c.query(`GRANT SELECT ON ${TECNICA}.${t} TO ${papel}`);
      // O RLS da Técnica só libera os usuários do app; sem esta política o bot leria zero linhas, sem erro.
      await c.query(`DROP POLICY IF EXISTS bot_leitura ON ${TECNICA}.${t}`);
      await c.query(`CREATE POLICY bot_leitura ON ${TECNICA}.${t} FOR SELECT TO ${papel} USING (true)`);
      feitas.push(t);
    }
    // Limpeza de versões antigas (a OC do bot agora sai só a partir de uma cotação, logo abaixo).
    await c.query(`DROP POLICY IF EXISTS bot_requisicao ON ${TECNICA}.ordens_compra`).catch(() => {});
    await c.query(`DROP POLICY IF EXISTS bot_requisicao ON ${TECNICA}.oc_itens`).catch(() => {});
    // Escritas do bot (só estas): solicitação de material, cotação e OC em preparação (minuta), todas pelo WhatsApp.
    // 1) Solicitação de material (só insere, sempre "aberta" e origem whatsapp; gestor muda no app).
    if (feitas.includes('solicitacoes_material') && feitas.includes('solicitacao_itens')) {
      await c.query(`GRANT INSERT (obra_id, solicitante, origem, created_by, prazo_retorno, local_entrega, data_necessaria, observacoes) ON ${TECNICA}.solicitacoes_material TO ${papel}`);
      await c.query(`DROP POLICY IF EXISTS bot_solicitacao ON ${TECNICA}.solicitacoes_material`);
      await c.query(`CREATE POLICY bot_solicitacao ON ${TECNICA}.solicitacoes_material FOR INSERT TO ${papel}
        WITH CHECK (origem = 'whatsapp' AND status = 'aberta' AND created_by IS NULL)`);
      await c.query(`GRANT INSERT (solicitacao_id, ordem, descricao, unidade, quantidade, material_id) ON ${TECNICA}.solicitacao_itens TO ${papel}`);
      await c.query(`DROP POLICY IF EXISTS bot_solicitacao ON ${TECNICA}.solicitacao_itens`);
      await c.query(`CREATE POLICY bot_solicitacao ON ${TECNICA}.solicitacao_itens FOR INSERT TO ${papel}
        WITH CHECK (EXISTS (SELECT 1 FROM ${TECNICA}.solicitacoes_material s WHERE s.id = solicitacao_id AND s.origem = 'whatsapp' AND s.status = 'aberta'))`);
      feitas.push('solicitação de material');
    }
    // 2) Cotação: grava preços de fornecedor e passa a S.C de "aberta" para "em cotação" (só isso no status).
    if (feitas.includes('cotacoes') && feitas.includes('cotacao_precos')) {
      await c.query(`GRANT UPDATE (status) ON ${TECNICA}.solicitacoes_material TO ${papel}`);
      await c.query(`DROP POLICY IF EXISTS bot_cotacao ON ${TECNICA}.solicitacoes_material`);
      await c.query(`CREATE POLICY bot_cotacao ON ${TECNICA}.solicitacoes_material FOR UPDATE TO ${papel}
        USING (status IN ('aberta', 'em_cotacao')) WITH CHECK (status = 'em_cotacao')`);
      await c.query(`GRANT INSERT (solicitacao_id, fornecedor, contato, frete, prazo_entrega, condicao_pagamento, origem, created_by) ON ${TECNICA}.cotacoes TO ${papel}`);
      await c.query(`DROP POLICY IF EXISTS bot_cotacao ON ${TECNICA}.cotacoes`);
      await c.query(`CREATE POLICY bot_cotacao ON ${TECNICA}.cotacoes FOR INSERT TO ${papel} WITH CHECK (origem = 'whatsapp' AND created_by IS NULL)`);
      await c.query(`GRANT INSERT (cotacao_id, solicitacao_item_id, valor_unitario) ON ${TECNICA}.cotacao_precos TO ${papel}`);
      await c.query(`DROP POLICY IF EXISTS bot_cotacao ON ${TECNICA}.cotacao_precos`);
      await c.query(`CREATE POLICY bot_cotacao ON ${TECNICA}.cotacao_precos FOR INSERT TO ${papel}
        WITH CHECK (EXISTS (SELECT 1 FROM ${TECNICA}.cotacoes x WHERE x.id = cotacao_id AND x.origem = 'whatsapp'))`);
      feitas.push('cotação');
    }
    // 3) Ordem de compra: só em preparação (minuta), ligada a uma solicitação; não emite, não edita, não apaga.
    if (feitas.includes('ordens_compra') && feitas.includes('oc_itens') && (await c.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'ordens_compra' AND column_name = 'solicitacao_id'`, [TECNICA])).rowCount) {
      await c.query(`GRANT INSERT (obra_id, situacao, fornecedor_nome, objeto, solicitante, local_utilizacao, prazo_entrega_obs, forma_pagamento,
        referencia, fornecedor_contato, observacoes, solicitacao_id, created_by) ON ${TECNICA}.ordens_compra TO ${papel}`);
      await c.query(`DROP POLICY IF EXISTS bot_ordem ON ${TECNICA}.ordens_compra`);
      await c.query(`CREATE POLICY bot_ordem ON ${TECNICA}.ordens_compra FOR INSERT TO ${papel}
        WITH CHECK (situacao = 'rascunho' AND created_by IS NULL AND solicitacao_id IS NOT NULL)`);
      await c.query(`GRANT INSERT (oc_id, ordem, descricao, unidade, quantidade, valor_unitario, a_cotar) ON ${TECNICA}.oc_itens TO ${papel}`);
      await c.query(`DROP POLICY IF EXISTS bot_ordem ON ${TECNICA}.oc_itens`);
      await c.query(`CREATE POLICY bot_ordem ON ${TECNICA}.oc_itens FOR INSERT TO ${papel}
        WITH CHECK (EXISTS (SELECT 1 FROM ${TECNICA}.ordens_compra o WHERE o.id = oc_id AND o.situacao = 'rascunho' AND o.solicitacao_id IS NOT NULL))`);
      feitas.push('ordem de compra (minuta)');
    }
    const fn = await c.query(`SELECT p.oid::regprocedure::text AS f FROM pg_proc p WHERE p.proname = 'dashboard_resumo' AND p.pronamespace = $1::regnamespace`, [TECNICA]);
    for (const { f } of fn.rows) await c.query(`GRANT EXECUTE ON FUNCTION ${f} TO ${papel}`);
  }
  await c.query('COMMIT');
  console.log(`Usuário ${usuario}: ${existe ? 'senha conferida' : 'criado'} · schema ${SCHEMA} dele · ` +
    (temTecnica ? `leitura/escrita: ${feitas.join(', ')}` : `schema ${TECNICA} ainda não existe (rode de novo depois da migração)`));
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error(`Falhou: ${e.message}`);
  process.exitCode = 1;
} finally { await c.end(); }
