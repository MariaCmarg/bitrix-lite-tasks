const telaLogin = document.getElementById("tela-login");
const sistemaPrincipal = document.getElementById("sistema-principal");
const formLogin = document.getElementById("form-login");
const loginErro = document.getElementById("login-erro");
const usuarioLogadoEl = document.getElementById("usuario-logado");
const btnNovaTarefa = document.getElementById("btn-nova-tarefa");
const btnCancelar = document.getElementById("btn-cancelar");
const btnSair = document.getElementById("btn-sair");
const painelForm = document.getElementById("painel-form");
const formTarefa = document.getElementById("form-tarefa");

async function iniciarApp() {
  const user = await SupabaseService.obterUsuarioAtual();
  if (user) mostrarSistema(user);
}
function mostrarSistema(user) {
  telaLogin.classList.add("hidden");
  sistemaPrincipal.classList.remove("hidden");
  usuarioLogadoEl.textContent = user.email;
  carregarERenderizar();
  SupabaseService.escutarMudancas(() => carregarERenderizar());
}
formLogin.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginErro.textContent = "";
  try {
    const user = await SupabaseService.login(document.getElementById("login-email").value.trim(), document.getElementById("login-senha").value);
    mostrarSistema(user);
  } catch (err) { loginErro.textContent = "E-mail ou senha inválidos."; }
});
btnSair.addEventListener("click", async () => { await SupabaseService.logout(); location.reload(); });
btnNovaTarefa.addEventListener("click", () => painelForm.classList.remove("hidden"));
btnCancelar.addEventListener("click", () => painelForm.classList.add("hidden"));
formTarefa.addEventListener("submit", async (e) => {
  e.preventDefault();
  await SupabaseService.criarTarefa({
    titulo: document.getElementById("titulo").value.trim(),
    responsavel: document.getElementById("responsavel").value,
    prazo: document.getElementById("prazo").value,
    prioridade: document.getElementById("prioridade").value,
    status: "todo"
  });
  formTarefa.reset();
  painelForm.classList.add("hidden");
  carregarERenderizar();
});
async function moverTarefa(id, novoStatus) { await SupabaseService.atualizarStatus(id, novoStatus); carregarERenderizar(); }
async function excluirTarefa(id) { await SupabaseService.excluirTarefa(id); carregarERenderizar(); }
async function carregarERenderizar() {
  const tarefas = await SupabaseService.listarTarefas();
  ["todo", "doing", "done"].forEach((status) => {
    const listaEl = document.getElementById(`list-${status}`);
    const filtradas = tarefas.filter((t) => t.status === status);
    document.getElementById(`count-${status}`).textContent = filtradas.length;
    listaEl.innerHTML = "";
    filtradas.forEach((tarefa) => {
      const card = document.createElement("article");
      card.className = "task-card";
      card.innerHTML = `
        <div class="task-meta"><span class="tag ${tarefa.prioridade}">${tarefa.prioridade}</span><span>📅 ${tarefa.prazo}</span></div>
        <h3>${tarefa.titulo}</h3>
        <div class="task-meta"><span>👤 ${tarefa.responsavel}</span></div>
        <div class="card-actions">
          ${status !== "todo" ? `<button onclick="moverTarefa(${tarefa.id}, 'todo')">← A Fazer</button>` : ""}
          ${status !== "doing" ? `<button onclick="moverTarefa(${tarefa.id}, 'doing')">Andamento</button>` : ""}
          ${status !== "done" ? `<button onclick="moverTarefa(${tarefa.id}, 'done')">Concluir ✓</button>` : ""}
          <button onclick="excluirTarefa(${tarefa.id})">🗑️</button>
        </div>`;
      listaEl.appendChild(card);
    });
  });
}
iniciarApp();
