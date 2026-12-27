# Bot Técnica (WhatsApp do dono da Técnica Engenharia)
Status: aprovado (27/12) e em construção

## Problema e objetivo
O dono da Técnica Engenharia quer perguntar pelo WhatsApp, digitando ou mandando áudio, como estão as obras e o caixa, e receber a resposta na hora, sem abrir o app Técnica Gestão.

Deu certo quando: o dono manda "como tá a obra do Jardins?" (texto ou áudio) e recebe em segundos o andamento real daquela obra, lido do banco do Técnica; e qualquer outro número que escrever para o bot não recebe nada (nem o "visto").

## Fora do escopo (v1)
- O bot **não altera nada** no Técnica. Só lê.
- Só os números do dono (`DONO_TELEFONES`, 1 ou 2 números). Sem clientes, colaboradores, fornecedores ou grupos.
- Sem resposta em áudio, sem resumo automático diário, sem cadastro de números pelo painel, sem tela de histórico (tudo isso pode vir depois).
- IA para "conversar livre": opção, ver D3.

## Como funciona
1. O dono manda mensagem para o número próprio do bot.
2. **Primeiro de tudo** o bot confere o número contra `DONO_TELEFONES` (com e sem o nono dígito). Lista vazia = ninguém é atendido. Fora da lista: ignora em silêncio, sem "visto", sem baixar áudio; só grava no log "número não liberado" com o número mascarado (ajuda se o WhatsApp mandar o contato como `@lid` sem telefone).
3. Mensagem repetida (mesmo `msg.key.id`, o que acontece depois de reconectar) é ignorada: o bot guarda os últimos 500 ids em memória.
4. Áudio (`audioMessage`, também dentro de `ephemeralMessage`, ou `documentMessage` com mimetype `audio/*`): recusa sem baixar se passar de 5 MB (`fileLength`) ou de `AUDIO_MAX_SEGUNDOS` (padrão 180, quando o campo existe). Baixa só em memória, manda para a transcrição e responde "🎧 Entendi: <texto>". O áudio nunca é salvo.
5. O texto (digitado ou transcrito) vai para o **intérprete**: acha o assunto pelas palavras-chave (sem acento) e, se houver, a obra (nome aproximado entre as obras não canceladas, preferindo as em andamento).
6. Roda a consulta do assunto e responde curto, com os números do banco. Toda resposta sobre obra começa com o nome da obra que o bot achou. Sem dado: diz que não há.
7. Não entendeu: manda o menu dos assuntos. Duas obras parecidas: lista os nomes e pede para mandar o nome de novo (sem guardar estado).

Estados de erro: transcrição falhou → "Não consegui ouvir esse áudio, pode mandar de novo ou digitar?"; banco do Técnica fora → "O sistema da Técnica não respondeu agora, tenta em 1 minuto"; tabelas da Técnica ainda vazias/inexistentes (antes da migração) → "Ainda não estou ligado ao sistema da Técnica".

### Assuntos (o Eric escolhe os da v1)
| # | Assunto | Exemplo | Fonte |
|---|---|---|---|
| A | Resumo geral | "resumo", "como estão as obras" | RPC `dashboard_resumo(início do mês, hoje)` que o app já usa: obras em andamento e atrasadas, recebido, gastos, saldo, a receber, a pagar, vencido, tarefas vencidas, orçamentos enviados |
| B | Andamento de uma obra | "como tá a obra Jardins" | `obras` (status, progresso, previsão), etapa atual = primeira de `obra_etapas` por `ordem` que não esteja concluída, último `rdos` (data, efetivo, serviços, ocorrências), nº de `tarefas` abertas |
| E | Contas da semana | "o que vence essa semana" | `lancamentos` pendentes vencidos + próximos 7 dias (até 10 itens, total no fim) |
| F | Agenda | "agenda de amanhã" | `compromissos` do dia não concluídos |
| G | Compras pendentes (depois) | "ordens de compra em aberto" | `ordens_compra` + `oc_pagamentos` |
| H | Estoque baixo (depois) | "falta material?" | `materiais` com `estoque_atual <= estoque_minimo` |
| K | Resumo automático às 07:00 (depois) | — | A + E + F |

