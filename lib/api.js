// All API routes. Used by api/main.js on Vercel and by server.js locally.

import { randomUUID } from "node:crypto";
import { query, getKV, setKV, delKV } from "./db.js";
import { login, isAdmin } from "./auth.js";

const PALETTE = ["#ff9933", "#22b573", "#3fa9f5", "#ff5fa2", "#a77bff", "#ffd23f",
                 "#ef4f4f", "#2ad1c9", "#ff7f50", "#9ccc65", "#c792ea", "#f5a3c7"];
const MANUAL_GAMES = ["formation", "cup"];
const DEFAULT_SETTINGS = { grid: 3, maxPoints: 100, perCube: 10, minPoints: 10 };
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const id = () => randomUUID().replace(/-/g, "").slice(0, 16);
const int = (v, lo, hi, name) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) fail(400, `${name} must be a whole number from ${lo} to ${hi}.`);
  return n;
};
const text = (v, name, max = 60) => {
  const s = String(v ?? "").trim();
  if (!s) fail(400, `${name} is required.`);
  if (s.length > max) fail(400, `${name} must be at most ${max} characters.`);
  return s;
};
const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/* ---------- shared data ---------- */

async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(await getKV("settings", {})) };
}

async function getTeams() {
  return query("SELECT id, name, color FROM teams ORDER BY created_at, id");
}

async function teamIdsOrAll(ids) {
  const all = (await getTeams()).map((t) => t.id);
  if (!Array.isArray(ids)) return all;
  return ids.filter((x) => all.includes(x));
}

/* ---------- Guess Game ---------- */
// The session lives in kv["guess"]. Points rules are frozen when the game starts.

const worth = (s, opened) =>
  opened <= 1 ? s.maxPoints : Math.max(s.minPoints, s.maxPoints - (opened - 1) * s.perCube);

async function guessView(s) {
  if (!s) return { active: false };
  const teamId = s.teamIds[s.round % s.teamIds.length];
  const view = {
    active: true,
    teamIds: s.teamIds,
    turns: s.turns,
    grid: s.grid,
    round: s.round,
    total: s.queue.length,
    finished: s.finished,
    rules: { maxPoints: s.maxPoints, perCube: s.perCube, minPoints: s.minPoints },
  };
  if (s.finished) return view;
  const personId = s.queue[s.round];
  Object.assign(view, {
    teamId,
    photo: `/api/photo/${personId}`,
    opened: s.opened,
    revealed: s.revealed,
    points: s.revealed ? s.points : worth(s, s.opened.length),
    result: s.result,
  });
  if (s.revealed) {
    const [p] = await query("SELECT name FROM people WHERE id = $1", [personId]);
    view.name = p ? p.name : "(photo deleted)";
  }
  return view;
}

async function guessSession() {
  const s = await getKV("guess", null);
  if (!s) fail(409, "No Guess Game is running.");
  return s;
}

const guessRoutes = {
  async "GET guess"() {
    return guessView(await getKV("guess", null));
  },

  async "POST guess/start"(body) {
    const settings = await getSettings();
    const teamIds = await teamIdsOrAll(body.teamIds);
    if (!teamIds.length) fail(400, "Pick at least one team.");
    const turns = int(body.turns, 1, 50, "Turns per team");
    const grid = int(body.grid ?? settings.grid, 2, 6, "Grid size");
    const unused = (await query("SELECT id FROM people WHERE used = false")).map((r) => r.id);
    const perTeam = Math.min(turns, Math.floor(unused.length / teamIds.length));
    if (perTeam < 1) {
      fail(400, `Not enough unused photos: ${unused.length} left for ${teamIds.length} teams. ` +
                "Add photos or mark some as unused in Admin.");
    }
    const session = {
      teamIds, // turns go in the order the admin picked the teams
      turns: perTeam,
      grid,
      queue: shuffle(unused).slice(0, perTeam * teamIds.length),
      round: 0,
      opened: [],
      revealed: false,
      points: null,
      result: null,
      finished: false,
      maxPoints: settings.maxPoints,
      perCube: settings.perCube,
      minPoints: settings.minPoints,
    };
    await setKV("guess", session);
    return guessView(session);
  },

  async "POST guess/open"(body) {
    const s = await guessSession();
    if (s.finished || s.revealed) fail(409, "This photo is already revealed.");
    const cube = int(body.cube, 0, s.grid * s.grid - 1, "Cube");
    if (!s.opened.includes(cube)) s.opened.push(cube);
    await setKV("guess", s);
    return guessView(s);
  },

  async "POST guess/reveal"() {
    const s = await guessSession();
    if (s.finished) fail(409, "The game is finished.");
    if (!s.revealed) {
      s.revealed = true;
      s.points = worth(s, s.opened.length);
      await query("UPDATE people SET used = true WHERE id = $1", [s.queue[s.round]]);
      await setKV("guess", s);
    }
    return guessView(s);
  },

  async "POST guess/judge"(body) {
    const s = await guessSession();
    if (!s.revealed) fail(409, "Reveal the photo first.");
    if (!s.result) {
      s.result = body.correct ? "correct" : "wrong";
      if (body.correct) {
        const teamId = s.teamIds[s.round % s.teamIds.length];
        await query("INSERT INTO scores (id, team_id, game, round, points) VALUES ($1, $2, 'guess', $3, $4)",
          [id(), teamId, s.round + 1, s.points]);
      }
      await setKV("guess", s);
    }
    return guessView(s);
  },

  async "POST guess/next"() {
    const s = await guessSession();
    if (!s.result) fail(409, "Mark the answer Correct or Wrong first.");
    s.round += 1;
    Object.assign(s, { opened: [], revealed: false, points: null, result: null });
    if (s.round >= s.queue.length) s.finished = true;
    await setKV("guess", s);
    return guessView(s);
  },

  async "POST guess/end"() {
    await delKV("guess");
    return { active: false };
  },
};

