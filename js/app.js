/* ==========================================================================
   Bitrix-Lite · app.js
   Controlador do painel principal (index.html).

   Fluxo: login no Supabase -> carrega a tabela `tarefas` -> desenha o quadro.
   A camada de dados é entregue ao quadro compartilhado (board-view.js) como
   um `adapter`, de modo que a UI não conhece detalhes do Supabase.
   ========================================================================== */
(function () {
  "use strict";

  const telaLogin = document.getElementById("tela-login");
  const sistemaPrincipal = document.getElementById("sistema-principal");
  const formLogin = document.getElementById("form-login");
  const loginErro = document.getElementById("login-erro");
  const usuarioLogadoEl = document.getElementById("usuario-logado");
  const btnSair = document.getElementById("btn-sair");
  const campoEmail = document.getElementById("login-email");
  const campoSenha = document.getElementById("login-senha");

  let quadro = null;
  let cancelarRealtime = null;

  /* Adapter sobre a tabela `tarefas`. */
  const adapter = {
    list: function () {
      return SupabaseService.listarTarefas();
    },
    create: function (tarefa) {
      return SupabaseService.criarTarefa(tarefa);
    },
    update: function (id, tarefa) {
      return SupabaseService.atualizarTarefa(id, tarefa);
    },
    remove: function (id) {
      return SupabaseService.excluirTarefa(id);
    },
    subscribe: function (callback) {
      return SupabaseService.escutarMudancas(callback);
    }
  };

  function mostrarSistema(user) {
    if (!telaLogin || !sistemaPrincipal) return;

    telaLogin.classList.add("hidden");
    sistemaPrincipal.classList.remove("hidden");

    if (usuarioLogadoEl) {
      usuarioLogadoEl.textContent = (user && user.email) || "";
    }

    /* Assina o realtime apenas uma vez por sessão. */
    if (!cancelarRealtime && typeof adapter.subscribe === "function") {
      cancelarRealtime = adapter.subscribe(function () {
        if (quadro) quadro.recarregar();
      });
    }

    if (quadro) quadro.recarregar();
  }

  function mostrarErroLogin(mensagem) {
    if (loginErro) loginErro.textContent = mensagem || "E-mail ou senha inválidos.";
  }

  async function iniciarApp() {
    try {
      quadro = window.BitrixBoard.criar({ adapter: adapter });
      quadro.init();
    } catch (erro) {
      mostrarErroLogin(
        "Não foi possível iniciar o painel: " + (erro && erro.message ? erro.message : erro)
      );
      return;
    }

    try {
      const user = await SupabaseService.obterUsuarioAtual();
      if (user) mostrarSistema(user);
    } catch (erro) {
      /* Falha de rede ou Supabase indisponível: a tela de login continua
         utilizável e o erro é exibido sem quebrar a página. */
      mostrarErroLogin("Não foi possível conectar ao servidor. Verifique sua conexão.");
      console.warn("[bitrix-lite] falha ao restaurar a sessão:", erro);
    }
  }

  if (formLogin) {
    formLogin.addEventListener("submit", async function (evento) {
      evento.preventDefault();
      if (loginErro) loginErro.textContent = "";

      const email = campoEmail ? campoEmail.value.trim() : "";
      const senha = campoSenha ? campoSenha.value : "";

      if (!email || !senha) {
        mostrarErroLogin("Informe e-mail e senha.");
        return;
      }

      const botao = formLogin.querySelector('button[type="submit"]');
      if (botao) botao.disabled = true;

      try {
        const user = await SupabaseService.login(email, senha);
        if (campoSenha) campoSenha.value = "";
        mostrarSistema(user);
      } catch (erro) {
        const mensagem =
          erro && erro.message ? erro.message : "E-mail ou senha inválidos.";
        mostrarErroLogin(mensagem);
      } finally {
        if (botao) botao.disabled = false;
      }
    });
  }

  if (btnSair) {
    btnSair.addEventListener("click", async function () {
      btnSair.disabled = true;
      try {
        await SupabaseService.logout();
      } catch (erro) {
        console.warn("[bitrix-lite] falha ao encerrar a sessão:", erro);
      }
      if (cancelarRealtime) {
        cancelarRealtime();
        cancelarRealtime = null;
      }
      location.reload();
    });
  }

  iniciarApp();
})();
