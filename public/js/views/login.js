import { api, auth } from "../api.js";
import { backLink, busy, toast } from "../ui.js";

export default function login(el, ctx) {
  const next = ctx.query.get("next") || "/";
  el.innerHTML = `
    ${backLink()}
    <form class="login panel" id="login-form">
      <h1>Admin login</h1>
      <p class="muted small" style="margin:0">Only the admin can add teams, run games, enter marks and upload photos.</p>
      <div class="field">
        <label for="pw">Password</label>
        <input class="input" id="pw" type="password" autocomplete="current-password" required />
      </div>
      <button class="btn btn-primary" type="submit">Log in</button>
    </form>`;

  const form = el.querySelector("#login-form");
  const pw = el.querySelector("#pw");
  pw.focus();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    busy(form.querySelector("button"), async () => {
      const { token } = await api("login", { method: "POST", body: { password: pw.value } });
      auth.set(token);
      toast("Logged in as admin.", true);
      location.hash = "#" + (next.startsWith("/") && !next.startsWith("/login") ? next : "/");
    }).finally(() => {
      if (!auth.isAdmin) {
        pw.select();
      }
    });
  });
}