/* ---------- Formation Making & Cup Game (marks entered by the admin) ---------- */

function manualGame(game) {
  if (!MANUAL_GAMES.includes(game)) fail(404, "Unknown game.");
  return game;
}

async function manualView(game) {
  const teamIds = await teamIdsOrAll(await getKV(`teams:${game}`, null));
  const rows = await query("SELECT team_id, round, points FROM scores WHERE game = $1 ORDER BY round", [game]);
  const rounds = [];
  for (const r of rows) {
    let round = rounds.find((x) => x.round === r.round);
    if (!round) rounds.push((round = { round: r.round, marks: {} }));
    round.marks[r.team_id] = r.points;
  }
  return { game, teamIds, rounds };
}

/* ---------- route table ---------- */

const routes = {
  async "POST login"(body) {
    const token = login(body.password ?? "");
    if (!token) fail(401, "Wrong password.");
    return { token };
  },

  async "GET me"(_b, _p, req) {
    return { admin: isAdmin(req) };
  },

  // Teams
  async "GET teams"() {
    return getTeams();
  },
  async "POST teams"(body) {
    const teams = await getTeams();
    if (teams.length >= 30) fail(400, "You can have at most 30 teams.");
    const color = PALETTE.find((c) => !teams.some((t) => t.color === c)) || PALETTE[teams.length % PALETTE.length];
    const team = { id: id(), name: text(body.name, "Team name", 30), color };
    await query("INSERT INTO teams (id, name, color) VALUES ($1, $2, $3)", [team.id, team.name, team.color]);
    return team;
  },
  async "PATCH teams/:id"(body, p) {
    const name = text(body.name, "Team name", 30);
    const rows = await query("UPDATE teams SET name = $1 WHERE id = $2 RETURNING id, name, color", [name, p.id]);
    if (!rows.length) fail(404, "Team not found.");
    return rows[0];
  },
  async "DELETE teams/:id"(_b, p) {
    await query("DELETE FROM scores WHERE team_id = $1", [p.id]);
    await query("DELETE FROM teams WHERE id = $1", [p.id]);
    for (const game of MANUAL_GAMES) {
      const ids = await getKV(`teams:${game}`, null);
      if (Array.isArray(ids)) await setKV(`teams:${game}`, ids.filter((x) => x !== p.id));
    }
    const s = await getKV("guess", null);
    if (s && s.teamIds.includes(p.id)) await delKV("guess"); // its turn order no longer works
    return { ok: true };
  },

  // Settings
  async "GET settings"() {
    return getSettings();
  },
  async "PUT settings"(body) {
    const s = {
      grid: int(body.grid, 2, 6, "Grid size"),
      maxPoints: int(body.maxPoints, 1, 10000, "Starting points"),
      perCube: int(body.perCube, 0, 10000, "Points lost per cube"),
      minPoints: int(body.minPoints, 0, 10000, "Minimum points"),
    };
    if (s.minPoints > s.maxPoints) fail(400, "Minimum points can't be more than the starting points.");
    await setKV("settings", s);
    return s;
  },

  // People (photos + names). Names are only sent to the admin.
  async "GET people"() {
    const rows = await query("SELECT id, name, used FROM people ORDER BY created_at DESC, id");
    return rows.map((r) => ({ ...r, photo: `/api/photo/${r.id}` }));
  },
  async "POST people"(body) {
    const name = text(body.name, "Name", 80);
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ""));
    if (!m) fail(400, "Photo must be a JPEG, PNG or WebP image.");
    if (m[2].length * 0.75 > MAX_IMAGE_BYTES) fail(413, "Photo is too large (max 3 MB).");
    const person = { id: id(), name, used: false };
    await query("INSERT INTO people (id, name, mime, image) VALUES ($1, $2, $3, $4)", [person.id, name, m[1], m[2]]);
    return { ...person, photo: `/api/photo/${person.id}` };
  },
  async "PATCH people/:id"(body, p) {
    const sets = [];
    const params = [p.id];
    if (body.name !== undefined) { params.push(text(body.name, "Name", 80)); sets.push(`name = $${params.length}`); }
    if (body.used !== undefined) { params.push(Boolean(body.used)); sets.push(`used = $${params.length}`); }
    if (!sets.length) fail(400, "Nothing to change.");
    const rows = await query(`UPDATE people SET ${sets.join(", ")} WHERE id = $1 RETURNING id, name, used`, params);
    if (!rows.length) fail(404, "Photo not found.");
    return { ...rows[0], photo: `/api/photo/${rows[0].id}` };
  },
  async "DELETE people/:id"(_b, p) {
    await query("DELETE FROM people WHERE id = $1", [p.id]);
    return { ok: true };
  },

  // Formation Making & Cup Game
  async "GET manual/:game"(_b, p) {
    return manualView(manualGame(p.game));
  },
  async "PUT manual/:game/teams"(body, p) {
    const game = manualGame(p.game);
    const ids = await teamIdsOrAll(body.teamIds);
    await setKV(`teams:${game}`, ids);
    return manualView(game);
  },
  async "PUT manual/:game/round/:round"(body, p) {
    const game = manualGame(p.game);
    const round = int(p.round, 1, 1000, "Round");
    const teams = (await getTeams()).map((t) => t.id);
    const marks = Object.entries(body.marks || {})
      .filter(([teamId, v]) => teams.includes(teamId) && v !== null && v !== "")
      .map(([teamId, v]) => [teamId, int(v, -10000, 10000, "Marks")]);
    await query("DELETE FROM scores WHERE game = $1 AND round = $2", [game, round]);
    for (const [teamId, points] of marks) {
      await query("INSERT INTO scores (id, team_id, game, round, points) VALUES ($1, $2, $3, $4, $5)",
        [id(), teamId, game, round, points]);
    }
    return manualView(game);
  },
  async "DELETE manual/:game/round/:round"(_b, p) {
    const game = manualGame(p.game);
    await query("DELETE FROM scores WHERE game = $1 AND round = $2", [game, int(p.round, 1, 1000, "Round")]);
    return manualView(game);
  },

  // Leaderboard (public)
  async "GET leaderboard"() {
    const teams = await getTeams();
    const sums = await query("SELECT team_id, game, SUM(points)::int AS points FROM scores GROUP BY team_id, game");
    const guessIds = (await getKV("guess", null))?.teamIds || [];
    const played = {};
    for (const game of MANUAL_GAMES) played[game] = await teamIdsOrAll(await getKV(`teams:${game}`, null));
    const rows = teams.map((t) => {
      const games = { guess: 0, formation: 0, cup: 0 };
      for (const s of sums) if (s.team_id === t.id) games[s.game] = s.points;
      return { ...t, games, total: games.guess + games.formation + games.cup };
    });
    rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    rows.forEach((r, i) => { r.rank = i > 0 && r.total === rows[i - 1].total ? rows[i - 1].rank : i + 1; });
    return { teams: rows, guessTeamIds: guessIds, played };
  },

  // Reset parts of the event
  async "POST reset"(body) {
    if (body.teams) {
      await query("DELETE FROM teams");
      await query("DELETE FROM scores");
      for (const game of MANUAL_GAMES) await delKV(`teams:${game}`);
      await delKV("guess");
    }
    if (body.scores) await query("DELETE FROM scores");
    if (body.session || body.scores) await delKV("guess");
    if (body.used) await query("UPDATE people SET used = false");
    return { ok: true };
  },

  ...guessRoutes,
};

