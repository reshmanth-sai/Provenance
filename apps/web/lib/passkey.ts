// Loaded when a passkey is used, since most visitors never need it.
const webauthn = () => import("@simplewebauthn/browser");

type ApiFetch = (path: string, options?: RequestInit) => Promise<Response>;

export type SendError = Error & { status?: number; institutionStatus?: string };

/** Sends JSON (or a form) and returns the answer, or throws with the API's message. */
export async function send(apiFetch: ApiFetch, method: string, path: string, body?: unknown) {
  const form = body instanceof FormData;
  const res = await apiFetch(path, {
    method,
    ...(form ? { body } : body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => {
    throw new Error("The server could not be reached. Check your connection and try again.");
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error: SendError = new Error(json.error || "Something went wrong. Please try again.");
    throw Object.assign(error, { status: res.status, institutionStatus: json.institutionStatus });
  }
  return json;
}

function explain(error: unknown): Error {
  const { name } = error as Error;
  if (name === "NotAllowedError" || name === "AbortError") return new Error("Cancelled or timed out. Please try again.");
  if (name === "InvalidStateError") return new Error("This device already has a passkey for your account.");
  return new Error("This browser could not use a passkey. Try another browser or device.");
}

/** Creates a passkey. The first one comes with recovery codes. */
export async function createPasskey(apiFetch: ApiFetch, name: string): Promise<{ recoveryCodes?: string[] }> {
  const optionsJSON = await send(apiFetch, "POST", "/auth/passkeys/register/options");
  const response = await webauthn().then((w) => w.startRegistration({ optionsJSON })).catch((e) => Promise.reject(explain(e)));
  return send(apiFetch, "POST", "/auth/passkeys/register", { response, name });
}

export async function checkPasskey(apiFetch: ApiFetch): Promise<void> {
  const optionsJSON = await send(apiFetch, "POST", "/auth/passkeys/authenticate/options");
  const response = await webauthn().then((w) => w.startAuthentication({ optionsJSON })).catch((e) => Promise.reject(explain(e)));
  await send(apiFetch, "POST", "/auth/passkeys/authenticate", { response });
}

/** A starting name such as "Mac" that the user can recognise in the list. */
export function deviceName(): string {
  const ua = navigator.userAgent;
  return ["iPhone", "iPad", "Android", "Windows", "Mac", "Linux"].find((d) => ua.includes(d)) ?? "My device";
}
