(() => {
  "use strict";

  const TILES = 9;
  const POINTS_MAX = 100;
  const POINTS_PER_TILE = 10;
  const MAX_TEAMS = 12;
  const API = "https://en.wikipedia.org/w/api.php";
  const STORE_KEY = "revealTheStar.v2";
  const PALETTE = ["#ff9933", "#22b573", "#3fa9f5", "#ff5fa2", "#a77bff", "#ffd23f",
                   "#ef4f4f", "#2ad1c9", "#ff7f50", "#9ccc65", "#c792ea", "#f5a3c7"];

  const $ = (id) => document.getElementById(id);
  const el = {
    screens: { start: $("screen-start"), game: $("screen-game"), end: $("screen-end") },
    setup: $("setup"),
    teamList: $("team-list"),
    btnAddTeam: $("btn-add-team"),
    btnStart: $("btn-start"),
    startError: $("start-error"),
    hudRound: $("hud-round"),
    btnQuit: $("btn-quit"),
    scoreboard: $("scoreboard"),
    box: $("box"),
    img: $("actor-img"),
    loader: $("loader"),
    grid: $("grid"),
    worth: $("worth"),
    turnName: $("turn-name"),
    options: $("options"),
    result: $("result"),
    resultTitle: $("result-title"),
    resultName: $("result-name"),
    resultMeta: $("result-meta"),
    creditLink: $("credit-link"),
    btnNext: $("btn-next"),
    endTitle: $("end-title"),
    leaderboard: $("leaderboard"),
    btnAgain: $("btn-again"),
    btnNew: $("btn-new"),
  };

  /* ---------- helpers ---------- */

  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const chunk = (arr, size) =>
    Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(i * size, i * size + size));
  const uid = () => Math.random().toString(36).slice(2, 9);

  /* ---------- saved state (localStorage) ---------- */
  // Everything needed to resume after a refresh lives in `S` and is saved on every change.

  const newTeam = (teams) => ({
    id: uid(),
    name: "",
    color: PALETTE.find((c) => !teams.some((t) => t.color === c)) || PALETTE[teams.length % PALETTE.length],
    score: 0,
    correct: 0,
  });

  function freshState() {
    const teams = [];
    teams.push(newTeam(teams));
    teams.push(newTeam(teams));
    return { screen: "start", teams, turns: 5, rounds: [], round: 0 };
  }

  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && Array.isArray(s.teams) && s.teams.length && Array.isArray(s.rounds)) {
        if (s.screen !== "start" && !s.rounds.length) s.screen = "start";
        return s;
      }
    } catch { /* corrupt or unavailable storage: start fresh */ }
    return freshState();
  }

  const S = loadState();
  const save = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(S));
    } catch { /* storage full or blocked: the game still works, it just won't survive a refresh */ }
  };

  const teamName = (t) => t.name.trim() || `Team ${S.teams.indexOf(t) + 1}`;
  const currentRound = () => S.rounds[S.round];
  const currentTeam = () => S.teams[S.round % S.teams.length];
  const worth = (r) => Math.max(POINTS_PER_TILE, POINTS_MAX - r.revealed.length * POINTS_PER_TILE);

  /* ---------- actor photos: Wikipedia open API ---------- */

  let pool = [];

  async function fetchImages(list) {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      origin: "*",
      redirects: "1",
      prop: "pageimages|description",
      piprop: "thumbnail",
      pithumbsize: "800",
      pilimit: "50",
      titles: list.map((a) => a.title).join("|"),
    });
    const res = await fetch(`${API}?${params}`);
    if (!res.ok) throw new Error(`Wikipedia API returned ${res.status}`);
    const q = (await res.json()).query || {};
    const normalized = q.normalized || [];
    const redirects = q.redirects || [];
    const pages = new Map((q.pages || []).map((p) => [p.title, p]));
    const resolve = (title) => {
      const n = normalized.find((x) => x.from === title);
      const t = n ? n.to : title.replace(/_/g, " ");
      const r = redirects.find((x) => x.from === t);
      return r ? r.to : t;
    };
    return list
      .map((actor) => {
        const page = pages.get(resolve(actor.title));
        if (!page || !page.thumbnail) return null;
        return {
          ...actor,
          img: page.thumbnail.source,
          desc: page.description || "",
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`,
        };
      })
      .filter(Boolean);
  }

  async function loadPool() {
    el.btnStart.disabled = true;
    el.btnStart.textContent = "Loading stars…";
    el.startError.textContent = "";
    // A failed batch only loses those 50 actors, not the whole game.
    const results = await Promise.allSettled(chunk(window.ACTORS, 50).map(fetchImages));
    pool = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    el.btnStart.disabled = false;
    if (pool.length >= 4) {
      el.btnStart.textContent = "Start game";
    } else {
      pool = [];
      el.btnStart.textContent = "Retry";
      el.startError.textContent = "Couldn't reach Wikipedia. Check your connection and retry.";
    }
  }
  let poolReady = loadPool();

  function preload(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image failed: " + src));
      img.src = src;
    });
  }

  /* ---------- cubes ---------- */

  function buildGrid() {
    el.grid.innerHTML = "";
    for (let i = 0; i < TILES; i++) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile";
      tile.setAttribute("aria-label", `Open cube ${i + 1}`);
      tile.innerHTML = `<span class="tile-face">${i + 1}</span>`;
      el.grid.appendChild(tile);
    }
  }

  function setTiles(revealed, animate) {
    if (!animate) el.grid.classList.add("no-anim");
    [...el.grid.children].forEach((t, i) => {
      const open = revealed.includes(i);
      t.classList.toggle("revealed", open);
      t.disabled = open;
    });
    if (!animate) {
      void el.grid.offsetWidth; // apply instantly, then re-enable animations
      el.grid.classList.remove("no-anim");
    }
  }

  let busy = true; // true while a round's photo is loading

  function openCube(i) {
    const r = currentRound();
    if (busy || !r || r.picked || i < 0 || i >= TILES || r.revealed.includes(i)) return;
    r.revealed.push(i);
    save();
    el.grid.children[i].classList.add("revealed");
    el.grid.children[i].disabled = true;
    el.worth.textContent = String(worth(r));
  }

  function revealAllCubes() {
    [...el.grid.children]
      .filter((t) => !t.classList.contains("revealed"))
      .forEach((t, i) => setTimeout(() => { t.classList.add("revealed"); t.disabled = true; }, i * 60));
  }

  /* ---------- game flow ---------- */

  function pickOptions(answer) {
    const others = pool.filter((a) => a.title !== answer.title && a.name !== answer.name);
    const same = shuffle(others.filter((a) => answer.g === "x" || a.g === answer.g));
    const rest = shuffle(others.filter((a) => !same.includes(a)));
    return shuffle([answer, ...same.concat(rest).slice(0, 3)]).map((a) => ({ title: a.title, name: a.name }));
  }

  const keepActor = (a) => ({ title: a.title, name: a.name, g: a.g, ind: a.ind, img: a.img, url: a.url, desc: a.desc });

  async function startGame() {
    el.startError.textContent = "";
    await poolReady;
    if (!pool.length) {
      poolReady = loadPool();
      return;
    }
    const total = Math.min(S.turns * S.teams.length, pool.length);
    S.rounds = shuffle(pool).slice(0, total).map((a) => ({
      actor: keepActor(a), options: pickOptions(a), revealed: [], picked: null, points: 0,
    }));
    S.teams.forEach((t) => { t.score = 0; t.correct = 0; });
    S.round = 0;
    S.screen = "game";
    save();
    render();
  }

  async function showRound() {
    const r = currentRound();
    busy = true;
    renderHud();
    el.result.hidden = true;
    el.options.innerHTML = "";
    el.img.classList.remove("show");
    setTiles(r.revealed, false);
    el.loader.classList.add("show");

    try {
      await preload(r.actor.img);
    } catch {
      // Photo failed: swap in another star if this round hasn't been played yet.
      await poolReady;
      const used = new Set(S.rounds.map((x) => x.actor.title));
      const spare = !r.picked && !r.revealed.length && shuffle(pool).find((a) => !used.has(a.title));
      if (spare) {
        Object.assign(r, { actor: keepActor(spare), options: pickOptions(spare) });
        save();
        return showRound();
      }
    }
    if (r !== currentRound()) return; // the game moved on while loading

    el.img.src = r.actor.img;
    el.img.alt = r.picked ? r.actor.name : "Hidden star photo";
    el.loader.classList.remove("show");
    el.img.classList.add("show");

    r.options.forEach((opt, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn option";
      b.dataset.title = opt.title;
      b.innerHTML = `<kbd>${"ABCD"[i]}</kbd><span></span>`;
      b.lastChild.textContent = opt.name;
      el.options.appendChild(b);
    });

    busy = false;
    if (r.picked) showResult(false);
  }

  function answer(btn) {
    const r = currentRound();
    if (busy || !r || r.picked || !btn) return;
    const team = currentTeam();
    r.picked = btn.dataset.title;
    const correct = r.picked === r.actor.title;
    r.points = correct ? worth(r) : 0;
    if (correct) {
      team.score += r.points;
      team.correct += 1;
    }
    save();
    renderScoreboard();
    showResult(true);
  }

  function showResult(animate) {
    const r = currentRound();
    const team = currentTeam();
    const correct = r.picked === r.actor.title;

    [...el.options.children].forEach((b) => {
      b.disabled = true;
      if (b.dataset.title === r.actor.title) b.classList.add("correct");
      else if (b.dataset.title === r.picked) b.classList.add("wrong");
    });

    if (animate) revealAllCubes();
    else setTiles([...Array(TILES).keys()], false);
    el.img.alt = r.actor.name;

    el.resultTitle.textContent = correct ? `${teamName(team)} scores +${r.points}!` : `Not quite, ${teamName(team)}!`;
    el.resultTitle.className = "result-title " + (correct ? "good" : "bad");
    el.resultName.textContent = r.actor.name;
    el.resultMeta.textContent = r.actor.ind ? `${r.actor.ind} cinema` : r.actor.desc || "";
    el.resultMeta.hidden = !el.resultMeta.textContent;
    el.creditLink.href = r.actor.url;
    const last = S.round + 1 >= S.rounds.length;
    el.btnNext.textContent = last ? "See who won →" : `${teamName(S.teams[(S.round + 1) % S.teams.length])}'s turn →`;
    el.result.hidden = false;
    if (animate) {
      el.btnNext.focus({ preventScroll: true });
      el.result.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function next() {
    const r = currentRound();
    if (busy || !r || !r.picked) return;
    S.round += 1;
    if (S.round >= S.rounds.length) S.screen = "end";
    save();
    render();
  }

  function quitGame() {
    if (!confirm("End this game and go back to team setup? Scores will be lost.")) return;
    S.screen = "start";
    S.rounds = [];
    S.round = 0;
    save();
    render();
  }

  /* ---------- rendering ---------- */

  function showScreen(name) {
    Object.entries(el.screens).forEach(([key, node]) => node.classList.toggle("active", key === name));
    window.scrollTo({ top: 0 });
  }

  function renderSetup() {
    el.teamList.innerHTML = "";
    S.teams.forEach((t, i) => {
      const li = document.createElement("li");
      li.className = "team-row";
      li.style.setProperty("--team", t.color);
      li.innerHTML = `
        <span class="dot" aria-hidden="true"></span>
        <input maxlength="18" autocomplete="off" />
        <button type="button" class="remove" aria-label="Remove team">✕</button>`;
      const input = li.querySelector("input");
      input.value = t.name;
      input.placeholder = `Team ${i + 1}`;
      input.setAttribute("aria-label", `Team ${i + 1} name`);
      input.addEventListener("input", () => { t.name = input.value; save(); });
      const remove = li.querySelector(".remove");
      remove.disabled = S.teams.length <= 1;
      remove.addEventListener("click", () => {
        S.teams = S.teams.filter((x) => x !== t);
        save();
        renderSetup();
      });
      el.teamList.appendChild(li);
    });
    el.btnAddTeam.disabled = S.teams.length >= MAX_TEAMS;
    el.setup.querySelectorAll('input[name="turns"]').forEach((r) => { r.checked = Number(r.value) === S.turns; });
  }

  function renderScoreboard() {
    const active = S.screen === "game" ? S.round % S.teams.length : -1;
    el.scoreboard.innerHTML = "";
    S.teams.forEach((t, i) => {
      const li = document.createElement("li");
      li.className = "chip" + (i === active ? " active" : "");
      li.style.setProperty("--team", t.color);
      li.innerHTML = `<span class="chip-name"></span><span class="chip-score"></span>`;
      li.firstChild.textContent = teamName(t);
      li.lastChild.textContent = String(t.score);
      if (i === active) li.setAttribute("aria-current", "true");
      el.scoreboard.appendChild(li);
    });
    el.scoreboard.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "center" });
  }

  function renderHud() {
    const r = currentRound();
    const team = currentTeam();
    el.hudRound.textContent = `${S.round + 1}/${S.rounds.length}`;
    renderScoreboard();
    el.box.style.setProperty("--team", team.color);
    el.turnName.textContent = teamName(team);
    el.turnName.style.color = team.color;
    el.worth.textContent = String(worth(r));
  }

  function renderEnd() {
    const ranked = S.teams.slice().sort((a, b) => b.score - a.score);
    const top = ranked[0].score;
    const winners = ranked.filter((t) => t.score === top);
    el.endTitle.textContent =
      S.teams.length === 1 ? `${teamName(winners[0])} scored ${top}!`
      : winners.length > 1 ? `It's a tie: ${winners.map(teamName).join(" & ")}!`
      : `${teamName(winners[0])} wins!`;
    const turns = Math.round(S.rounds.length / S.teams.length);
    el.leaderboard.innerHTML = "";
    ranked.forEach((t) => {
      const li = document.createElement("li");
      li.className = "rank" + (t.score === top ? " winner" : "");
      li.style.setProperty("--team", t.color);
      li.innerHTML = `<span class="rank-name"></span><span class="rank-correct"></span><span class="rank-score"></span>`;
      li.children[0].textContent = teamName(t);
      li.children[1].textContent = `${t.correct}/${turns} correct`;
      li.children[2].textContent = String(t.score);
      el.leaderboard.appendChild(li);
    });
  }

  function render() {
    showScreen(S.screen);
    if (S.screen === "start") renderSetup();
    else if (S.screen === "game") showRound();
    else renderEnd();
  }

  /* ---------- events ---------- */

  el.grid.addEventListener("click", (e) => {
    const tile = e.target.closest(".tile");
    if (tile) openCube([...el.grid.children].indexOf(tile));
  });
  el.options.addEventListener("click", (e) => answer(e.target.closest(".option")));
  el.btnNext.addEventListener("click", next);
  el.btnQuit.addEventListener("click", quitGame);
  el.btnAgain.addEventListener("click", () => {
    el.btnAgain.disabled = true;
    startGame().finally(() => { el.btnAgain.disabled = false; });
  });
  el.btnNew.addEventListener("click", () => {
    S.screen = "start";
    S.rounds = [];
    save();
    render();
  });
  el.btnAddTeam.addEventListener("click", () => {
    if (S.teams.length >= MAX_TEAMS) return;
    S.teams.push(newTeam(S.teams));
    save();
    renderSetup();
    el.teamList.lastElementChild.querySelector("input").focus();
  });
  el.setup.addEventListener("change", (e) => {
    if (e.target.name === "turns") { S.turns = Number(e.target.value); save(); }
  });
  el.setup.addEventListener("submit", (e) => {
    e.preventDefault();
    startGame();
  });

  document.addEventListener("keydown", (e) => {
    if (S.screen !== "game" || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (/^[1-9]$/.test(k)) openCube(Number(k) - 1);
    else if (k.length === 1 && "abcd".includes(k)) answer(el.options.children["abcd".indexOf(k)]);
    else if (k === "enter" && currentRound()?.picked && document.activeElement !== el.btnNext) next();
  });

  /* ---------- init ---------- */

  buildGrid();
  render();
})();
