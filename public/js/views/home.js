import { api } from "../api.js";
import { esc, teamStyle } from "../ui.js";

export default async function home(el) {
  el.innerHTML = `
    <section class="home-hero">
      <h1>OBT@<wbr />Yeshwanthpur</h1>
      <p class="tagline">Team Building Activity</p>
      <p>Pick a game to play</p>
    </section>

    <div class="game-cards">
      <a class="game-card" href="#/guess" style="--accent:#ff9933">
        <div class="mini-cubes" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <h2>Guess Game</h2>
        <p>A photo is hidden behind cubes. Open cubes one by one and name the person. Fewer cubes, more points.</p>
        <span class="tag">Auto scoring</span>
      </a>
      <a class="game-card" href="#/formation" style="--accent:#3fa9f5">
        <div class="game-icon" aria-hidden="true">🧑‍🤝‍🧑</div>
        <h2>Formation Making</h2>
        <p>Teams form the shape or word that's called out. The best formation earns the most marks.</p>
        <span class="tag">Marks by admin</span>
      </a>
      <a class="game-card" href="#/cup" style="--accent:#22b573">
        <div class="game-icon" aria-hidden="true">🥤</div>
        <h2>Cup Game</h2>
        <p>Teams take on the cup challenge. The admin enters each team's marks round by round.</p>
        <span class="tag">Marks by admin</span>
      </a>
    </div>

    <div class="home-actions">
      <a class="btn btn-primary btn-big" href="#/teams">＋ Add Team</a>
      <a class="btn btn-ghost btn-big" href="#/leaderboard">🏆 View Leaderboard</a>
    </div>
    <div class="home-teams" id="home-teams"></div>`;

  try {
    const teams = await api("teams");
    el.querySelector("#home-teams").innerHTML = teams.length
      ? teams.map((t) => `<span class="team-tag" style="${teamStyle(t)}"><span class="dot"></span>${esc(t.name)}</span>`).join("")
      : `<span class="muted small">No teams yet. Tap “Add Team” to create them.</span>`;
  } catch { /* the home page still works without the team list */ }
}