// Routes anyone can call; everything else needs the admin token.
const PUBLIC = new Set(["POST login", "GET me", "GET teams", "GET settings", "GET leaderboard"]);

const compiled = Object.entries(routes).map(([key, fn]) => {
  const [method, pattern] = key.split(" ");
  const names = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, n) => (names.push(n), "([^/]+)")) + "$");
  return { key, method, re, names, fn };
});

/* ---------- photos: served as images, cached forever (ids never change) ---------- */

async function servePhoto(res, personId) {
  const [p] = await query("SELECT mime, image FROM people WHERE id = $1", [personId]);
  if (!p) {
    res.statusCode = 404;
    res.end("Not found");
    return;
  }
  const buf = Buffer.from(p.image, "base64");
  res.statusCode = 200;
  res.setHeader("Content-Type", p.mime);
  res.setHeader("Content-Length", buf.length);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.end(buf);
}

async function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "DELETE") return {};
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 5 * 1024 * 1024) fail(413, "Request is too large.");
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    fail(400, "Invalid JSON.");
  }
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

/** Node-style handler: (req, res). `path` is the part after /api/. */
export async function handle(req, res, path) {
  try {
    path = String(path || "").replace(/^\/+|\/+$/g, "");
    const photo = /^photo\/([\w-]+)$/.exec(path);
    if (photo && req.method === "GET") return await servePhoto(res, photo[1]);

    for (const r of compiled) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(path);
      if (!m) continue;
      if (!PUBLIC.has(r.key) && !isAdmin(req)) fail(401, "Admin login required.");
      const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
      const body = await readBody(req);
      return send(res, 200, await r.fn(body, params, req));
    }
    fail(404, "Not found.");
  } catch (e) {
    if (!(e instanceof HttpError) && !e.status) console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : "Something went wrong on the server." });
  }
}
