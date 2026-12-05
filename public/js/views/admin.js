// Admin: upload photos with names, Guess Game settings, and resetting the event.

import { api } from "../api.js";
import { backLink, busy, esc, loading, toast } from "../ui.js";

const TABS = { photos: "Photos", settings: "Settings", reset: "Reset" };

export default async function admin(el, ctx) {
  const tab = TABS[ctx.parts[0]] ? ctx.parts[0] : "photos";
  el.innerHTML = `
    ${backLink()}
    <div class="page-head"><h1>Admin</h1></div>
    <nav class="tabs">
      ${Object.entries(TABS).map(([k, label]) => `<a href="#/admin/${k}" class="${k === tab ? "active" : ""}">${label}</a>`).join("")}
    </nav>
    <div id="tab"></div>`;
  const box = el.querySelector("#tab");
  if (tab === "photos") return photos(box);
  if (tab === "settings") return settings(box);
  return reset(box);
}

/* ---------- photos ---------- */

// Shrink photos in the browser before upload: faster to load during the game.
async function shrink(file, max = 900) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const nameFromFile = (file) =>
  file.name.replace(/\.[^.]+$/, "").replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

async function photos(box) {
  loading(box);
  let people = await api("people");
  let staged = []; // { name, image }

  function render() {
    const unused = people.filter((p) => !p.used).length;
    box.innerHTML = `
      <section class="panel">
        <h2>Add photos</h2>
        <label class="drop" id="drop">
          <input type="file" accept="image/*" multiple id="file" />
          <span style="font-size:2rem">📷</span>
          <b>Choose photos</b>
          <span class="muted small">or drag them here. You can pick many at once. Each file name becomes the person's name, and you can edit it.</span>
        </label>
        ${staged.length ? `
          <h2 style="margin-top:18px">Ready to upload (${staged.length})</h2>
          <div class="photo-grid" id="staged">
            ${staged.map((s, i) => `
              <div class="photo-card">
                <img src="${s.image}" alt="" />
                <div class="body">
                  <input class="input" data-i="${i}" value="${esc(s.name)}" maxlength="80" placeholder="Person's name" aria-label="Name" />
                  <div class="foot"><span></span><button class="icon-btn" type="button" data-remove="${i}" aria-label="Remove">✕</button></div>
                </div>
              </div>`).join("")}
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn btn-primary" id="upload">Upload ${staged.length} photo${staged.length === 1 ? "" : "s"}</button>
            <button class="btn btn-ghost" id="clear">Cancel</button>
            <span class="muted small" id="progress"></span>
          </div>` : ""}
      </section>

      <section class="panel">
        <h2>${people.length} photo${people.length === 1 ? "" : "s"} · ${unused} unused</h2>
        <p class="muted small" style="margin-top:-6px">A photo becomes “used” once it's revealed in the Guess Game, so nobody repeats. Tap the label to change it.</p>
        ${people.length ? `
          <div class="photo-grid" id="people">
            ${people.map((p) => `
              <div class="photo-card${p.used ? " used" : ""}" data-id="${esc(p.id)}">
                <img src="${esc(p.photo)}" alt="" loading="lazy" />
                <div class="body">
                  <input class="input" value="${esc(p.name)}" maxlength="80" aria-label="Name" />
                  <div class="foot">
                    <button class="status${p.used ? " used" : ""}" type="button" data-toggle>${p.used ? "Used" : "Unused"}</button>
                    <button class="icon-btn" type="button" data-delete aria-label="Delete ${esc(p.name)}">✕</button>
                  </div>
                </div>
              </div>`).join("")}
          </div>` : `<p class="empty">No photos yet.</p>`}
      </section>`;
    wire();
  }

  async function addFiles(files) {
    const list = [...files].filter((f) => f.type.startsWith("image/"));
    for (const f of list) {
      try {
        staged.push({ name: nameFromFile(f), image: await shrink(f) });
      } catch {
        toast(`Couldn't read “${f.name}”. Try a JPEG or PNG.`);
      }
    }
    render();
  }

  function wire() {
    const drop = box.querySelector("#drop");
    box.querySelector("#file").addEventListener("change", (e) => addFiles(e.target.files));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      addFiles(e.dataTransfer.files);
    });

    box.querySelectorAll("#staged input").forEach((i) => {
      i.addEventListener("input", () => { staged[i.dataset.i].name = i.value; });
    });
    box.querySelectorAll("[data-remove]").forEach((b) => {
      b.onclick = () => { staged.splice(Number(b.dataset.remove), 1); render(); };
    });
    box.querySelector("#clear")?.addEventListener("click", () => { staged = []; render(); });
    box.querySelector("#upload")?.addEventListener("click", (e) => {
      const missing = staged.findIndex((s) => !s.name.trim());
      if (missing >= 0) {
        toast("Every photo needs a name.");
        box.querySelector(`#staged input[data-i="${missing}"]`)?.focus();
        return;
      }
      busy(e.currentTarget, async () => {
        const progress = box.querySelector("#progress");
        const total = staged.length;
        while (staged.length) {
          progress.textContent = `Uploading ${total - staged.length + 1} of ${total}…`;
          const person = await api("people", { method: "POST", body: staged[0] });
          people.unshift(person);
          staged.shift();
        }
        toast(`${total} photo${total === 1 ? "" : "s"} uploaded.`, true);
        render();
      }).finally(() => { if (staged.length) render(); });
    });

    box.querySelectorAll("#people .photo-card").forEach((card) => {
      const person = people.find((p) => p.id === card.dataset.id);
      const input = card.querySelector("input");
      input.addEventListener("change", () =>
        busy(null, async () => {
          Object.assign(person, await api(`people/${person.id}`, { method: "PATCH", body: { name: input.value } }));
          toast("Name saved.", true);
        }).finally(() => { input.value = person.name; }));
      card.querySelector("[data-toggle]").onclick = (e) =>
        busy(e.currentTarget, async () => {
          Object.assign(person, await api(`people/${person.id}`, { method: "PATCH", body: { used: !person.used } }));
          render();
        });
      card.querySelector("[data-delete]").onclick = (e) => {
        if (!confirm(`Delete the photo of “${person.name}”?`)) return;
        busy(e.currentTarget, async () => {
          await api(`people/${person.id}`, { method: "DELETE" });
          people = people.filter((p) => p !== person);
          render();
        });
      };
    });
  }

  render();
}

