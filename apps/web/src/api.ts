import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import type { Session } from "@msf/shared";
declare const __API__: string;
let bearer = "";
export function forget() {
  bearer = "";
}
export async function request<T>(
  path: string,
  method = "GET",
  data?: unknown,
  key?: string,
  revision?: number,
): Promise<T> {
  const response = await fetch(__API__ + "/api/v1" + path, {
    method,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    headers: {
      ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
      ...(data ? { "Content-Type": "application/json" } : {}),
      ...(revision !== undefined ? { "X-Revision": String(revision) } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (response.status === 401 && bearer)
    window.dispatchEvent(new Event("signed-out"));
  const payload = await response.json();
  if (!response.ok) throw Error(payload.error?.code ?? "UNAVAILABLE");
  return payload.data;
}
export async function passkey(
  purpose: "login" | "register" | "spare",
  code?: string,
) {
  const { options, handle } = await request<{
    options:
      | PublicKeyCredentialCreationOptionsJSON
      | PublicKeyCredentialRequestOptionsJSON;
    handle: string;
  }>("/auth/options", "POST", { purpose, code });
  const credential =
    "rp" in options
      ? await startRegistration({ optionsJSON: options })
      : await startAuthentication({ optionsJSON: options });
  const result = await request<{ token?: string }>("/auth/verify", "POST", {
    purpose,
    handle,
    credential,
  });
  if (result.token) bearer = result.token;
  return request<Session>("/auth/session");
}
