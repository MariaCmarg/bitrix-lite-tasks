const supabaseClient = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey);
const SupabaseService = {
  async login(email, password) {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data.user;
  },
  async logout() { await supabaseClient.auth.signOut(); },
  async obterUsuarioAtual() {
    const { data } = await supabaseClient.auth.getUser();
    return data.user;
  },
  async listarTarefas() {
    const { data, error } = await supabaseClient.from("tarefas").select("*").order("criado_em", { ascending: true });
    if (error) throw error;
    return data;
  },
  async criarTarefa(tarefa) {
    const { error } = await supabaseClient.from("tarefas").insert([tarefa]);
    if (error) throw error;
  },
  async atualizarStatus(id, novoStatus) {
    const { error } = await supabaseClient.from("tarefas").update({ status: novoStatus }).eq("id", id);
    if (error) throw error;
  },
  async excluirTarefa(id) {
    const { error } = await supabaseClient.from("tarefas").delete().eq("id", id);
    if (error) throw error;
  },
  escutarMudancas(callback) {
    supabaseClient.channel("quadro-tarefas").on("postgres_changes", { event: "*", schema: "public", table: "tarefas" }, callback).subscribe();
  }
};
