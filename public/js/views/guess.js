// Guess Game, run by the host (admin):
// 1. The team asks for cubes; the host taps them. Points drop as cubes open (first cube free).
// 2. The team says a name out loud. The host presses Reveal: all cubes open, the name shows,
//    and the points are locked in.
// 3. The host presses Correct (points go to the team) or Wrong (no points), then Next.

import { api } from "../api.js";
import { backLink, busy, esc, loading, teamStyle, toast } from "../ui.js";

const worth = (rules, opened) =>
  opened <= 1 ? rules.maxPoints : Math.max(rules.minPoints, rules.maxPoints - (opened - 1) * rules.perCube);

export default async function guess(el) {
  loading(el);
  let teams = [];
  let view = null;
  let scores = {};
  let shownRound = -1; // which round the box was built for
  let chain = Promise.resolve();
  let alive = true;

  const teamById = (id) => teams.find((t) => t.id === id) || { name: "Deleted team", color: "#888" };

  async function load() {
    [teams, view] = await Promise.all([api("teams"), api("guess")]);
    if (view.active) await loadScores();
  }
  async function loadScores() {
    const board = await api("leaderboard");
    scores = Object.fromEntries(board.teams.map((t) => [t.id, t.games.guess]));
  }

  // Server actions run one at a time so quick taps never overtake each other.
  function enqueue(fn) {
    chain = chain.then(fn).catch(async (e) => {
      toast(e.message);
      view = await api("guess").catch(() => view);
      shownRound = -1;
      render();
    });
    return chain;
  }

  function render() {
    if (!alive) return;
    if (!view.active) return renderSetup();
    if (view.finished) return renderFinished();
    if (view.round !== shownRound) buildRound();
    updateRound();
  }

  /* ---------- setup ---------- */

  async function renderSetup() {
    shownRound = -1;
    loading(el);
    const [settings, people] = await Promise.all([api("settings"), api("people")]);
    if (!alive) return;
    const unused = people.filter((p) => !p.used).length;
    const rules = `Starts at <b>${settings.maxPoints}</b> points · first cube is free · then −${settings.perCube} per cube · never below ${settings.minPoints}.`;

    el.innerHTML = `
      ${backLink()}
      <div class="page-head">
        <div>
          <h1>Guess Game</h1>
          <p class="sub">${rules}</p>
        </div>
      </div>
      ${!teams.length ? `
        <div class="panel empty">No teams yet.<br /><br /><a class="btn btn-primary" href="#/teams">＋ Add Team</a></div>` : !unused ? `
        <div class="panel empty">There are no unused photos.<br /><br /><a class="btn btn-primary" href="#/admin/photos">Add photos</a></div>` : `
        <form class="panel" id="setup">
          <h2>Teams playing</h2>
          <p class="muted small" style="margin-top:-6px">Turns go in this order. Untick teams that aren't playing.</p>
          <div class="team-picks">
            ${teams.map((t) => `
              <label class="team-pick" style="${teamStyle(t)}">
                <input type="checkbox" name="team" value="${esc(t.id)}" checked /><span>${esc(t.name)}</span>
              </label>`).join("")}
          </div>

          <div class="form-grid" style="margin-top:20px">
            <div class="field">
              <label>Turns per team</label>
              <div class="seg">
                ${[1, 2, 3, 5, 10].map((n) => `<label><input type="radio" name="turns" value="${n}" ${n === 3 ? "checked" : ""} /><span>${n}</span></label>`).join("")}
              </div>
            </div>
            <div class="field">
              <label>Number of cubes</label>
              <div class="seg">
                ${[3, 4, 5].map((n) => `<label><input type="radio" name="grid" value="${n}" ${n === settings.grid ? "checked" : ""} /><span>${n}×${n} · ${n * n}</span></label>`).join("")}
              </div>
            </div>
          </div>
          <p class="muted small" id="photo-note"></p>
          <button class="btn btn-primary btn-big" type="submit">Start Guess Game</button>
        </form>`}`;

    const form = el.querySelector("#setup");
    if (!form) return;
    const note = el.querySelector("#photo-note");
    const update = () => {
      const picked = form.querySelectorAll('input[name="team"]:checked').length;
      const turns = Number(form.querySelector('input[name="turns"]:checked').value);
      const need = picked * turns;
      note.innerHTML = picked
        ? `${unused} unused photo${unused === 1 ? "" : "s"}. This game needs ${need}.` +
          (need > unused ? ` <b style="color:#ffb3b3">Each team will get ${Math.floor(unused / picked) || 0} turn(s) instead.</b>` : "")
        : `<b style="color:#ffb3b3">Pick at least one team.</b>`;
    };
    form.addEventListener("change", update);
    update();
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const teamIds = [...form.querySelectorAll('input[name="team"]:checked')].map((i) => i.value);
      busy(form.querySelector('button[type="submit"]'), async () => {
        view = await api("guess/start", {
          method: "POST",
          body: {
            teamIds,
            turns: Number(form.querySelector('input[name="turns"]:checked').value),
            grid: Number(form.querySelector('input[name="grid"]:checked').value),
          },
        });
        await loadScores();
        render();
      });
    });
  }

  /* ---------- playing a round ---------- */

  function buildRound() {
    shownRound = view.round;
    const n = view.grid;
    const tiles = Array.from({ length: n * n }, (_, i) => {
      const alt = (Math.floor(i / n) + (i % n)) % 2 === 1;
      return `<button type="button" class="tile${alt ? " alt" : ""}" data-cube="${i}" aria-label="Open cube ${i + 1}">
        <span class="tile-face">${i + 1}</span></button>`;
    }).join("");

    el.innerHTML = `
      <div class="hud">
        <div class="hud-top">
          <a class="back" href="#/" style="margin:0">← Home</a>
          <span class="round-label">Turn <strong id="round"></strong></span>
          <button class="btn btn-danger btn-small" id="end">End game</button>
        </div>
        <ol class="scoreboard" id="scoreboard" aria-label="Guess Game points"></ol>
      </div>
      <div class="play">
        <div class="box-wrap">
          <div class="box" id="box">
            <div class="stage">
              <div class="spinner" id="spinner"></div>
              <img class="photo" id="photo" alt="Hidden photo" draggable="false" />
              <div class="grid no-anim" id="grid" style="--n:${n}">${tiles}</div>
            </div>
          </div>
          <p class="worth" id="worth"></p>
        </div>
        <div class="host-panel" id="panel"></div>
      </div>`;

    const img = el.querySelector("#photo");
    img.onload = () => {
      img.classList.add("show");
      el.querySelector("#spinner")?.remove();
    };
    img.onerror = () => {
      el.querySelector("#spinner")?.remove();
      toast("This photo couldn't be loaded. Reveal and mark it, or end the game.");
    };
    img.src = view.photo;

    el.querySelector("#grid").addEventListener("click", (e) => {
      const tile = e.target.closest(".tile");
      if (!tile || view.revealed || tile.classList.contains("open")) return;
      const cube = Number(tile.dataset.cube);
      view.opened = [...view.opened, cube];
      view.points = worth(view.rules, view.opened.length);
      updateRound();
      enqueue(async () => {
        await api("guess/open", { method: "POST", body: { cube } });
      });
    });

    el.querySelector("#end").addEventListener("click", () => {
      if (!confirm("End the Guess Game now? Points already won are kept.")) return;
      enqueue(async () => {
        view = await api("guess/end", { method: "POST" });
        render();
      });
    });

    requestAnimationFrame(() => el.querySelector("#grid")?.classList.remove("no-anim"));
  }

  function updateRound() {
    const team = teamById(view.teamId);
    const n = view.grid;
    el.querySelector("#round").textContent = `${view.round + 1} / ${view.total}`;
    el.querySelector("#box").setAttribute("style", teamStyle(team));
    el.querySelector("#scoreboard").innerHTML = view.teamIds.map((id) => {
      const t = teamById(id);
      return `<li class="chip${id === view.teamId ? " active" : ""}" style="${teamStyle(t)}">
        <span class="chip-name">${esc(t.name)}</span><span class="chip-score">${scores[id] || 0}</span></li>`;
    }).join("");
    el.querySelectorAll(".tile").forEach((tile) => {
      const open = view.revealed || view.opened.includes(Number(tile.dataset.cube));
      tile.classList.toggle("open", open);
      tile.disabled = open;
    });
    const opened = view.opened.length;
    el.querySelector("#worth").innerHTML = view.revealed
      ? `Locked at <strong>${view.points}</strong> pts · ${opened} of ${n * n} cubes opened`
      : `Worth <strong>${view.points}</strong> pts · ${opened} of ${n * n} cubes opened${opened === 0 ? " · first cube is free" : ""}`;

    const panel = el.querySelector("#panel");
    const name = `<b>${esc(team.name)}</b>`;
    const nextTeam = view.round + 1 < view.total ? teamById(view.teamIds[(view.round + 1) % view.teamIds.length]) : null;

    if (!view.revealed) {
      panel.innerHTML = `
        <h2 class="turn-title" style="${teamStyle(team)}">Now playing: ${name}</h2>
        <p class="host-hint">Tap the cubes the team asks for. When they say their answer, press <b>Reveal</b>.</p>
        <button class="btn btn-primary btn-big" id="reveal">Reveal</button>`;
      panel.querySelector("#reveal").onclick = (e) => {
        e.currentTarget.disabled = true;
        enqueue(async () => {
          view = await api("guess/reveal", { method: "POST" });
          updateRound();
        });
      };
    } else if (!view.result) {
      panel.innerHTML = `
        <p class="muted" style="margin:0">It's…</p>
        <div class="reveal-name">${esc(view.name)}</div>
        <p class="host-hint">Did ${name} say the right name?</p>
        <div class="judge">
          <button class="btn btn-good" data-correct="1">✓ Correct <small>+${view.points}</small></button>
          <button class="btn btn-bad" data-correct="0">✗ Wrong</button>
        </div>`;
      panel.querySelectorAll("[data-correct]").forEach((b) => {
        b.onclick = () => {
          panel.querySelectorAll("button").forEach((x) => { x.disabled = true; });
          enqueue(async () => {
            view = await api("guess/judge", { method: "POST", body: { correct: b.dataset.correct === "1" } });
            await loadScores();
            updateRound();
          });
        };
      });
    } else {
      const good = view.result === "correct";
      panel.innerHTML = `
        <div class="reveal-name" style="animation:none">${esc(view.name)}</div>
        <p class="verdict ${good ? "good" : "bad"}">${good ? `${esc(team.name)} scores +${view.points}!` : `No points for ${esc(team.name)}.`}</p>
        <button class="btn btn-primary btn-big" id="next">${nextTeam ? `Next: ${esc(nextTeam.name)} →` : "Finish game →"}</button>`;
      panel.querySelector("#next").onclick = (e) => {
        e.currentTarget.disabled = true;
        enqueue(async () => {
          view = await api("guess/next", { method: "POST" });
          render();
        });
      };
      panel.querySelector("#next").focus({ preventScroll: true });
    }
  }

  /* ---------- finished ---------- */

  function renderFinished() {
    shownRound = -1;
    const ranked = view.teamIds.map(teamById).map((t, i) => ({ ...t, points: scores[view.teamIds[i]] || 0 }))
      .sort((a, b) => b.points - a.points);
    el.innerHTML = `
      ${backLink()}
      <div class="panel center" style="max-width:560px;margin:0 auto">
        <div style="font-size:3rem">🎉</div>
        <h1 style="margin:6px 0 4px">Guess Game complete!</h1>
        <p class="muted">Guess Game points</p>
        <ol class="board" style="margin:16px 0">
          ${ranked.map((t, i) => `
            <li class="board-row${i === 0 ? " first" : ""}" style="${teamStyle(t)};grid-template-columns:40px 1fr auto">
              <span class="pos">${i === 0 ? "🏆" : i + 1}</span><span class="team">${esc(t.name)}</span><span class="total">${t.points}</span>
            </li>`).join("")}
        </ol>
        <div class="row" style="justify-content:center">
          <a class="btn btn-primary" href="#/leaderboard">🏆 View Leaderboard</a>
          <button class="btn btn-ghost" id="new">New Guess Game</button>
        </div>
      </div>`;
    el.querySelector("#new").onclick = (e) =>
      busy(e.currentTarget, async () => {
        view = await api("guess/end", { method: "POST" });
        render();
      });
  }

  // Keyboard shortcuts for a host on a laptop: R reveal, C correct, W wrong, Enter/N next.
  function onKey(e) {
    if (!view?.active || view.finished || e.target.closest("input, textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const click = (sel) => { const b = el.querySelector(sel); if (b && !b.disabled) { e.preventDefault(); b.click(); } };
    if (k === "r") click("#reveal");
    else if (k === "c") click('[data-correct="1"]');
    else if (k === "w") click('[data-correct="0"]');
    else if (k === "n" || (k === "enter" && document.activeElement?.id !== "next")) click("#next");
  }
  document.addEventListener("keydown", onKey);

  await load();
  render();

  return () => {
    alive = false;
    document.removeEventListener("keydown", onKey);
  };
}
