import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

import { adminApi, adminSignedFileUrl } from "@/src/adminApi";
import { AdminProCard } from "@/src/components/localdriver/AdminProCard";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Empty, ErrorBox, Field, Loading, T, space, statusTone } from "@/src/components/ui";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";

export function UsersSection() {
  const { colors } = useTheme();
  const { fmtDate } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [sub, setSub] = useState<"users" | "deletions">("users");
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [dels, setDels] = useState<any[]>([]);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      if (sub === "users") {
        setData(await adminApi(`/admin/super/users?status=${status}&q=${encodeURIComponent(q)}&page=${page}&limit=20`));
      } else {
        const r = await adminApi("/admin/super/deletion-requests");
        setDels(r.items || []);
      }
    } catch (e: any) {
      setErr(e.message);
    }
  }, [sub, status, q, page]);

  useEffect(() => {
    load();
  }, [load]);

  const setStatusAction = async (uid: string, nextStatus: "active" | "suspended" | "blocked") => {
    try {
      await adminApi(`/admin/super/users/${uid}/status`, { body: { status: nextStatus, reason: `Updated by admin to ${nextStatus}` } });
      toast(`User marked ${nextStatus}`);
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const processDel = async (reqId: string, action: "approve" | "reject") => {
    try {
      await adminApi(`/admin/super/deletion-requests/${reqId}/process`, { body: { action, note: `Processed via Super Admin` } });
      toast(`Deletion request ${action}d`);
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", gap: space.xs }}>
        <Chip label="All Users" active={sub === "users"} onPress={() => setSub("users")} />
        <Chip label="Account Deletion Requests" active={sub === "deletions"} onPress={() => setSub("deletions")} />
      </View>

      {sub === "users" ? (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, alignItems: "flex-end" }}>
            <View style={{ flex: 1, minWidth: 220 }}>
              <Field label="Search users" placeholder="Name, mobile number, email or user ID..." value={q} onChangeText={(v) => { setPage(1); setQ(v); }} />
            </View>
            <Btn small label="Search" icon="search" onPress={load} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
            {(["all", "active", "suspended", "blocked", "reported"] as const).map((s) => (
              <Chip key={s} label={s[0].toUpperCase() + s.slice(1)} active={status === s} onPress={() => { setPage(1); setStatus(s); }} />
            ))}
          </View>
          {err ? <ErrorBox message={err} onRetry={load} /> : !data ? <Loading /> : !data.items?.length ? (
            <Empty icon="people-outline" title="No matching users" />
          ) : (
            <View style={{ gap: space.sm }}>
              <T size={12} color={colors.muted}>Showing {data.items.length} of {data.total} users (Page {page})</T>
              {data.items.map((u: any) => (
                <Card key={u.user_id} style={{ gap: space.xs, backgroundColor: "#FFFFFF" }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm }}>
                    <View style={{ flex: 1 }}>
                      <T weight="800">{u.name} <T size={12} color={colors.muted}>({u.user_id})</T></T>
                      <T size={12} color={colors.muted}>{u.email || "No email"} · {u.phone || "No mobile"} · Joined {u.created_at ? fmtDate(u.created_at) : "—"}</T>
                    </View>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      <Badge label={u.account_type || "passenger"} tone="info" />
                      {u.blocked ? <Badge label="Blocked" tone="error" /> : u.suspended ? <Badge label="Suspended" tone="warning" /> : <Badge label="Active" tone="success" />}
                    </View>
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs, marginTop: 4 }}>
                    <Btn small variant="outline" label="View Profile & History" onPress={() => router.push(`/admin/passenger/${u.user_id}`)} />
                    {u.suspended || u.blocked ? (
                      <Btn small label="Reactivate" onPress={() => setStatusAction(u.user_id, "active")} />
                    ) : (
                      <>
                        <Btn small variant="outline" label="Suspend" onPress={() => setStatusAction(u.user_id, "suspended")} />
                        <Btn small variant="danger" label="Block" onPress={() => setStatusAction(u.user_id, "blocked")} />
                      </>
                    )}
                  </View>
                </Card>
              ))}
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: space.sm }}>
                <Btn small variant="outline" label="Previous" disabled={page <= 1} onPress={() => setPage((p) => Math.max(1, p - 1))} />
                <Btn small variant="outline" label="Next" disabled={page * 20 >= data.total} onPress={() => setPage((p) => p + 1)} />
              </View>
            </View>
          )}
        </>
      ) : (
        err ? <ErrorBox message={err} onRetry={load} /> : !dels.length ? (
          <Empty icon="trash-outline" title="No pending account deletion requests" />
        ) : (
          <View style={{ gap: space.sm }}>
            {dels.map((d) => (
              <Card key={d.request_id} style={{ gap: space.xs, backgroundColor: "#FFFFFF" }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <T weight="800">{d.user_id}</T>
                  <Badge label={d.status || "pending"} tone={statusTone(d.status || "pending")} />
                </View>
                <T size={12} color={colors.muted}>{d.reason || "User requested account deletion"}</T>
                {d.status === "pending" ? (
                  <View style={{ flexDirection: "row", gap: space.xs }}>
                    <Btn small variant="danger" label="Approve & Anonymize" onPress={() => processDel(d.request_id, "approve")} />
                    <Btn small variant="outline" label="Reject" onPress={() => processDel(d.request_id, "reject")} />
                  </View>
                ) : null}
              </Card>
            ))}
          </View>
        )
      )}
    </View>
  );
}

