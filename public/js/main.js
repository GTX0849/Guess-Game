// Hash router: #/ home, #/teams, #/guess, #/formation, #/cup, #/leaderboard, #/admin/..., #/login
import { api, auth } from "./api.js";
import { esc, toast } from "./ui.js";
import home from "./views/home.js";
import login from "./views/login.js";
import teams from "./views/teams.js";
import guess from "./views/guess.js";
import manual from "./views/manual.js";
import leaderboard from "./views/leaderboard.js";
import admin from "./views/admin.js";

const routes = {
  "": { view: home },
  login: { view: login },
  leaderboard: { view: leaderboard },
  teams: { view: teams, admin: true },
  guess: { view: guess, admin: true },
  formation: { view: (el, ctx) => manual(el, { ...ctx, game: "formation" }), admin: true },
  cup: { view: (el, ctx) => manual(el, { ...ctx, game: "cup" }), admin: true },
  admin: { view: admin, admin: true },
};

const viewEl = document.getElementById("view");
let cleanup = null;
let renderId = 0;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, qs = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  return { name: parts[0] || "", parts: parts.slice(1), query: new URLSearchParams(qs), path: "/" + path };
}

async function render() {
  const id = ++renderId;
  if (typeof cleanup === "function") cleanup();
  cleanup = null;

  const ctx = parseHash();
  const route = routes[ctx.name];
  if (!route) {
    location.hash = "#/";
    return;
  }
  if (route.admin && !auth.isAdmin) {
    location.hash = `#/login?next=${encodeURIComponent(ctx.path)}`;
    return;
  }
  window.scrollTo({ top: 0 });
  viewEl.innerHTML = "";
  viewEl.style.animation = "none";
  void viewEl.offsetWidth;
  viewEl.style.animation = "";
  try {
    const result = await route.view(viewEl, ctx);
    if (id !== renderId) {
      if (typeof result === "function") result(); // navigated away while loading
      return;
    }
    cleanup = result;
  } catch (e) {
    if (id !== renderId) return;
    viewEl.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message)}<br /><br /><a class="btn btn-ghost" href="#/">Back to home</a></div>`;
  }
}

function renderAdminStatus() {
  const box = document.getElementById("admin-status");
  if (auth.isAdmin) {
    box.innerHTML = `<a class="btn btn-ghost btn-small" href="#/admin/photos">Admin</a>
      <button class="btn btn-ghost btn-small" id="logout">Log out</button>`;
    box.querySelector("#logout").onclick = () => {
      auth.clear();
      toast("Logged out.", true);
      location.hash = "#/";
    };
  } else {
    box.innerHTML = `<a class="btn btn-ghost btn-small" href="#/login">Admin login</a>`;
  }
}

window.addEventListener("hashchange", render);
window.addEventListener("auth-change", renderAdminStatus);

// Drop a stale or expired admin token before the first screen.
if (auth.isAdmin) {
  try {
    const me = await api("me");
    if (!me.admin) auth.clear();
  } catch { /* offline: keep the token and let later requests decide */ }
}
renderAdminStatus();
render();
