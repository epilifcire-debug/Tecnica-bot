# Bot Técnica

Bot de WhatsApp do dono da **Técnica Engenharia**. Ele pergunta por texto ou por áudio e o bot responde com os dados do sistema Técnica Gestão, só lendo.

- **Áudio:** vira texto no Groq (`whisper-large-v3-turbo`, português) e o bot responde "🎧 Entendi: …" antes da resposta.
- **Assuntos:** `resumo` (obras e caixa do mês, mesma conta do Dashboard), `obra <nome>` (andamento, etapa, último diário, tarefas), `contas` (vencidas e próximos 7 dias), `estoque` (materiais no mínimo), `estoque de <material>` e `materiais da obra <nome>`. Nome parecido serve; se tiver mais de um, o bot manda lista numerada e o dono responde com o número.
- **Só o dono:** quem não está em `DONO_TELEFONES` fica sem resposta e sem "visto". Lista vazia = ninguém.
- **Só a Técnica:** usuário de banco `<id do banco>.tecnica_bot` (o proxy da Shard exige o prefixo), dono só do schema `tecnica_bot` (sessão do WhatsApp e fila) e com leitura em 13 tabelas do schema `tecnica`.
- **Código de senha:** `POST /api/enviar` (`Authorization: Bearer API_TOKEN`, corpo `{ telefone, texto, chave }`) para o servidor do Técnica mandar o código de 6 números. Liga com `SEND_ENABLED=true`.
- Leve: Baileys sem navegador, sessão no Postgres (reinício não pede QR), 256 MB na Shard.

Projeto e decisões: `docs/projetos/bot-tecnica.md`.

## Variáveis
Ver `.env.example` (só nomes e para que servem; valores ficam no painel da Shard).

## Usuário do banco
Rodar com um usuário administrador do Postgres, agora e de novo depois da migração da Técnica para a Shard (é idempotente):

```
ADMIN_DATABASE_URL=postgres://ADMIN:SENHA@host:5432/database DATABASE_URL=<a do bot> npm run acesso-banco
```

## Publicar (Shard Cloud)
App Node ligado à `main` deste repositório (`.shardcloud`: comando `exec node --max-semi-space-size=2 --max-old-space-size=96 src/index.js` (o exec deixa o aviso de encerrar chegar ao Node), 256 MB; a primeira opção encolhe a área de objetos novos do Node e corta uns 30 MB, a segunda põe teto de 96 MB na memória do Node, porque o chip recebe muitas conversas e ela subia a uns 90 MB em 6 h), reinício automático a cada deploy. Na Shard ele roda **sem publicação web** (assim cabe em 256 MB), então o pareamento é por código: pôr o número do chip em `PAREAR_NUMERO`, ler no log a linha `CÓDIGO DE PAREAMENTO` e digitar no WhatsApp do bot em Aparelhos conectados → Conectar com número de telefone. O painel em `/` funciona se um dia a publicação web for ligada.

## Testes
`npm test` (com `TEST_DATABASE_URL` apontando para um Postgres de teste, roda também os testes de banco).

by: [efcsys](https://www.efcsys.com)
