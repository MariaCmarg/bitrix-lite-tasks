/* ==========================================================================
   Bitrix-Lite · kanban-app.js
   Controlador do quadro de demonstração (kanban.html).

   Mesma interface e mesmas regras do painel principal, mas a persistência
   é local (localStorage), sem exigir autenticação nem backend.
   ========================================================================== */
(function () {
  "use strict";

  const STORAGE_KEY =
    (window.BITRIX_CONFIG && window.BITRIX_CONFIG.STORAGE_KEY_TAREFAS) ||
    "bitrix_lite_kanban_tasks_v1";

  /* Tarefas iniciais do quadro de demonstração. */
  function dataRelativa(dias) {
    const data = new Date();
    data.setDate(data.getDate() + dias);
    return window.BitrixBoard.paraISO(data);
  }

  const TAREFAS_PADRAO = [
    {
      id: "t-1",
      titulo: "Definir escopo da sprint",
      descricao: "Alinhar prioridades da semana com o time.",
      responsavel: "Maria Clara",
      prazo: dataRelativa(2),
      prioridade: "alta",
      status: "todo"
    },
    {
      id: "t-2",
      titulo: "Criar protótipo do painel",
      descricao: "Ajustar cartões e espaçamento das colunas.",
      responsavel: "César",
      prazo: dataRelativa(4),
      prioridade: "media",
      status: "doing"
    },
    {
      id: "t-3",
      titulo: "Configurar repositório do projeto",
      descricao: "Estrutura inicial de pastas e README.",
      responsavel: "Equipe",
      prazo: dataRelativa(-1),
      prioridade: "baixa",
      status: "done"
    }
  ];

  /* Repara textos que ficaram com encoding duplo (ex.: "CÃ©sar"),
     gravados por versões anteriores da página. */
  function corrigirEncoding(texto) {
    if (typeof texto !== "string" || !/[ÃÂ]/.test(texto)) return texto;
    try {
      const bytes = new Uint8Array(
        Array.prototype.map.call(texto, function (caractere) {
          return caractere.charCodeAt(0) & 0xff;
        })
      );
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (erro) {
      return texto;
    }
  }

  function normalizarTarefa(tarefa) {
    const origem = tarefa || {};
    return {
      id: origem.id,
      titulo: corrigirEncoding(String(origem.titulo == null ? "" : origem.titulo)),
      descricao: corrigirEncoding(String(origem.descricao == null ? "" : origem.descricao)),
      responsavel: corrigirEncoding(String(origem.responsavel == null ? "Equipe" : origem.responsavel)),
      prazo: origem.prazo == null ? "" : String(origem.prazo),
      prioridade: origem.prioridade == null ? "media" : String(origem.prioridade),
      status: origem.status == null ? "todo" : String(origem.status)
    };
  }

  function lerTarefas() {
    try {
      const bruto = window.localStorage.getItem(STORAGE_KEY);
      if (!bruto) {
        gravarTarefas(TAREFAS_PADRAO);
        return TAREFAS_PADRAO.map(normalizarTarefa);
      }
      const parsed = JSON.parse(bruto);
      if (!Array.isArray(parsed)) return TAREFAS_PADRAO.map(normalizarTarefa);
      return parsed.map(normalizarTarefa);
    } catch (erro) {
      console.warn("[bitrix-lite] não foi possível ler o armazenamento local:", erro);
      return TAREFAS_PADRAO.map(normalizarTarefa);
    }
  }

  function gravarTarefas(lista) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lista));
      return true;
    } catch (erro) {
      console.warn("[bitrix-lite] não foi possível gravar no armazenamento local:", erro);
      return false;
    }
  }

  let tarefas = lerTarefas();

  const adapter = {
    list: function () {
      return tarefas.map(function (tarefa) {
        return Object.assign({}, tarefa);
      });
    },

    create: function (dados) {
      const nova = normalizarTarefa(
        Object.assign({}, dados, {
          id: "t-" + Date.now() + "-" + Math.floor(Math.random() * 1000)
        })
      );
      tarefas = tarefas.concat([nova]);
      gravarTarefas(tarefas);
      return nova;
    },

    update: function (id, dados) {
      let atualizada = null;
      tarefas = tarefas.map(function (tarefa) {
        if (String(tarefa.id) !== String(id)) return tarefa;
        atualizada = normalizarTarefa(Object.assign({}, tarefa, dados, { id: tarefa.id }));
        return atualizada;
      });
      gravarTarefas(tarefas);
      return atualizada;
    },

    remove: function (id) {
      tarefas = tarefas.filter(function (tarefa) {
        return String(tarefa.id) !== String(id);
      });
      gravarTarefas(tarefas);
    }
  };

  function iniciar() {
    try {
      const quadro = window.BitrixBoard.criar({ adapter: adapter });
      quadro.init();
      quadro.recarregar();
    } catch (erro) {
      console.error("[bitrix-lite] falha ao iniciar o quadro:", erro);
      window.BitrixBoard.toast(
        "Não foi possível carregar o quadro: " + (erro && erro.message ? erro.message : erro),
        "erro"
      );
    }
  }

  iniciar();
})();
