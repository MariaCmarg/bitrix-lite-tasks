/* ==========================================================================
   Bitrix-Lite · supabase-service.js
   Acesso à tabela `tarefas` no Supabase (auth + CRUD + realtime).
   ========================================================================== */
(function (global) {
  "use strict";

  /* Leitura segura da configuração: `typeof` evita ReferenceError caso o
     config.js não tenha sido carregado. */
  const RAW_CONFIG =
    (global.BITRIX_CONFIG && global.BITRIX_CONFIG.SUPABASE_CONFIG) ||
    (typeof SUPABASE_CONFIG !== "undefined" ? SUPABASE_CONFIG : null);

  const TABELA =
    (global.BITRIX_CONFIG && global.BITRIX_CONFIG.TABELA_TAREFAS) ||
    (typeof TABELA_TAREFAS !== "undefined" ? TABELA_TAREFAS : "tarefas");

  let cliente = null;
  let suportaDescricao = null; // cache da detecção da coluna `descricao`

  function erroConfig(mensagem) {
    const erro = new Error(mensagem);
    erro.codigo = "CONFIG";
    return erro;
  }

  function semSupabase() {
    return erroConfig(
      "A biblioteca do Supabase não foi carregada. Verifique sua conexão e recarregue a página."
    );
  }

  function getCliente() {
    if (cliente) return cliente;

    if (!global.supabase || typeof global.supabase.createClient !== "function") {
      throw semSupabase();
    }
    if (!RAW_CONFIG || !RAW_CONFIG.url || !RAW_CONFIG.anonKey) {
      throw erroConfig("Configuração do Supabase ausente (js/config.js).");
    }

    cliente = global.supabase.createClient(RAW_CONFIG.url, RAW_CONFIG.anonKey);
    return cliente;
  }

  /* O PostgREST valida as colunas ANTES de checar permissões: uma coluna
     inexistente devolve 400 (code 42703) mesmo sem privilégio de SELECT.
     Qualquer outro erro (RLS, rede, permissão) NÃO prova a ausência da
     coluna, então mantemos o comportamento mais útil. */
  function ehErroDeColuna(error) {
    if (!error) return false;
    const codigo = String(error.code || "");
    const msg = String(error.message || "").toLowerCase();
    if (codigo === "42703" || codigo === "PGRST204") return true;
    if (msg.indexOf("does not exist") !== -1 || msg.indexOf("unknown column") !== -1) return true;
    return false;
  }

  /* Detecta uma única vez se a tabela possui a coluna `descricao`.
     Consulta só o esquema: o PostgREST responde 400 se a coluna não existir.
     O cliente pode devolver o erro no objeto `error` ou lançá-lo — ambos
     são tratados, para não enviar um campo inexistente ao INSERT/UPDATE. */
  async function detectarSuporteDescricao() {
    if (suportaDescricao !== null) return suportaDescricao;

    try {
      const { error } = await getCliente().from(TABELA).select("id, descricao").limit(1);
      suportaDescricao = !ehErroDeColuna(error);
    } catch (e) {
      /* Se a exceção também for "coluna inexistente", a coluna não existe. */
      suportaDescricao = !ehErroDeColuna(e);
    }
    return suportaDescricao;
  }

  /* Normaliza a linha do banco para o formato usado pela interface. */
  function normalizarTarefa(row) {
    const origem = row || {};
    return {
      id: origem.id,
      titulo: origem.titulo == null ? "" : String(origem.titulo),
      descricao: origem.descricao == null ? "" : String(origem.descricao),
      responsavel: origem.responsavel == null ? "Equipe" : String(origem.responsavel),
      prazo: origem.prazo == null ? "" : String(origem.prazo),
      prioridade: origem.prioridade == null ? "media" : String(origem.prioridade),
      status: origem.status == null ? "todo" : String(origem.status),
      criado_em: origem.criado_em == null ? null : origem.criado_em
    };
  }

  /* Remove campos que a tabela não suporta, evitando falha no insert/update. */
  async function prepararPayload(payload) {
    const dados = Object.assign({}, payload);
    if (!(await detectarSuporteDescricao())) {
      delete dados.descricao;
    }
    return dados;
  }

  const SupabaseService = {
    /* ---------- Autenticação ---------- */
    async login(email, password) {
      const { data, error } = await getCliente().auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data.user;
    },

    async logout() {
      await getCliente().auth.signOut();
    },

    async obterUsuarioAtual() {
      try {
        /* getSession() é local e resolve a sessão sem ida à rede. */
        const { data: sessao } = await getCliente().auth.getSession();
        if (sessao && sessao.user) return sessao.user;

        const { data, error } = await getCliente().auth.getUser();
        if (error) return null;
        return (data && data.user) || null;
      } catch (e) {
        return null;
      }
    },

    /* ---------- CRUD ---------- */
    async listarTarefas() {
      const client = getCliente();

      /* `criado_em` pode não existir na tabela: tenta ordenar e, se falhar,
         repete a consulta sem ordenação. */
      let resultado = await client.from(TABELA).select("*").order("criado_em", { ascending: true });
      if (resultado.error) {
        resultado = await client.from(TABELA).select("*");
        if (resultado.error) throw resultado.error;
      }
      return (resultado.data || []).map(normalizarTarefa);
    },

    async criarTarefa(tarefa) {
      const payload = await prepararPayload(tarefa);
      const { data, error } = await getCliente().from(TABELA).insert([payload]).select().single();
      if (error) throw error;
      return normalizarTarefa(data);
    },

    async atualizarTarefa(id, campos) {
      const payload = await prepararPayload(campos);
      const { data, error } = await getCliente()
        .from(TABELA)
        .update(payload)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return normalizarTarefa(data);
    },

    async atualizarStatus(id, novoStatus) {
      return this.atualizarTarefa(id, { status: novoStatus });
    },

    async excluirTarefa(id) {
      const { error } = await getCliente().from(TABELA).delete().eq("id", id);
      if (error) throw error;
    },

    /* ---------- Realtime ---------- */
    /* Devolve a função de cancelamento para evitar assinaturas duplicadas. */
    escutarMudancas(callback) {
      const client = getCliente();
      const canal = client
        .channel("quadro-tarefas")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: TABELA },
          callback
        )
        .subscribe();

      return function cancelar() {
        try {
          client.removeChannel(canal);
        } catch (e) {
          /* nada a fazer: canal já removido */
        }
      };
    },

    /* ---------- Utilitários ---------- */
    get cliente() {
      return cliente;
    }
  };

  /* Mantido para compatibilidade com qualquer código que use a variável global. */
  global.SupabaseService = SupabaseService;

  try {
    global.supabaseClient = getCliente();
  } catch (e) {
    global.supabaseClient = null;
  }
})(window);