**Aprovado pelo Eric (27/12): A, B, E e materiais (H ampliado), sem agenda e sem IA.** Materiais: `estoque` (no mínimo), `estoque de <nome>` (nome parecido serve; se houver mais de um, lista numerada e o dono responde o número; vale por 10 min) e `materiais da obra <nome>` (saídas de estoque em 30 dias + últimas ordens de compra). Obra ambígua usa a mesma lista numerada. O financeiro do mês (recebido/gastos/saldo) já vem no A, e o último RDO já vem no B.

### Painel (PWA)
O do bot leve, enxuto: login (usuário ou e-mail + senha, Eric como Admin Master por env), QR para parear, status da conexão, botão "novo QR" e "desconectar". Visual do Técnica (preto/perolado), versão `v*.*.*` abaixo do "by: efcsys" no login e no painel, 404/erro/offline/aviso de nova versão com a identidade do Técnica. Transição de login `cortina` (mesma marca do app Técnica, que já tem `cortina` sugerida).

## Dados e permissões
Decisão do Eric (27/12): tudo no Postgres `efcsys` da Shard, a Técnica em schemas só dela, e o bot com um usuário que só enxerga a Técnica, mais nada. Combinado com o plano da migração (`docs/projetos/banco-shard.md`, ramo `shard-postgres` do tecnica-gestao): dados no schema `tecnica`, usuário do bot `tecnica_bot`.
- **Uma só conexão:** `DATABASE_URL` com o usuário `tecnica_bot` (login, sem superusuário). Ele é dono só do schema `tecnica_bot`, onde ficam as 2 tabelas do bot (`wa_auth` = sessão do WhatsApp, `wa_estado` = status) e, se o Eric quiser o código de senha pelo WhatsApp (D7), a fila `saida`. No schema `tecnica` tem só `USAGE` + `SELECT` nas tabelas da lista. Não tem acesso a nenhum outro schema do efcsys (`REVOKE` em `public` e nos outros apps).
- **RLS:** o schema `tecnica` mantém o RLS da migração (políticas para `tecnica_autenticado`). Um `GRANT SELECT` sozinho devolveria **zero linhas sem erro**, então o `scripts/acesso-banco.mjs` (roda com usuário admin, idempotente) cria `policy bot_leitura ... for select to tecnica_bot using (true)` em `obras, obra_etapas, rdos, tarefas, lancamentos, clientes, orcamentos, vistorias, laudos, materiais, material_movimentos, ordens_compra, oc_itens` e `GRANT EXECUTE` em `tecnica.dashboard_resumo`. Nada de `profiles`, `user_roles`, `login_tentativas`, `audit_log`, `oc_assinaturas` nem `tecnica_auth`/`tecnica_storage`. Roda depois da cópia da migração.
- Conexão com `TimeZone=America/Sao_Paulo`, para o `current_date` do `dashboard_resumo` virar o dia no horário de Aracaju. Datas de "hoje/semana/amanhã" saem do Node já no fuso.
- Pool com `on('error')` (queda do banco não derruba o processo), no máximo 3 conexões e `statement_timeout` de 5 s nas consultas da Técnica.

## Onde mexer
Repositório novo `tecnica-bot` (criado pelo Eric), copiado do `bot-whatsapp-leve` v0.3.0 (Baileys 7.2.4, pg, qrcode; sem navegador).

Reaproveitado como está: `auth-state.js`, `trava.js`, `painel-auth.js`, `log.js`, `db.js` (+ `on('error')`), `texto.js` (`normalizar`, `semNonoDigito`, `tempoDigitando`), PWA do painel.

