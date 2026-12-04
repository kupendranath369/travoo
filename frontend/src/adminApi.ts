import { API_BASE } from "@/src/api";
import { storage } from "@/src/utils/storage";

// Admin portal session: an opaque server-side session token (never a password), kept in the
// secure keychain only when "Remember me" is chosen; otherwise it lives in memory for this visit.
const KEY = "travoo_admin_session";
let token: string | null = null;
let loaded = false;

export async function loadAdminToken(): Promise<string | null> {
  if (!loaded) {
    token = ((await storage.secureGet(KEY, "")) as string) || token;
    loaded = true;
  }
  return token;
}

export async function setAdminToken(t: string | null, remember = false) {
  token = t;
  loaded = true;
  if (t && remember) await storage.secureSet(KEY, t);
  else await storage.secureRemove(KEY);
}

export const getAdminToken = () => token;
export const adminFileUrl = (fid: string) => `${API_BASE}/files/${encodeURIComponent(fid)}?token=${encodeURIComponent(token ?? "")}`;

/** Request a short-lived (5 min) HMAC-signed private document viewing link. */
export async function adminSignedFileUrl(fid: string): Promise<string> {
  const { sig } = await adminApi<{ sig: string; expires_in: number }>(`/files/${encodeURIComponent(fid)}/sign`, { method: "POST" });
  return `${API_BASE}/files/${encodeURIComponent(fid)}?sig=${encodeURIComponent(sig)}`;
}

/** Download a CSV report from an authenticated admin endpoint (web). */
export async function adminDownloadCsv(path: string, filename: string): Promise<string> {
  const t = await loadAdminToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  if (!res.ok) throw new Error("Failed to export CSV");
  const csvText = await res.text();
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
  return csvText;
}

export class AdminAuthError extends Error {}

export async function adminApi<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const t = await loadAdminToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(`${API_BASE}${path}`, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (data as any).detail;
    const msg = Array.isArray(d) ? `${d[0]?.loc?.slice(-1)[0] ?? ""}: ${d[0]?.msg}` : d;
    if (res.status === 401) {
      await setAdminToken(null);
      throw new AdminAuthError(msg || "Your admin session has ended. Please sign in again.");
    }
    throw new Error(msg || "Something went wrong");
  }
  return data as T;
}

export async function adminLogout() {
  try {
    await adminApi("/admin/auth/logout", { method: "POST" });
  } catch {
    // session may already be gone; local sign-out still happens
  }
  await setAdminToken(null);
}
