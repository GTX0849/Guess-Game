// Small shared helpers for building screens.

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Escape text before putting it into HTML. Use for every name typed by a user. */
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

let toastTimer;
export function toast(message, ok = false) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast" + (ok ? " ok" : "");
  t.setAttribute("role", ok ? "status" : "alert");
  t.textContent = message;
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), ok ? 2500 : 5000);
}

export const loading = (el) => {
  el.innerHTML = `<div class="loading"><div class="spinner" aria-label="Loading"></div></div>`;
};

export function backLink(href = "#/", label = "Home") {
  return `<a class="back" href="${href}">← ${esc(label)}</a>`;
}

/** Disable a button while an async action runs; show errors as a toast. */
export async function busy(button, fn) {
  if (button) button.disabled = true;
  try {
    return await fn();
  } catch (e) {
    toast(e.message);
  } finally {
    if (button) button.disabled = false;
  }
}

export const teamStyle = (team) => `--team:${esc(team?.color || "#888")}`;