Alterado:
- `src/whatsapp.js`: filtro de liberados antes do "visto"; lista vazia = ninguém; tira `responderLigado` e o timer da fila; trata áudio antes do `if (!texto) continue`; dedupe por id.
- `src/http.js`: mantém `/api/enviar` (D7); tira `/api/teste`, `/api/status`, `/api/regras`, `/api/fila`, horário e versões; `ipDe` passa a usar o **último** valor do `x-forwarded-for` (o que o proxy da Shard põe) e ganha limite geral de 20 tentativas erradas por 15 min.
- `src/schema.js`: só `wa_auth` e `wa_estado`. `src/index.js`: sem `salvarVersao`. `src/config.js`: variáveis novas abaixo.
- `public/app.js` e `index.html`: só login, QR e status.

Removido: `regras.js`, `horario.js`, `versoes.js` (e `fila.js` + `/api/enviar` só se D7 ficar para depois), `test/regras.test.js`, `test/horario.test.js`, `AUTO_REPLY_ENABLED`, `REPLY_ONLY_TO`.

Novo:
- `src/transcricao.js`: `POST https://api.groq.com/openai/v1/audio/transcriptions` com `FormData` (arquivo `audio.ogg`, `model=whisper-large-v3-turbo`, `language=pt`, `response_format=text`), timeout 30 s, 1 nova tentativa.
- `src/interprete.js` (puro, com teste): texto + lista de obras → `{ assunto, obra | candidatas }`.
- `src/consultas.js`: uma função por assunto.
- `src/respostas.js` (puro, com teste): dados → texto (R$ 1.234,56, dd/mm).

Variáveis: `DATABASE_URL` (usuário `tecnica_bot`), `DATABASE_SSL`, `DB_SCHEMA=tecnica_bot`, `TECNICA_SCHEMA=tecnica`, `GROQ_API_KEY`, `DONO_TELEFONES`, `PAINEL_USUARIO`, `PAINEL_EMAIL`, `PAINEL_SENHA`, `SESSION_SECRET`, `AUDIO_MAX_SEGUNDOS`, `TZ_BOT=America/Sao_Paulo`, `NODE_OPTIONS`, e para D7 `API_TOKEN` (= `BOT_INTEGRACAO_TOKEN` do Técnica) e `SEND_ENABLED`.

Shard: app `bot-tecnica`, subdomínio `bottecnica`, ligado à `main`, **256 MB** (o bot leve usou ~130 MB no teste e o bot da Agenda roda com ~90 MB; o plano tem 1 GB livre e a migração do banco do Técnica pode precisar de parte dele). Sobe para 512 MB se os logs mostrarem pressão de memória.

## Decisões
- **D1 Transcrição: Groq `whisper-large-v3-turbo`.** US$ 0,04 por hora de áudio (cobra no mínimo 10 s por áudio): 30 áudios por dia dá uns US$ 0,10 por mês. Aceita OGG (nota de voz do WhatsApp) e português. Descartadas: OpenAI `gpt-4o-mini-transcribe` (cobra por token, sai várias vezes mais caro) e Whisper rodando no próprio app (não cabe em 256 MB). Chave `GROQ_API_KEY`, criada pelo Eric em console.groq.com.
- **D2 Transcrever e ler o texto** (escolha do Eric).
- **D3 Intérprete sem IA na v1** (proposta; decisão do Eric): palavras-chave + nome aproximado da obra. Custo zero e o número respondido é sempre o do banco. Ponto fraco: frase muito solta cai no menu. Alternativa: uma IA pequena só escolhe qual das consultas fixas rodar (nunca escreve número), com custo por mensagem. Liga depois sem refazer nada.
- **D4 Aplicação própria na Shard** (escolha do Eric).
- **D5 Só leitura e só o dono:** filtro obrigatório antes de qualquer coisa e usuário de banco sem escrita.
- **D7 Código de recuperar senha pelo WhatsApp** (aprovado; regra do Eric para app com bot; o plano da migração já deixa `BOT_URL`/`BOT_INTEGRACAO_TOKEN` prontos no app): o bot mantém do bot leve a rota `POST /api/enviar` com token e a fila `saida`, usadas **só** pelo servidor do Técnica para mandar o código de 6 números. Essa é a única mensagem que o bot manda para quem não é o dono. Se o Eric preferir deixar para depois, a rota e a fila saem da v1.
- **D6 Cortes da revisão:** sem C separado (vai no B), (o estado "responda 1/2" voltou a pedido do Eric, em memória, 10 min), sem números pelo painel, sem tela de histórico, sem resumo automático na v1. Menos código e menos tabela para o primeiro teste com o dono.

