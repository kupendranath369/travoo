const BACKEND = (process.env.EXPO_PUBLIC_BACKEND_URL || "http://127.0.0.1:8001").replace(/\/+$/, "");
const BASE = `${BACKEND}/api`;

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export const setApiToken = (t: string | null) => {
  token = t;
};
export const getApiToken = () => token;
export const API_BASE = BASE;
/** Public verified-driver badge photo (only served for approved drivers). */
export const publicPhoto = (uid: string) => `${BASE}/public/photo/${uid}`;
/** Private file URL (owner/admin only). Prefer signedFileUrl() for short-lived scoped access. */
export const fileUrl = (fid: string) => `${BASE}/files/${encodeURIComponent(fid)}?token=${encodeURIComponent(token ?? "")}`;
/** Request a short-lived (5 min) HMAC-signed file URL so the full session JWT is not placed in the URL. */
export async function signedFileUrl(fid: string): Promise<string> {
  const { sig } = await api<{ sig: string; expires_in: number }>(`/files/${encodeURIComponent(fid)}/sign`, { method: "POST" });
  return `${BASE}/files/${encodeURIComponent(fid)}?sig=${encodeURIComponent(sig)}`;
}
const isSafeImageUrl = (u: string) =>
  /^https:\/\//i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(u);
/** A user's own profile photo: uploaded file id (private, owner-only) or a safe HTTPS Google photo URL. */
export const pictureUrl = (picture?: string | null) =>
  !picture ? null : isSafeImageUrl(picture) ? picture : /^file_[a-zA-Z0-9_-]+$/.test(picture) ? fileUrl(picture) : null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

const REQUEST_TIMEOUT_MS = 20000;

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err: any) {
    if (err?.name === "AbortError") throw new Error("Request timed out. Please check your connection and try again.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized?.();
    const d = (data as any).detail;
    const msg = Array.isArray(d) ? `${d[0]?.loc?.slice(-1)[0] ?? ""}: ${d[0]?.msg}` : d;
    throw new Error(msg || "Something went wrong");
  }
  return data as T;
}

export type Loc = {
  loc_id: string;
  name: string;
  type: string;
  district?: string;
  state?: string;
  pin?: string | null;
  lat: number;
  lng: number;
  aliases?: string[];
  source?: string;
  sub_district?: string;
  address?: string;
  precision?: string;
};

export const locPayload = (l: Loc) => ({
  loc_id: l.loc_id,
  name: l.name,
  type: l.type,
  district: l.district ?? "",
  state: l.state ?? "",
  pin: l.pin ?? null,
  lat: l.lat,
  lng: l.lng,
});
