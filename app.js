const $ = (id) => document.getElementById(id);

const state = {
  token: localStorage.getItem("mychat_token"),
  user: null,
  users: [],
  activeUser: null,
  socket: null,
  online: new Set(),
  typingTimer: null,
  toastTimer: null,
  mode: "login"
};

function api(path, options = {}) {
  return fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  }).then(async response => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Something went wrong.");
    return data;
  });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[char]));
}

function initials(name) {
  return String(name || "?").trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

function showToast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2600);
}

function setAuthMode(mode) {
  state.mode = mode;
  const registering = mode === "register";
  $("loginTab").classList.toggle("active", !registering);
  $("registerTab").classList.toggle("active", registering);
  $("nameField").classList.toggle("hidden", !registering);
  $("nameInput").required = registering;
  $("authSubmit").innerHTML = registering
    ? 'Create account <i data-lucide="arrow-right"></i>'
    : 'Sign in <i data-lucide="arrow-right"></i>';
  $("authError").textContent = "";
  if (window.lucide) lucide.createIcons();
}

$("loginTab").addEventListener("click", () => setAuthMode("login"));
$("registerTab").addEventListener("click", () => setAuthMode("register"));

$("authForm").addEventListener("submit", async event => {
  event.preventDefault();
  $("authError").textContent = "";
  const payload = {
    name: $("nameInput").value.trim(),
    email: $("emailInput").value.trim(),
    password: $("passwordInput").value
  };
  try {
    const result = await api(state.mode === "register" ? "/api/register" : "/api/login", {
      method: "POST", body: JSON.stringify(payload)
    });
    state.token = result.token;
    localStorage.setItem("mychat_token", state.token);
    state.user = result.user;
    await enterApp();
  } catch (error) {
    $("authError").textContent = error.message;
  }
});

async function enterApp() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("selfName").textContent = state.user.name;
  $("selfAvatar").textContent = initials(state.user.name);
  await loadUsers();
  connectSocket();
  if (window.lucide) lucide.createIcons();
}

async function loadUsers() {
  const result = await api("/api/users");
  state.users = result.users;
  renderPeople();
}

function renderPeople() {
  const query = $("searchInput").value.trim().toLowerCase();
  const filtered = state.users.filter(user => user.name.toLowerCase().includes(query) || user.email.toLowerCase().includes(query));
  $("peopleCount").textContent = `${state.users.length} ${state.users.length === 1 ? "person" : "people"}`;
  if (!filtered.length) {
    $("peopleList").innerHTML = `<div class="no-people">${state.users.length ? "No matches. Try another name." : "No one here yet.<br>Ask a friend to create an account."}</div>`;
    return;
  }
  $("peopleList").innerHTML = filtered.map(user => `
    <button class="person-row ${state.activeUser?.id === user.id ? "selected" : ""}" data-user-id="${user.id}">
      <span class="avatar">${escapeHTML(initials(user.name))}</span>
      <span class="person-meta"><strong>${escapeHTML(user.name)}</strong><small>${escapeHTML(user.email)}</small></span>
      <span class="person-presence ${state.online.has(user.id) ? "online" : ""}"></span>
    </button>
  `).join("");
  document.querySelectorAll(".person-row").forEach(button => {
    button.addEventListener("click", () => openConversation(button.dataset.userId));
  });
}

$("searchInput").addEventListener("input", renderPeople);
$("refreshUsers").addEventListener("click", () => loadUsers().catch(error => showToast(error.message)));
$("browsePeople").addEventListener("click", () => $("sidebar").scrollIntoView({ behavior: "smooth" }));
$("logoutBtn").addEventListener("click", logout);
$("backToChats").addEventListener("click", () => $("appView").classList.remove("mobile-chat"));
$("closeSidebar").addEventListener("click", () => $("appView").classList.add("mobile-chat"));

