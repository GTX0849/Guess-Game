// Vercel serverless function. vercel.json sends every /api/* request here.
import { handle } from "../lib/api.js";

export default function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.searchParams.get("path") ?? url.pathname.replace(/^\/api\/?/, "");
  return handle(req, res, path);
}
