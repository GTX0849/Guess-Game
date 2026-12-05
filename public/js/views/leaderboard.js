// Public leaderboard: total of all three games. Refreshes every few seconds,
// so it can stay on a projector while marks are entered elsewhere.

import { api } from "../api.js";
import { backLink, esc, loading, teamStyle } from "../ui.js";

const REFRESH_MS = 5000;

export default async function leaderboard(el) {
  loading(el);
  let last = "";
  let timer;

  async function refresh(first) {
    try {
      const data = await api("leaderboard");
      const key = JSON.stringify(data.teams);
      if (key !== last) {
        last = key;
        render(data.teams, first);
      }
    } catch (e) {
      if (first) el.innerHTML = `${backLink()}<div class="panel empty">${esc(e.message)}</div>`;
    }
  }

  function render(teams, animate) {
    el.innerHTML = `
      ${backLink()}
      <div class="page-head">
        <div>
          <h1>🏆 Leaderboard</h1>
          <p class="sub">Guess Game + Formation Making + Cup Game. Updates automatically.</p>
        </div>
      </div>
      ${!teams.length ? `<div class="panel empty">No teams yet.</div>` : `
      <ol class="board">
        <li class="board-row board-head" aria-hidden="true">
          <span class="pos">#</span><span>Team</span>
          <span class="games"><span class="num">Guess</span><span class="num">Formation</span><span class="num">Cup</span></span>
          <span class="total">Total</span>
        </li>
        ${teams.map((t, i) => `
          <li class="board-row${t.rank === 1 && t.total > 0 ? " first" : ""}" style="${teamStyle(t)};${animate ? `animation-delay:${i * 60}ms` : "animation:none"}">
            <span class="pos">${t.rank === 1 && t.total > 0 ? "🏆" : t.rank}</span>
            <span class="team">${esc(t.name)}</span>
            <span class="games">
              <span class="num"><small>Guess </small>${t.games.guess}</span>
              <span class="num"><small>Formation </small>${t.games.formation}</span>
              <span class="num"><small>Cup </small>${t.games.cup}</span>
            </span>
            <span class="total">${t.total}</span>
          </li>`).join("")}
      </ol>`}`;
  }

  await refresh(true);
  timer = setInterval(() => { if (!document.hidden) refresh(false); }, REFRESH_MS);
  return () => clearInterval(timer);
}