/* ---------- settings ---------- */

async function settings(box) {
  loading(box);
  const s = await api("settings");
  box.innerHTML = `
    <form class="panel" id="settings">
      <h2>Guess Game settings</h2>
      <div class="form-grid">
        <div class="field">
          <label>Default number of cubes</label>
          <div class="seg">
            ${[3, 4, 5].map((n) => `<label><input type="radio" name="grid" value="${n}" ${n === s.grid ? "checked" : ""} /><span>${n}×${n} · ${n * n}</span></label>`).join("")}
          </div>
          <span class="hint">Can also be changed when starting each game.</span>
        </div>
        <div class="field">
          <label for="max">Starting points</label>
          <input class="input" id="max" name="maxPoints" type="number" min="1" step="1" value="${s.maxPoints}" required />
        </div>
        <div class="field">
          <label for="per">Points lost per cube (after the free first cube)</label>
          <input class="input" id="per" name="perCube" type="number" min="0" step="1" value="${s.perCube}" required />
        </div>
        <div class="field">
          <label for="min">Minimum points for a correct answer</label>
          <input class="input" id="min" name="minPoints" type="number" min="0" step="1" value="${s.minPoints}" required />
        </div>
      </div>
      <p class="example" id="example"></p>
      <div class="row" style="margin-top:14px"><button class="btn btn-primary" type="submit">Save settings</button></div>
      <p class="muted small">Changes apply to the next Guess Game you start.</p>
    </form>`;

  const form = box.querySelector("#settings");
  const values = () => ({
    grid: Number(form.querySelector('input[name="grid"]:checked').value),
    maxPoints: Number(form.maxPoints.value),
    perCube: Number(form.perCube.value),
    minPoints: Number(form.minPoints.value),
  });
  const example = () => {
    const v = values();
    const at = (n) => (n <= 1 ? v.maxPoints : Math.max(v.minPoints, v.maxPoints - (n - 1) * v.perCube));
    box.querySelector("#example").textContent =
      `Correct answer after opening 0 cubes: ${at(0)} · 1 cube: ${at(1)} · 2 cubes: ${at(2)} · 4 cubes: ${at(4)} · all ${v.grid * v.grid}: ${at(v.grid * v.grid)} points. Wrong answer: 0.`;
  };
  form.addEventListener("input", example);
  form.addEventListener("change", example);
  example();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    busy(form.querySelector('button[type="submit"]'), async () => {
      await api("settings", { method: "PUT", body: values() });
      toast("Settings saved.", true);
    });
  });
}

/* ---------- reset ---------- */

function reset(box) {
  const actions = [
    { key: "scores", label: "Clear all scores", about: "Removes every point in all three games and stops any running Guess Game. Teams and photos stay.",
      confirm: "Clear ALL scores in all three games? This can't be undone." },
    { key: "used", label: "Mark all photos unused", about: "Lets every photo come up again in the Guess Game.",
      confirm: "Mark every photo as unused?" },
    { key: "teams", label: "Delete all teams", about: "Removes every team and all their scores. Photos stay.",
      confirm: "Delete ALL teams and their scores? This can't be undone." },
  ];
  box.innerHTML = `
    <section class="panel">
      <h2>Reset</h2>
      <div class="danger-list">
        ${actions.map((a) => `
          <div class="danger-item">
            <div><b>${a.label}</b><p>${a.about}</p></div>
            <button class="btn btn-danger" data-key="${a.key}">${a.label}</button>
          </div>`).join("")}
      </div>
    </section>`;
  box.querySelectorAll("[data-key]").forEach((b) => {
    const a = actions.find((x) => x.key === b.dataset.key);
    b.onclick = () => {
      if (!confirm(a.confirm)) return;
      busy(b, async () => {
        await api("reset", { method: "POST", body: { [a.key]: true } });
        toast("Done.", true);
      });
    };
  });
}
