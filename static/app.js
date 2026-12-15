const $ = (id) => document.getElementById(id);
let currentStatus = "all";
let currentCategory = "all";
let tasksCache = [];
let toastTimer;

const today = new Date();
$("today-label").textContent = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" }).format(today);

function escapeHtml(value="") {
  return String(value).replace(/[&<>"']/g, ch => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;"
  }[ch]));
}
function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
}
function formatDate(value) {
  if (!value) return "";
  const d = new Date(value + "T00:00:00");
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(d);
}
function isOverdue(task) {
  const todayStr = new Date().toISOString().slice(0,10);
  return task.due_date && task.due_date < todayStr && !task.completed;
}
async function api(url, options={}) {
  const response = await fetch(url, {
    headers: {"Content-Type":"application/json"},
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Что-то пошло не так.");
  return data;
}
async function loadStats() {
  const s = await api("/api/stats");
  $("stat-total").textContent = s.total;
  $("stat-active").textContent = s.active;
  $("stat-completed").textContent = s.completed;
  $("stat-overdue").textContent = s.overdue;
  $("all-count").textContent = s.total;
  $("progress-label").textContent = s.progress + "%";
  $("progress-bar").style.width = s.progress + "%";
}
function renderTasks(tasks) {
  const list = $("task-list");
  if (!tasks.length) {
    list.innerHTML = `<div class="empty-state"><div class="empty-icon">✦</div><h3>Здесь пока тихо</h3><p>Добавь первую задачу — и начни наводить порядок.</p></div>`;
  } else {
    list.innerHTML = tasks.map(task => {
      const due = task.due_date ? `<span class="due-date ${isOverdue(task) ? "overdue" : ""}">${isOverdue(task) ? "Просрочено · " : ""}${formatDate(task.due_date)}</span>` : "";
      const priorityClass = task.priority === "Высокий" ? "priority-high" : task.priority === "Низкий" ? "priority-low" : "priority-medium";
      return `<article class="task-row ${task.completed ? "is-done" : ""}">
        <button class="check-btn ${task.completed ? "done" : ""}" data-action="toggle" data-id="${task.id}" aria-label="Изменить статус">${task.completed ? "✓" : ""}</button>
        <div class="task-main">
          <div class="task-title">${escapeHtml(task.title)}</div>
          ${task.description ? `<div class="task-description">${escapeHtml(task.description)}</div>` : ""}
        </div>
        <div class="task-meta">
          <span class="pill category-pill">${escapeHtml(task.category)}</span>
          <span class="pill ${priorityClass}">${escapeHtml(task.priority)}</span>
          ${due}
        </div>
        <div class="task-actions">
          <button class="icon-btn" data-action="edit" data-id="${task.id}" title="Изменить">✎</button>
          <button class="icon-btn" data-action="delete" data-id="${task.id}" title="Удалить">×</button>
        </div>
      </article>`;
    }).join("");
  }
  $("visible-count").textContent = `Показано ${tasks.length} ${pluralTasks(tasks.length)}`;
}
function pluralTasks(n) {
  const mod10=n%10, mod100=n%100;
  if(mod10===1 && mod100!==11) return "задача";
  if([2,3,4].includes(mod10) && ![12,13,14].includes(mod100)) return "задачи";
  return "задач";
}
async function loadTasks() {
  const params = new URLSearchParams({
    status: currentStatus,
    category: currentCategory,
    search: $("search-input").value.trim()
  });
  tasksCache = await api("/api/tasks?" + params.toString());
  const sort = $("sort-select").value;
  if (sort === "date") tasksCache.sort((a,b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"));
  if (sort === "new") tasksCache.sort((a,b) => b.id-a.id);
  renderTasks(tasksCache);
  await loadStats();
  $("list-title").textContent = currentStatus === "active" ? "Задачи в работе" : currentStatus === "completed" ? "Выполненные задачи" : currentCategory === "all" ? "Все задачи" : currentCategory;
  $("list-subtitle").textContent = currentStatus === "completed" ? "Посмотри, сколько уже сделано" : "Твой список дел на сегодня и дальше";
}
function openModal(task=null) {
  $("task-form").reset();
  $("task-id").value = task ? task.id : "";
  $("modal-title").textContent = task ? "Редактировать задачу" : "Создать задачу";
  $("task-title").value = task?.title || "";
  $("task-description").value = task?.description || "";
  $("task-category").value = task?.category || "Личное";
  $("task-priority").value = task?.priority || "Средний";
  $("task-date").value = task?.due_date || "";
  $("form-error").textContent = "";
  $("modal-backdrop").classList.add("open");
  $("task-title").focus();
}
function closeModal() { $("modal-backdrop").classList.remove("open"); }

$("open-create").addEventListener("click", () => openModal());
$("close-modal").addEventListener("click", closeModal);
$("cancel-modal").addEventListener("click", closeModal);
$("modal-backdrop").addEventListener("click", e => { if(e.target === $("modal-backdrop")) closeModal(); });
document.addEventListener("keydown", e => { if(e.key === "Escape") closeModal(); });

$("task-form").addEventListener("submit", async e => {
  e.preventDefault();
  const id = $("task-id").value;
  const payload = {
    title: $("task-title").value,
    description: $("task-description").value,
    category: $("task-category").value,
    priority: $("task-priority").value,
    due_date: $("task-date").value
  };
  try {
    await api(id ? `/api/tasks/${id}` : "/api/tasks", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(payload)
    });
    closeModal();
    await loadTasks();
    showToast(id ? "Изменения сохранены" : "Задача добавлена");
  } catch(err) { $("form-error").textContent = err.message; }
});

$("task-list").addEventListener("click", async e => {
  const button = e.target.closest("button[data-action]");
  if (!button) return;
  const id = Number(button.dataset.id);
  const action = button.dataset.action;
  const task = tasksCache.find(t => t.id === id);
  try {
    if (action === "toggle") {
      await api(`/api/tasks/${id}`, {method:"PATCH", body:JSON.stringify({completed:!task.completed})});
      showToast(task.completed ? "Задача снова в работе" : "Отлично! Задача выполнена");
    }
    if (action === "edit") openModal(task);
    if (action === "delete") {
      if (!confirm("Удалить эту задачу?")) return;
      await api(`/api/tasks/${id}`, {method:"DELETE"});
      showToast("Задача удалена");
    }
    if (action !== "edit") await loadTasks();
  } catch(err) { showToast(err.message); }
});

document.querySelectorAll(".nav-item").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".nav-item").forEach(b => b.classList.remove("active"));
  button.classList.add("active");
  currentStatus = button.dataset.status;
  loadTasks();
}));
document.querySelectorAll(".category-item").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".category-item").forEach(b => b.classList.remove("selected"));
  button.classList.add("selected");
  currentCategory = button.dataset.category;
  loadTasks();
}));
let searchTimer;
$("search-input").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadTasks, 220);
});
$("sort-select").addEventListener("change", loadTasks);

loadTasks().catch(err => showToast(err.message));
