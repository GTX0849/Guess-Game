import { api } from "../api.js";
import { backLink, busy, esc, loading, teamStyle, toast } from "../ui.js";

export default async function teams(el) {
  loading(el);
  let list = await api("teams");

  function render() {
    el.innerHTML = `
      ${backLink()}
      <div class="page-head">
        <div>
          <h1>Teams</h1>
          <p class="sub">Teams added here can play every game and appear on the leaderboard.</p>
        </div>
      </div>

      <form class="panel" id="add-form">
        <h2>Add a team</h2>
        <div class="add-row">
          <input class="input" id="new-name" maxlength="30" placeholder="Team name" autocomplete="off" required />
          <button class="btn btn-primary" type="submit">Add</button>
        </div>
      </form>

      <section class="panel">
        <h2>${list.length} team${list.length === 1 ? "" : "s"}</h2>
        ${list.length ? "" : `<p class="empty">No teams yet.</p>`}
        <ul class="list">
          ${list.map((t) => `
            <li class="team-item" style="${teamStyle(t)}" data-id="${esc(t.id)}">
              <span class="dot"></span>
              <input class="input" value="${esc(t.name)}" maxlength="30" aria-label="Team name" />
              <button class="icon-btn" type="button" data-delete aria-label="Delete ${esc(t.name)}">✕</button>
            </li>`).join("")}
        </ul>
      </section>`;

    const form = el.querySelector("#add-form");
    const input = el.querySelector("#new-name");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      busy(form.querySelector("button"), async () => {
        const team = await api("teams", { method: "POST", body: { name: input.value } });
        list.push(team);
        render();
        el.querySelector("#new-name").focus();
        toast(`${team.name} added.`, true);
      });
    });

    el.querySelectorAll(".team-item").forEach((row) => {
      const team = list.find((t) => t.id === row.dataset.id);
      const nameInput = row.querySelector("input");
      nameInput.addEventListener("change", () =>
        busy(null, async () => {
          const updated = await api(`teams/${team.id}`, { method: "PATCH", body: { name: nameInput.value } });
          team.name = updated.name;
          toast("Team renamed.", true);
        }).finally(() => { nameInput.value = team.name; }));
      nameInput.addEventListener("keydown", (e) => { if (e.key === "Enter") nameInput.blur(); });
      row.querySelector("[data-delete]").addEventListener("click", (e) => {
        if (!confirm(`Delete “${team.name}”? Its points in every game will be deleted too.`)) return;
        busy(e.currentTarget, async () => {
          await api(`teams/${team.id}`, { method: "DELETE" });
          list = list.filter((t) => t !== team);
          render();
          toast("Team deleted.", true);
        });
      });
    });
  }

  render();
  if (!list.length) el.querySelector("#new-name").focus();
}
