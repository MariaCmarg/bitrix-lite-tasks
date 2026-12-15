# Eu deveria poder altera isto sem vc aprovar?

Gestão de tarefas e projetos em quadro Kanban — painel ligado ao Supabase e
quadro de demonstração com persistência local.

## Páginas

| Arquivo        | Origem dos dados | Descrição                                        |
| -------------- | ---------------- | ------------------------------------------------ |
| `index.html`   | Supabase         | Painel com login (tabela `tarefas`)              |
| `kanban.html`  | `localStorage`   | Quadro de demonstração, sem autenticação         |

As duas páginas compartilham a mesma interface (filtros, cartões, modal de
CRUD e arraste entre colunas) através de `js/board-view.js`.

## Estrutura

```
index.html            painel principal (login + quadro Supabase)
kanban.html           quadro de demonstração (localStorage)
css/base.css          tokens, reset, topbar, filtros, formulários, modal
css/kanban.css        quadro, colunas, cartões, tags, estados de arraste
js/config.js          URL/chave do Supabase, tabela e chave de storage
js/supabase-service.js  auth + CRUD da tabela `tarefas` + realtime
js/board-view.js      camada de UI compartilhada (render, filtros, CRUD)
js/app.js             controlador do painel (login + adapter do Supabase)
js/kanban-app.js      controlador do quadro demo (adapter localStorage)
favicon.svg           ícone do site
vercel.json           configuração de deploy estático
```

## Requisitos

- Um projeto Supabase com a tabela `tarefas`:

  | coluna       | tipo                    |
  | ------------ | ----------------------- |
  | `id`         | uuid (PK, default)     |
  | `titulo`     | text                    |
  | `responsavel`| text                    |
  | `prazo`      | date                    |
  | `prioridade` | text                    |
  | `status`     | text                    |
  | `criado_em`  | timestamptz (default)   |

- A política de RLS deve liberar `select`, `insert`, `update` e `delete`
  para os usuários autenticados, e a tabela precisa estar habilitada para
  Realtime (`supabase_realtime`).

## Rodar localmente

Sirva a pasta por HTTP (o projeto usa módulos do Supabase via CDN e não
funciona bem aberto como `file://`):

```bash
npx serve .
# ou
python -m http.server 8000
```

Depois abra `http://localhost:8000/index.html`.

## Validar

Suíte de smoke test headless (Chrome + CDP), sem dependências externas:

```bash
node .validation/smoke.mjs .
```

Ela sobe um servidor estático, executa o Chrome sem interface e valida:

- ausência de erros de console, exceções e requisições com falha (inclusive
  o favicon) em ambas as páginas;
- filtros de status, responsável, prazo, prioridade e busca;
- CRUD completo (criar, editar, mover, excluir) e arraste entre colunas;
- renderização sem XSS (título com HTML deve virar texto, não markup);
- o fluxo do Supabase com `id` UUID, usando um mock do cliente.

## Deploy (Vercel)

Projeto estático, sem build:

```bash
vercel --prod
```

O `vercel.json` define `outputDirectory: "."` e regras de cache para
`favicon.svg`, `css/` e `js/`. O arquivo `.vercelignore` mantém os artefatos
de validação fora do deploy.
