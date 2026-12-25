import { API_BASE } from "./config";

/** POSTs JSON without a session. Returns the API's message, or throws with its error text. */
export async function postJson(path: string, body: unknown): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Something went wrong. Please try again.");
  return json.message;
}

/** The token from an emailed link. It sits in the #fragment so it never reaches a server log. */
export function tokenFromLink(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
}