export function DriversVerificationSection({ mode }: { mode: "drivers" | "pro" }) {
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState("under_review");
  const [showExpiry, setShowExpiry] = useState(false);
  const [rows, setRows] = useState<any[] | null>(null);
  const [expiring, setExpiring] = useState<any[]>([]);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      if (showExpiry) {
        const r = await adminApi("/admin/drivers/expiring?days=60");
        setExpiring(r.items || []);
      } else {
        const path = mode === "drivers" ? `/admin/drivers?status=${status}` : `/admin/pro-drivers?status=${status}`;
        const r = await adminApi(path);
        setRows(Array.isArray(r) ? r : r.items || []);
      }
    } catch (e: any) {
      setErr(e.message);
    }
  }, [mode, status, showExpiry]);

  useEffect(() => {
    load();
  }, [load]);

  const openSignedDoc = async (fid: string) => {
    try {
      const url = await adminSignedFileUrl(fid);
      if (typeof window !== "undefined") window.open(url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <Card style={{ backgroundColor: "#EDF9F3", borderColor: "#129A63" }}>
        <T size={12} weight="700" color="#0B1D33">
          Manual Verification Policy: All {mode === "drivers" ? "Offer a Ride" : "Local Driver (Rent a Driver / Book a Car)"} applications require human admin review. Documents are stored privately and opened via 5-minute signed viewing links.
        </T>
      </Card>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
        {(["under_review", "approved", "rejected", "resubmit"] as const).map((s) => (
          <Chip key={s} label={s.replace("_", " ").toUpperCase()} active={!showExpiry && status === s} onPress={() => { setShowExpiry(false); setStatus(s); }} />
        ))}
        <Chip label="Expiring Licences (60d)" icon="time-outline" active={showExpiry} onPress={() => setShowExpiry(true)} />
      </View>

      {err ? <ErrorBox message={err} onRetry={load} /> : showExpiry ? (
        !expiring.length ? <Empty icon="checkmark-circle-outline" title="No licences expiring within 60 days" /> : (
          <View style={{ gap: space.sm }}>
            {expiring.map((x, idx) => (
              <Card key={`${x.user_id}-${idx}`} style={{ gap: 4, backgroundColor: "#FFFFFF" }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <T weight="800">{x.name} ({x.workflow})</T>
                  <Badge label={x.expired ? "EXPIRED" : `${x.days_remaining}d left`} tone={x.expired ? "error" : "warning"} />
                </View>
                <T size={12} color={colors.muted}>DL: {x.licence_no} · Expiry: {x.licence_expiry}</T>
              </Card>
            ))}
          </View>
        )
      ) : rows === null ? <Loading /> : !rows.length ? (
        <Empty icon="shield-checkmark-outline" title="No applications in this queue" />
      ) : (
        <View style={{ gap: space.sm }}>
          {rows.map((item: any) =>
            mode === "pro" ? (
              <AdminProCard key={item.user_id} item={item} onReload={load} />
            ) : (
              <Card key={item.user_id} style={{ gap: space.xs, backgroundColor: "#FFFFFF" }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <View>
                    <T weight="800">{item.name}</T>
                    <T size={12} color={colors.muted}>{item.email || item.phone} · DL: {item.docs?.licence_no || "—"} · Exp: {item.docs?.licence_expiry || "—"}</T>
                  </View>
                  <Badge label={item.driver_status} tone={statusTone(item.driver_status)} />
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
                  <Btn small label="Review Application" onPress={() => router.push(`/admin/driver/${item.user_id}`)} />
                  {(item.files || []).slice(0, 3).map((f: any) => (
                    <Btn key={f.file_id} small variant="outline" icon="document-outline" label={`View ${f.kind}`} onPress={() => openSignedDoc(f.file_id)} />
                  ))}
                </View>
              </Card>
            ),
          )}
        </View>
      )}
    </View>
  );
}
