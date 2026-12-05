// Formation Making and Cup Game: the admin picks the teams playing and enters
// each team's marks round by round. Totals feed the leaderboard.

import { api } from "../api.js";
import { backLink, busy, esc, loading, teamStyle, toast } from "../ui.js";

const GAMES = {
  formation: {
    title: "Formation Making",
    icon: "🧑‍🤝‍🧑",
    about: "A shape or word is called out and teams form it. Give each team marks for how well they did.",
  },
  cup: {
    title: "Cup Game",
    icon: "🥤",
    about: "Teams play the cup challenge. Enter each team's marks after every round.",
  },
};

export default async function manual(el, ctx) {
  const meta = GAMES[ctx.game];
  loading(el);
  let [teams, data] = await Promise.all([api("teams"), api(`manual/${ctx.game}`)]);
  let current = data.rounds.length ? data.rounds[data.rounds.length - 1].round : 1;

  const teamById = (id) => teams.find((t) => t.id === id);
  const playing = () => data.teamIds.map(teamById).filter(Boolean);
  const roundNumbers = () => {
    const saved = data.rounds.map((r) => r.round);
    return saved.includes(current) ? saved : [...saved, current].sort((a, b) => a - b);
  };
  const totalFor = (id) => data.rounds.reduce((sum, r) => sum + (r.marks[id] || 0), 0);

  function render() {
    const saved = data.rounds.find((r) => r.round === current);
    el.innerHTML = `
      ${backLink()}
      <div class="page-head">
        <div>
          <h1>${meta.icon} ${meta.title}</h1>
          <p class="sub">${meta.about}</p>
        </div>
      </div>

      ${!teams.length ? `<div class="panel empty">No teams yet.<br /><br /><a class="btn btn-primary" href="#/teams">＋ Add Team</a></div>` : `
      <section class="panel">
        <h2>Teams playing</h2>
        <div class="team-picks" id="picks">
          ${teams.map((t) => `
            <label class="team-pick" style="${teamStyle(t)}">
              <input type="checkbox" value="${esc(t.id)}" ${data.teamIds.includes(t.id) ? "checked" : ""} /><span>${esc(t.name)}</span>
            </label>`).join("")}
        </div>
      </section>

      <section class="panel">
        <h2>Totals</h2>
        <div class="totals">
          ${playing().map((t) => `
            <span class="chip active" style="${teamStyle(t)}"><span class="chip-name">${esc(t.name)}</span><span class="chip-score">${totalFor(t.id)}</span></span>`).join("") || `<span class="muted">Pick the teams playing above.</span>`}
        </div>
      </section>

      <form class="panel" id="marks-form">
        <div class="round-tabs" role="tablist">
          ${roundNumbers().map((n) => `<button type="button" class="round-tab${n === current ? " active" : ""}" data-round="${n}" role="tab" aria-selected="${n === current}">Round ${n}</button>`).join("")}
          <button type="button" class="round-tab new" id="new-round">＋ New round</button>
        </div>
        ${playing().length ? `
        <ul class="marks-list">
          ${playing().map((t) => `
            <li class="mark-row" style="${teamStyle(t)}">
              <span class="name">${esc(t.name)}</span>
              <input class="input" type="number" inputmode="numeric" step="1" name="${esc(t.id)}" value="${saved?.marks[t.id] ?? ""}" placeholder="0" aria-label="Marks for ${esc(t.name)}" />
            </li>`).join("")}
        </ul>
        <div class="row">
          <button class="btn btn-primary" type="submit">Save round ${current}</button>
          <span class="spacer"></span>
          ${saved ? `<button class="btn btn-danger btn-small" type="button" id="delete-round">Delete round ${current}</button>` : `<span class="muted small">Not saved yet</span>`}
        </div>` : `<p class="empty">Pick the teams playing above.</p>`}
      </form>`}`;

    if (!teams.length) return;

    el.querySelector("#picks").addEventListener("change", () =>
      busy(null, async () => {
        const teamIds = [...el.querySelectorAll("#picks input:checked")].map((i) => i.value);
        data = await api(`manual/${ctx.game}/teams`, { method: "PUT", body: { teamIds } });
        render();
      }));

    el.querySelectorAll("[data-round]").forEach((b) => {
      b.onclick = () => { current = Number(b.dataset.round); render(); };
    });
    el.querySelector("#new-round").onclick = () => {
      current = Math.max(0, ...data.rounds.map((r) => r.round)) + 1;
      render();
      el.querySelector(".mark-row input")?.focus();
    };

    const form = el.querySelector("#marks-form");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const marks = {};
      form.querySelectorAll(".mark-row input").forEach((i) => {
        if (i.value.trim() !== "") marks[i.name] = Number(i.value);
      });
      busy(form.querySelector('button[type="submit"]'), async () => {
        data = await api(`manual/${ctx.game}/round/${current}`, { method: "PUT", body: { marks } });
        toast(`Round ${current} saved.`, true);
        render();
      });
    });
    el.querySelector("#delete-round")?.addEventListener("click", (e) => {
      if (!confirm(`Delete all marks in round ${current}?`)) return;
      busy(e.currentTarget, async () => {
        data = await api(`manual/${ctx.game}/round/${current}`, { method: "DELETE" });
        current = data.rounds.length ? data.rounds[data.rounds.length - 1].round : 1;
        toast("Round deleted.", true);
        render();
      });
    });
  }

  render();
}
