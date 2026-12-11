/* ==========================================================================
   Bitrix-Lite · board-view.js
   Quadro Kanban compartilhado: renderização das colunas, cartões, filtros,
   arraste entre colunas e o modal de CRUD.

   A camada de dados é injetada via `adapter`:
     adapter.list()            -> Promise<Task[]>
     adapter.create(tarefa)    -> Promise<Task>
     adapter.update(id, tarefa)-> Promise<Task>
     adapter.remove(id)        -> Promise<void>
     adapter.subscribe(cb)     -> função de cancelamento (opcional)

   Usado por index.html (adapter Supabase) e kanban.html (adapter localStorage).
   ========================================================================== */
(function (global) {
  "use strict";

  const doc = global.document;

  const STATUS = [
    { valor: "todo", rotulo: "A Fazer" },
    { valor: "doing", rotulo: "Em Andamento" },
    { valor: "done", rotulo: "Concluído" }
  ];

  const PRIORIDADES = ["baixa", "media", "alta"];

  const RESPONSAVEIS_PADRAO = ["Maria Clara", "César", "Equipe"];

  /* ---------------- Datas (sempre em horário local) ---------------- */

  /* toISOString() converte para UTC e pode "pular" um dia em fusos negativos
     (ex.: Brasil UTC-3). Montamos a data a partir dos componentes locais. */
  function paraISO(data) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");
    return `${ano}-${mes}-${dia}`;
  }

  function hojeISO() {
    return paraISO(new Date());
  }

  function deISO(iso) {
    const partes = String(iso || "").split("-").map(Number);
    return new Date(partes[0] || 1970, (partes[1] || 1) - 1, partes[2] || 1);
  }

  function somarDias(iso, dias) {
    const data = deISO(iso);
    data.setDate(data.getDate() + dias);
    return paraISO(data);
  }

  function formatarDataBR(iso) {
    if (!iso) return "";
    const partes = String(iso).split("-");
    if (partes.length !== 3) return String(iso);
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }

  function estaAtrasada(prazo, status) {
    if (!prazo || status === "done") return false;
    return String(prazo) < hojeISO();
  }

  /* ---------------- Utilidades ---------------- */

  function texto(valor) {
    return valor == null ? "" : String(valor);
  }

  function normalizarPrioridade(valor) {
    const v = texto(valor).toLowerCase();
    return PRIORIDADES.indexOf(v) !== -1 ? v : "media";
  }

  function normalizarStatus(valor) {
    const v = texto(valor).toLowerCase();
    for (let i = 0; i < STATUS.length; i++) {
      if (STATUS[i].valor === v) return v;
    }
    return "todo";
  }

  function iniciais(nome) {
    const partes = texto(nome).trim().split(/\s+/).filter(Boolean);
    if (!partes.length) return "?";
    return partes
      .slice(0, 2)
      .map(function (parte) {
        return parte.charAt(0).toUpperCase();
      })
      .join("");
  }

  function mensagemDeErro(erro) {
    if (!erro) return "Ocorreu um erro inesperado.";
    if (typeof erro === "string") return erro;
    if (erro.message) return erro.message;
    return "Ocorreu um erro inesperado.";
  }

  /* ---------------- Avisos (toast) ---------------- */

  function mostrarToast(mensagem, tipo) {
    const area = doc.getElementById("toast-area");
    if (!area) return;

    const item = doc.createElement("div");
    item.className = "toast " + (tipo || "info");
    item.setAttribute("role", tipo === "erro" ? "alert" : "status");
    item.textContent = mensagem;

    area.appendChild(item);

    global.setTimeout(function () {
      item.classList.add("is-out");
      global.setTimeout(function () {
        if (item.parentNode) item.parentNode.removeChild(item);
      }, 220);
    }, 3600);
  }

  /* ---------------- Filtros ---------------- */

  function criteriosPrazo(criterio, prazo, hoje, status) {
    if (criterio === "sem_prazo") return !prazo;
    if (!prazo) return false;
    /* Tarefa concluída não está "atrasada" — mesma regra do selo vermelho. */
    if (criterio === "vencidas") return prazo < hoje && status !== "done";
    if (criterio === "hoje") return prazo === hoje;
    if (criterio === "semana") return prazo >= hoje && prazo <= somarDias(hoje, 7);
    return true;
  }

  /* ---------------- Quadro ---------------- */

  function criarQuadro(opcoes) {
    const adapter = opcoes.adapter;

    const el = {
      listas: {
        todo: doc.getElementById("list-todo"),
        doing: doc.getElementById("list-doing"),
        done: doc.getElementById("list-done")
      },
      contadores: {
        todo: doc.getElementById("count-todo"),
        doing: doc.getElementById("count-doing"),
        done: doc.getElementById("count-done")
      },
      colunas: Array.prototype.slice.call(doc.querySelectorAll(".kanban-col")),
      modal: doc.getElementById("modal-tarefa"),
      modalTitulo: doc.getElementById("modal-titulo"),
      form: doc.getElementById("form-tarefa"),
      campoId: doc.getElementById("tarefa-id"),
      campoTitulo: doc.getElementById("titulo"),
      campoDescricao: doc.getElementById("descricao"),
      campoResponsavel: doc.getElementById("responsavel"),
      campoPrazo: doc.getElementById("prazo"),
      campoPrioridade: doc.getElementById("prioridade"),
      campoStatus: doc.getElementById("status"),
      btnNova: doc.getElementById("btn-nova-tarefa"),
      btnCancelar: doc.getElementById("btn-cancelar"),
      btnFechar: doc.getElementById("btn-fechar-modal"),
      btnLimpar: doc.getElementById("btn-limpar-filtros"),
      filtroBusca: doc.getElementById("filtro-busca"),
      filtroStatus: doc.getElementById("filtro-status"),
      filtroResponsavel: doc.getElementById("filtro-responsavel"),
      filtroPrioridade: doc.getElementById("filtro-prioridade"),
      filtroPrazo: doc.getElementById("filtro-prazo"),
      resumo: doc.getElementById("filtro-resumo")
    };

    const ausentes = ["todo", "doing", "done"].filter(function (status) {
      return !el.listas[status] || !el.contadores[status];
    });

    if (ausentes.length) {
      throw new Error(
        "HTML do quadro incompleto: colunas ausentes (" + ausentes.join(", ") + ")."
      );
    }

    let tarefas = [];
    let tarefaEmEdicao = null;
    let arrastandoId = null;
    let carregando = false;

    /* ---------------- Carregamento ---------------- */

    function definirCarregando(ativo) {
      carregando = ativo;
      doc.body.classList.toggle("is-loading", ativo);
    }

    async function recarregar() {
      definirCarregando(true);
      try {
        const lista = await adapter.list();
        tarefas = Array.isArray(lista) ? lista.map(normalizarTarefa) : [];
        atualizarOpcoesResponsavel();
        render();
      } catch (erro) {
        mostrarToast(mensagemDeErro(erro), "erro");
        tarefas = [];
        render();
      } finally {
        definirCarregando(false);
      }
    }

    function normalizarTarefa(bruta) {
      const origem = bruta || {};
      return {
        id: origem.id,
        titulo: texto(origem.titulo),
        descricao: texto(origem.descricao),
        responsavel: texto(origem.responsavel) || "Equipe",
        prazo: texto(origem.prazo),
        prioridade: normalizarPrioridade(origem.prioridade),
        status: normalizarStatus(origem.status)
      };
    }

    /* Mantém o filtro e o formulário com todos os responsáveis existentes
       (inclusive os que só existem no banco).

       O filtro tem a opção "Todos os responsáveis"; o campo do formulário
       NÃO — lá, "todos" seria um responsável inválido. */
    function atualizarOpcoesResponsavel() {
      const conhecidos = RESPONSAVEIS_PADRAO.slice();
      tarefas.forEach(function (tarefa) {
        if (tarefa.responsavel && conhecidos.indexOf(tarefa.responsavel) === -1) {
          conhecidos.push(tarefa.responsavel);
        }
      });

      [
        { elemento: el.filtroResponsavel, cabecalho: "Todos os responsáveis" },
        { elemento: el.campoResponsavel, cabecalho: null }
      ].forEach(function (item) {
        const select = item.elemento;
        if (!select) return;

        const selecionado = select.value;
        select.textContent = "";

        if (item.cabecalho) {
          const opcaoTodos = doc.createElement("option");
          opcaoTodos.value = "todos";
          opcaoTodos.textContent = item.cabecalho;
          select.appendChild(opcaoTodos);
        }

        conhecidos.forEach(function (nome) {
          const opcao = doc.createElement("option");
          opcao.value = nome;
          opcao.textContent = nome;
          select.appendChild(opcao);
        });

        /* Preserva a seleção atual quando ela ainda existe. */
        const existe = Array.prototype.some.call(select.options, function (opcao) {
          return opcao.value === selecionado;
        });
        select.value = existe ? selecionado : item.cabecalho ? "todos" : conhecidos[0];
      });
    }

    /* ---------------- Renderização ---------------- */

    function filtrosAtivos() {
      return {
        busca: texto(el.filtroBusca && el.filtroBusca.value).trim().toLowerCase(),
        status: (el.filtroStatus && el.filtroStatus.value) || "todos",
        responsavel: (el.filtroResponsavel && el.filtroResponsavel.value) || "todos",
        prioridade: (el.filtroPrioridade && el.filtroPrioridade.value) || "todas",
        prazo: (el.filtroPrazo && el.filtroPrazo.value) || "todos"
      };
    }

    function temFiltroAtivo(filtros) {
      return Boolean(
        filtros.busca ||
          filtros.status !== "todos" ||
          filtros.responsavel !== "todos" ||
          filtros.prioridade !== "todas" ||
          filtros.prazo !== "todos"
      );
    }

    function aplicarFiltros(lista) {
      const filtros = filtrosAtivos();
      const hoje = hojeISO();

      return lista.filter(function (tarefa) {
        if (filtros.busca) {
          const alvo = (tarefa.titulo + " " + tarefa.descricao + " " + tarefa.responsavel).toLowerCase();
          if (alvo.indexOf(filtros.busca) === -1) return false;
        }
        if (filtros.status !== "todos" && tarefa.status !== filtros.status) return false;
        if (filtros.responsavel !== "todos" && tarefa.responsavel !== filtros.responsavel) return false;
        if (filtros.prioridade !== "todas" && tarefa.prioridade !== filtros.prioridade) return false;
        if (filtros.prazo !== "todos" && !criteriosPrazo(filtros.prazo, tarefa.prazo, hoje, tarefa.status)) return false;
        return true;
      });
    }

    function render() {
      const visiveis = aplicarFiltros(tarefas);
      const filtros = filtrosAtivos();
      const ativo = temFiltroAtivo(filtros);

      STATUS.forEach(function (status) {
        const lista = el.listas[status.valor];
        const contador = el.contadores[status.valor];
        const totalDaColuna = tarefas.filter(function (t) {
          return t.status === status.valor;
        });
        const visiveisDaColuna = visiveis.filter(function (t) {
          return t.status === status.valor;
        });

        contador.textContent = ativo
          ? visiveisDaColuna.length + "/" + totalDaColuna.length
          : String(totalDaColuna.length);
        contador.classList.toggle("is-filtered", ativo);
        contador.title = ativo
          ? "Tarefas visíveis / total na coluna"
          : "Tarefas na coluna";

        lista.textContent = "";

        if (!visiveisDaColuna.length) {
          lista.appendChild(criarEstadoVazio(ativo, totalDaColuna.length));
          return;
        }

        visiveisDaColuna.forEach(function (tarefa) {
          lista.appendChild(criarCartao(tarefa));
        });
      });

      if (el.resumo) {
        el.resumo.textContent = ativo
          ? "Exibindo " + visiveis.length + " de " + tarefas.length + " tarefas"
          : tarefas.length + " tarefas";
      }
    }

    function criarEstadoVazio(filtroAtivo, total) {
      const vazio = doc.createElement("div");
      vazio.className = "empty-state";
      vazio.textContent = filtroAtivo && total > 0
        ? "Nenhuma tarefa corresponde aos filtros"
        : "Nenhuma tarefa nesta coluna";
      return vazio;
    }

    function criarCartao(tarefa) {
      const cartao = doc.createElement("article");
      cartao.className = "task-card";
      cartao.draggable = true;
      cartao.dataset.id = tarefa.id;
      cartao.setAttribute("aria-label", "Tarefa: " + tarefa.titulo);

      /* Topo: prioridade + prazo */
      const topo = doc.createElement("div");
      topo.className = "task-top";

      const tag = doc.createElement("span");
      tag.className = "tag " + tarefa.prioridade;
      tag.textContent = tarefa.prioridade;

      const data = doc.createElement("span");
      const atrasada = estaAtrasada(tarefa.prazo, tarefa.status);
      data.className = "task-date" + (atrasada ? " overdue" : "");
      data.textContent =
        (atrasada ? "Atrasado: " : "") + formatarDataBR(tarefa.prazo);
      if (atrasada) data.setAttribute("title", "Tarefa com prazo vencido");

      topo.appendChild(tag);
      topo.appendChild(data);
      cartao.appendChild(topo);

      /* Título e descrição (textContent: nunca interpolar HTML do banco) */
      const titulo = doc.createElement("h3");
      titulo.className = "task-title";
      titulo.textContent = tarefa.titulo || "(sem título)";
      cartao.appendChild(titulo);

      if (tarefa.descricao) {
        const descricao = doc.createElement("p");
        descricao.className = "task-desc";
        descricao.textContent = tarefa.descricao;
        cartao.appendChild(descricao);
      }

      /* Responsável */
      const responsavel = doc.createElement("div");
      responsavel.className = "task-assignee";

      const avatar = doc.createElement("span");
      avatar.className = "avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = iniciais(tarefa.responsavel);

      const nomeResponsavel = doc.createElement("span");
      nomeResponsavel.textContent = tarefa.responsavel;

      responsavel.appendChild(avatar);
      responsavel.appendChild(nomeResponsavel);
      cartao.appendChild(responsavel);

      /* Ações */
      const acoes = doc.createElement("div");
      acoes.className = "card-actions";
      acoes.appendChild(criarBotoesMover(tarefa));
      acoes.appendChild(criarBotoesIcone(tarefa));
      cartao.appendChild(acoes);

      /* Arraste */
      cartao.addEventListener("dragstart", function (evento) {
        arrastandoId = tarefa.id;
        if (evento.dataTransfer) {
          evento.dataTransfer.effectAllowed = "move";
          /* O Firefox só inicia o arraste quando há dados no dataTransfer. */
          evento.dataTransfer.setData("text/plain", texto(tarefa.id));
          evento.dataTransfer.setData("application/x-bitrix-tarefa", texto(tarefa.id));
        }
        cartao.classList.add("dragging");
      });

      cartao.addEventListener("dragend", function () {
        arrastandoId = null;
        cartao.classList.remove("dragging");
        limparMarcasArraste();
      });

      return cartao;
    }

    function criarBotoesMover(tarefa) {
      const grupo = doc.createElement("div");
      grupo.className = "move-buttons";

      const destinos = [
        { valor: "todo", rotulo: "← A Fazer" },
        { valor: "doing", rotulo: "Andamento" },
        { valor: "done", rotulo: "Concluir ✓" }
      ];

      destinos.forEach(function (destino) {
        if (destino.valor === tarefa.status) return;

        const botao = doc.createElement("button");
        botao.type = "button";
        botao.textContent = destino.rotulo;
        botao.setAttribute("aria-label", "Mover para " + destino.rotulo);
        botao.addEventListener("click", function () {
          moverTarefa(tarefa, destino.valor);
        });
        grupo.appendChild(botao);
      });

      return grupo;
    }

    function criarBotoesIcone(tarefa) {
      const grupo = doc.createElement("div");
      grupo.className = "icon-buttons";

      const editar = doc.createElement("button");
      editar.type = "button";
      editar.textContent = "Editar";
      editar.setAttribute("aria-label", "Editar " + tarefa.titulo);
      editar.addEventListener("click", function () {
        abrirModal(tarefa);
      });

      const excluir = doc.createElement("button");
      excluir.type = "button";
      excluir.className = "btn-delete";
      excluir.textContent = "Excluir";
      excluir.setAttribute("aria-label", "Excluir " + tarefa.titulo);
      excluir.addEventListener("click", function () {
        excluirTarefa(tarefa);
      });

      grupo.appendChild(editar);
      grupo.appendChild(excluir);
      return grupo;
    }

    /* ---------------- Operações ---------------- */

    async function moverTarefa(tarefa, novoStatus) {
      if (!tarefa || novoStatus === tarefa.status) return;

      const id = tarefa.id;
      const statusAnterior = tarefa.status;

      /* Atualização otimista: a interface responde na hora. */
      tarefas = tarefas.map(function (item) {
        return String(item.id) === String(id)
          ? Object.assign({}, item, { status: novoStatus })
          : item;
      });
      render();

      try {
        await adapter.update(id, { status: novoStatus });
      } catch (erro) {
        tarefas = tarefas.map(function (item) {
          return String(item.id) === String(id)
            ? Object.assign({}, item, { status: statusAnterior })
            : item;
        });
        render();
        mostrarToast(mensagemDeErro(erro), "erro");
      }
    }

    async function excluirTarefa(tarefa) {
      const ok = global.confirm(
        'Excluir a tarefa "' + (tarefa.titulo || "") + '"? Essa ação não pode ser desfeita.'
      );
      if (!ok) return;

      try {
        await adapter.remove(tarefa.id);
        mostrarToast("Tarefa excluída.", "sucesso");
        await recarregar();
      } catch (erro) {
        mostrarToast(mensagemDeErro(erro), "erro");
      }
    }

    /* ---------------- Modal ---------------- */

    function abrirModal(tarefa) {
      if (!el.form) return;

      el.form.reset();

      if (tarefa) {
        tarefaEmEdicao = tarefa;
        el.modalTitulo.textContent = "Editar Tarefa";
        el.campoId.value = tarefa.id;
        el.campoTitulo.value = tarefa.titulo;
        if (el.campoDescricao) el.campoDescricao.value = tarefa.descricao;
        el.campoResponsavel.value = tarefa.responsavel;
        el.campoPrazo.value = tarefa.prazo;
        el.campoPrioridade.value = tarefa.prioridade;
        el.campoStatus.value = tarefa.status;
      } else {
        tarefaEmEdicao = null;
        el.modalTitulo.textContent = "Nova Tarefa";
        el.campoId.value = "";
        if (el.campoDescricao) el.campoDescricao.value = "";
        el.campoPrazo.value = somarDias(hojeISO(), 3);
        el.campoPrioridade.value = "media";
        el.campoStatus.value = "todo";
        if (el.campoResponsavel) el.campoResponsavel.selectedIndex = 0;
      }

      if (el.modal) el.modal.classList.remove("hidden");
      if (el.campoTitulo) el.campoTitulo.focus();
    }

    function fecharModal() {
      if (el.modal) el.modal.classList.add("hidden");
      tarefaEmEdicao = null;
      if (el.form) el.form.reset();
      if (el.campoId) el.campoId.value = "";
    }

    function coletarFormulario() {
      const dados = {
        titulo: texto(el.campoTitulo.value).trim(),
        responsavel: el.campoResponsavel.value,
        prazo: texto(el.campoPrazo.value),
        prioridade: normalizarPrioridade(el.campoPrioridade.value),
        status: normalizarStatus(el.campoStatus.value)
      };

      /* A descrição só é enviada quando o formulário tem o campo: a tabela
         `tarefas` do Supabase não possui a coluna `descricao`. */
      if (el.campoDescricao) {
        dados.descricao = texto(el.campoDescricao.value).trim();
      }
      return dados;
    }

    async function salvarFormulario(evento) {
      evento.preventDefault();

      const dados = coletarFormulario();
      if (!dados.titulo) {
        mostrarToast("Informe o título da tarefa.", "erro");
        if (el.campoTitulo) el.campoTitulo.focus();
        return;
      }
      if (!dados.responsavel) {
        mostrarToast("Selecione um responsável.", "erro");
        return;
      }

      const id = el.campoId.value;
      const botao = el.form.querySelector('button[type="submit"]');
      if (botao) botao.disabled = true;

      try {
        if (id) {
          await adapter.update(id, dados);
          mostrarToast("Tarefa atualizada.", "sucesso");
        } else {
          await adapter.create(dados);
          mostrarToast("Tarefa criada.", "sucesso");
        }
        fecharModal();
        await recarregar();
      } catch (erro) {
        mostrarToast(mensagemDeErro(erro), "erro");
      } finally {
        if (botao) botao.disabled = false;
      }
    }

    /* ---------------- Arraste entre colunas ---------------- */

    function limparMarcasArraste() {
      el.colunas.forEach(function (coluna) {
        coluna.classList.remove("drag-over");
      });
    }

    function ligarColunas() {
      el.colunas.forEach(function (coluna) {
        coluna.addEventListener("dragenter", function (evento) {
          evento.preventDefault();
          coluna.classList.add("drag-over");
        });

        coluna.addEventListener("dragover", function (evento) {
          evento.preventDefault();
          if (evento.dataTransfer) evento.dataTransfer.dropEffect = "move";
          coluna.classList.add("drag-over");
        });

        coluna.addEventListener("dragleave", function (evento) {
          if (!coluna.contains(evento.relatedTarget)) {
            coluna.classList.remove("drag-over");
          }
        });

        coluna.addEventListener("drop", function (evento) {
          evento.preventDefault();
          coluna.classList.remove("drag-over");

          let id = null;
          if (evento.dataTransfer) {
            id =
              evento.dataTransfer.getData("application/x-bitrix-tarefa") ||
              evento.dataTransfer.getData("text/plain");
          }
          if (!id) id = arrastandoId;
          arrastandoId = null;
          if (!id) return;

          const alvo = tarefas.filter(function (item) {
            return String(item.id) === String(id);
          })[0];
          if (!alvo) return;

          moverTarefa(alvo, coluna.dataset.status);
        });
      });
    }

    /* ---------------- Filtros: eventos ---------------- */

    function limparFiltros() {
      if (el.filtroBusca) el.filtroBusca.value = "";
      if (el.filtroStatus) el.filtroStatus.value = "todos";
      if (el.filtroResponsavel) el.filtroResponsavel.value = "todos";
      if (el.filtroPrioridade) el.filtroPrioridade.value = "todas";
      if (el.filtroPrazo) el.filtroPrazo.value = "todos";
      render();
    }

    function ligarFiltros() {
      [
        el.filtroBusca,
        el.filtroStatus,
        el.filtroResponsavel,
        el.filtroPrioridade,
        el.filtroPrazo
      ].forEach(function (campo) {
        if (!campo) return;
        campo.addEventListener("input", render);
        campo.addEventListener("change", render);
      });

      if (el.btnLimpar) {
        el.btnLimpar.addEventListener("click", limparFiltros);
      }
    }

    /* ---------------- Eventos gerais ---------------- */

    function ligarModal() {
      if (el.btnNova) {
        el.btnNova.addEventListener("click", function () {
          abrirModal(null);
        });
      }
      if (el.btnCancelar) {
        el.btnCancelar.addEventListener("click", fecharModal);
      }
      if (el.btnFechar) {
        el.btnFechar.addEventListener("click", fecharModal);
      }
      if (el.form) {
        el.form.addEventListener("submit", salvarFormulario);
      }
      if (el.modal) {
        el.modal.addEventListener("click", function (evento) {
          if (evento.target === el.modal) fecharModal();
        });
      }

      doc.addEventListener("keydown", function (evento) {
        if (evento.key === "Escape" && el.modal && !el.modal.classList.contains("hidden")) {
          fecharModal();
        }
      });
    }

    /* ---------------- API pública ---------------- */

    function init() {
      ligarColunas();
      ligarFiltros();
      ligarModal();
      /* Garante as opções padrão mesmo antes do primeiro carregamento
         (caso a listagem falhe, o formulário continua utilizável). */
      atualizarOpcoesResponsavel();
      render();
    }

    return {
      init: init,
      render: render,
      recarregar: recarregar,
      abrirModal: abrirModal,
      fecharModal: fecharModal,
      limparFiltros: limparFiltros,
      mostrarToast: mostrarToast,
      get tarefas() {
        return tarefas;
      },
      get carregando() {
        return carregando;
      }
    };
  }

  global.BitrixBoard = {
    criar: criarQuadro,
    toast: mostrarToast,
    STATUS: STATUS,
    RESPONSAVEIS_PADRAO: RESPONSAVEIS_PADRAO,
    hojeISO: hojeISO,
    somarDias: somarDias,
    formatarDataBR: formatarDataBR,
    paraISO: paraISO,
    deISO: deISO
  };
})(window);
