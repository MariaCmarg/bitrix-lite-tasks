/* ==========================================================================
   Bitrix-Lite · config.js
   Configuração central. Carregado antes dos demais scripts.
   ========================================================================== */

/* Chave anônima (publishable). Pode ser exposta no front-end com segurança.
   Nunca use aqui a `service_role` / chave secreta do Supabase. */
const SUPABASE_CONFIG = {
  url: "https://zzgwrzfgizbhupsaaggx.supabase.co",
  anonKey: "sb_publishable_f0utP3t42xAd8_jlLq9Clg_kvEFc2_P"
};

/* Tabela usada no schema public do Supabase. */
const TABELA_TAREFAS = "tarefas";

/* Chave de armazenamento local (quadro de demonstração em kanban.html). */
const STORAGE_KEY_TAREFAS = "bitrix_lite_kanban_tasks_v1";

/* Exposto em window para que os módulos possam ler a configuração
   sem depender do escopo léxico global entre scripts clássicos. */
if (typeof window !== "undefined") {
  window.BITRIX_CONFIG = {
    SUPABASE_CONFIG: SUPABASE_CONFIG,
    TABELA_TAREFAS: TABELA_TAREFAS,
    STORAGE_KEY_TAREFAS: STORAGE_KEY_TAREFAS
  };
}