## Riscos e como voltar atrás
- **Banimento do número (Baileys não é oficial):** chip dedicado; o bot só responde quem está na lista e nunca inicia conversa na v1.
- **Transcrição errada do nome da obra:** "Entendi: …" + nome da obra achada no começo da resposta; na dúvida, lista as parecidas.
- **Banco ainda migrando:** o bot sobe e responde "ainda não estou ligado"; o SQL de leitura roda no banco novo depois da migração.
- **Groq fora do ar ou chave errada:** áudio pede para digitar; texto continua.
- **Painel:** quem entra nele não vê dados do Técnica (só QR e status), mas pode desparear o número; por isso o freio de senha corrigido.
- Voltar atrás: parar/apagar o app na Shard, dropar o schema `tecnica_bot`, as policies `bot_leitura` e o usuário `tecnica_bot`. Nada no Técnica muda.

## Testes de aceite
1. Número fora da lista manda "resumo" → nada acontece, nem "visto" (teste unitário do filtro + teste real).
2. `DONO_TELEFONES` vazio → ninguém recebe resposta.
3. Dono manda "resumo" → números iguais aos do Dashboard do app no mesmo dia.
4. Dono manda áudio "como tá a obra jardins" → "Entendi: …" e andamento começando pelo nome da obra.
5. Nome que bate com 2 obras → bot lista as duas e pede o nome.
6. Áudio acima de 5 MB ou de 180 s → pede mais curto sem chamar a transcrição.
7. `GROQ_API_KEY` errada → áudio recebe "não consegui ouvir", texto funciona.
8. Banco do Técnica cai com o bot ligado → mensagem de "não respondeu", processo continua de pé.
9. Mesma mensagem entregue 2 vezes → 1 resposta só.
10. Com `tecnica_bot`: `select count(*) from obras` > 0 e `update obras ...` dá erro de permissão.
11. Reiniciar o app → não pede QR de novo.
12. Memória do app abaixo de 200 MB depois de 1 h ligado.
13. 21 tentativas de senha erradas no painel trocando o `x-forwarded-for` → bloqueado.

## Revisão dos peixinhos (rodada 1, 3 revisores)
- RLS esconde tudo do usuário de leitura (3×, BLOQUEIA) → corrigida: policies `for select to tecnica_bot` + `GRANT EXECUTE` + teste 10. Escolhido policy em vez de `BYPASSRLS` (não pede superusuário e limita às tabelas da lista).
- Filtro do bot base libera todos com lista vazia e dá "visto" antes do filtro (3×) → corrigida (passo 2, testes 1 e 2).
- Remoções incompletas (regras/fila/horário usados em http, schema, versoes, index, app.js, testes) → corrigida em "Onde mexer".
- Reaproveitar `dashboard_resumo` em vez de escrever SQL → aceita (assunto A).
- `x-forwarded-for` forjável no freio de senha → corrigida (teste 13).
- Áudio como documento sem `seconds`, memória → corrigida (limite por `fileLength` e mimetype).
- Mensagem repetida após reconexão → corrigida (dedupe, teste 9).
- Pool sem `on('error')` derruba o processo → corrigida.
- Fuso: `current_date` em UTC → corrigida (TimeZone na conexão; datas do Node no fuso; variável é `TZ_BOT`).
- Resumo das 07:00 dobrado/contradição do K → resolvida cortando o K da v1.
- Schema do bot indefinido → resolvida: só `wa_auth` e `wa_estado`.
- `@lid` sem telefone ignora o dono em silêncio → log mascarado de "não liberado"; validar no pareamento real.
- Etapa atual / onde procurar a obra / endpoint do Groq / `oc_pagamentos` → definidos acima (G fica para depois).
- Cortes sugeridos (K, números no painel, C, estado 1/2, tela de histórico) → aceitos. Corte do F → **decisão do Eric**.
