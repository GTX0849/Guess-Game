// Talks to the backend (/api/...). The admin token from login is kept in localStorage.

const TOKEN_KEY = "cucs.adminToken";

export const auth = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  get isAdmin() {
    return Boolean(this.token);
  },
  set(token) {
    localStorage.setItem(TOKEN_KEY, token);
    window.dispatchEvent(new Event("auth-change"));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    window.dispatchEvent(new Event("auth-change"));
  },
};

export async function api(path, { method = "GET", body } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("Can't reach the server. Check your internet connection.");
  }
  let data = {};
  try {
    data = await res.json();
  } catch { /* empty or non-JSON reply */ }

  if (res.status === 401 && path !== "login") {
    auth.clear();
    const here = location.hash.slice(1) || "/";
    location.hash = `#/login?next=${encodeURIComponent(here)}`;
    throw new Error("Please log in as admin.");
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}