function connectSocket() {
  state.socket = io({ auth: { token: state.token } });

  state.socket.on("connect_error", error => {
    if (error.message === "Unauthorized") {
      showToast("Your session expired. Please sign in again.");
      logout();
    }
  });

  state.socket.on("presence", ({ userId, online }) => {
    if (online) state.online.add(userId);
    else state.online.delete(userId);
    renderPeople();
    if (state.activeUser?.id === userId) updateHeader();
  });

  state.socket.on("new_message", message => {
    if (state.activeUser && (
      (message.from === state.user.id && message.to === state.activeUser.id) ||
      (message.from === state.activeUser.id && message.to === state.user.id)
    )) {
      appendMessage(message);
      scrollMessagesToBottom();
    } else if (message.from !== state.user.id) {
      const sender = state.users.find(user => user.id === message.from);
      showToast(`New message from ${sender ? sender.name : "someone"}`);
    }
  });

  state.socket.on("typing", ({ from, isTyping }) => {
    if (state.activeUser?.id !== from) return;
    $("typingLine").classList.toggle("hidden", !isTyping);
  });
}

async function openConversation(userId) {
  const user = state.users.find(item => item.id === userId);
  if (!user) return;
  state.activeUser = user;
  $("emptyState").classList.add("hidden");
  $("messagePanel").classList.remove("hidden");
  $("typingLine").classList.add("hidden");
  updateHeader();
  renderPeople();
  $("appView").classList.add("mobile-chat");

  try {
    const result = await api(`/api/messages/${encodeURIComponent(userId)}`);
    $("messages").innerHTML = "";
    const day = document.createElement("div");
    day.className = "day-label";
    day.textContent = "YOUR CONVERSATION";
    $("messages").appendChild(day);
    result.messages.forEach(appendMessage);
    scrollMessagesToBottom();
    $("messageInput").focus();
  } catch (error) {
    showToast(error.message);
  }
}

function updateHeader() {
  if (!state.activeUser) return;
  const isOnline = state.online.has(state.activeUser.id);
  $("headerPerson").innerHTML = `
    <div class="avatar header-avatar">${escapeHTML(initials(state.activeUser.name))}</div>
    <div><strong>${escapeHTML(state.activeUser.name)}</strong><span>${isOnline ? "Online now" : "Away"}</span></div>`;
}

function appendMessage(message) {
  const row = document.createElement("div");
  const mine = message.from === state.user.id;
  row.className = `message-row ${mine ? "mine" : ""}`;
  const time = new Date(message.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  row.innerHTML = `<div class="message-bubble">${escapeHTML(message.text).replace(/\n/g, "<br>")}</div><span class="message-time">${time}${mine ? " · Sent" : ""}</span>`;
  $("messages").appendChild(row);
}

function scrollMessagesToBottom() {
  $("messages").scrollTop = $("messages").scrollHeight;
}

$("messageForm").addEventListener("submit", event => {
  event.preventDefault();
  const text = $("messageInput").value.trim();
  if (!text || !state.activeUser || !state.socket) return;
  state.socket.emit("private_message", { to: state.activeUser.id, text });
  $("messageInput").value = "";
  state.socket.emit("typing", { to: state.activeUser.id, isTyping: false });
});

$("messageInput").addEventListener("input", () => {
  if (!state.activeUser || !state.socket) return;
  state.socket.emit("typing", { to: state.activeUser.id, isTyping: true });
  clearTimeout(state.typingTimer);
  state.typingTimer = setTimeout(() => {
    state.socket.emit("typing", { to: state.activeUser.id, isTyping: false });
  }, 900);
});

$("emojiBtn").addEventListener("click", () => {
  $("messageInput").value += " 😊";
  $("messageInput").focus();
});
$("attachBtn").addEventListener("click", () => showToast("File attachments are planned for a future version."));

function logout() {
  if (state.socket) state.socket.disconnect();
  localStorage.removeItem("mychat_token");
  state.token = null;
  state.user = null;
  state.activeUser = null;
  $("appView").classList.add("hidden");
  $("authView").classList.remove("hidden");
  $("authForm").reset();
  setAuthMode("login");
}

async function start() {
  if (!state.token) return;
  try {
    const result = await api("/api/me");
    state.user = result.user;
    await enterApp();
  } catch {
    localStorage.removeItem("mychat_token");
    state.token = null;
  }
}

if (window.lucide) lucide.createIcons();
start();