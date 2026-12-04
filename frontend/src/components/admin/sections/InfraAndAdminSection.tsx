import React, { useCallback, useEffect, useState } from "react";
import { Switch, View } from "react-native";

import { adminApi } from "@/src/adminApi";
import { KpiCard } from "@/src/components/admin/AdminCharts";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Empty, ErrorBox, Field, Loading, T, space } from "@/src/components/ui";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";

export function SystemHealthSection() {
  const { colors } = useTheme();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      setData(await adminApi("/admin/system/health"));
    } catch (e: any) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (!data) return <Loading />;

  const res = data.server?.resources || {};
  const db = data.database || {};
  const apiM = data.api_metrics || {};
  const cnt = apiM.counters || {};

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <T size={12} color={colors.muted}>Live telemetry checked at {data.checked_at}</T>
        <Btn small variant="outline" icon="refresh" label="Refresh Health" onPress={load} />
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <KpiCard label="Backend Server" value={(data.server?.status || "unknown").toUpperCase()} sub={`Uptime: ${Math.floor((data.server?.uptime_seconds || 0) / 60)} min`} accent="#129A63" />
        <KpiCard label="MongoDB Connectivity" value={(db.status || "unknown").toUpperCase()} sub={db.ping_ms != null ? `Ping: ${db.ping_ms} ms` : "Unreachable"} accent={db.status === "healthy" ? "#129A63" : "#DC2626"} />
        <KpiCard label="DB Storage Used" value={db.storage?.storage_mb != null ? `${db.storage.storage_mb} MB` : "Not Available"} sub={`${db.storage?.collections ?? 0} collections · ${db.storage?.objects ?? 0} docs`} accent="#0B1D33" />
        <KpiCard label="API Latency (Avg / P95)" value={apiM.latency?.avg_ms != null ? `${apiM.latency.avg_ms} / ${apiM.latency.p95_ms} ms` : "No samples"} sub={`${cnt.requests_total ?? 0} requests`} accent="#0B1D33" />
        <KpiCard label="Server CPU / RAM" value={res.available ? `${res.cpu_percent}% / ${res.memory_percent}%` : "Not Available"} sub={res.available ? `Process RSS ${res.process_rss_mb} MB` : res.python_version} accent="#E8A317" />
        <KpiCard label="Failed API (5xx) / Auth" value={`${cnt.api_5xx ?? 0} / ${cnt.auth_errors ?? 0}`} sub={`Bookings: ${cnt.booking_failures ?? 0} · Crashes(24h): ${cnt.crashes_24h ?? 0}`} accent={(cnt.api_5xx ?? 0) > 0 ? "#DC2626" : "#129A63"} />
      </View>

      <Card style={{ gap: space.xs, backgroundColor: "#FFFFFF" }}>
        <T weight="800" size={15}>File Storage &amp; Database Backups</T>
        <T size={13}>File Storage: <T weight="700">{data.file_storage?.mode}</T> ({data.file_storage?.status})</T>
        <T size={13}>Latest Backup: <T weight="700">{data.backups?.latest?.status || "Not Configured"}</T> {data.backups?.latest?.completed_at ? `· ${data.backups.latest.completed_at}` : `· ${data.backups?.latest?.note || ""}`}</T>
      </Card>

      <Card style={{ gap: space.sm, backgroundColor: "#FFFFFF" }}>
        <T weight="800" size={15}>External Monitoring &amp; Service Integrations</T>
        {(data.integrations || []).map((it: any) => (
          <View key={it.name} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1, paddingRight: space.sm }}>
              <T weight="700" size={13}>{it.name}</T>
              <T size={11} color={colors.muted}>{it.detail}</T>
            </View>
            <Badge label={it.status} tone={it.status === "Configured" ? "success" : "muted"} />
          </View>
        ))}
      </Card>
    </View>
  );
}

export function RemoteConfigSection() {
  const { colors } = useTheme();
  const toast = useToast();
  const [cfg, setCfg] = useState<any>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setErr("");
    try {
      setCfg(await adminApi("/admin/remote-config"));
    } catch (e: any) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      setCfg(await adminApi("/admin/remote-config", { method: "PUT", body: cfg }));
      toast("Remote app configuration published live");
    } catch (e: any) {
      toast(e.message, "error");
    }
    setSaving(false);
  };

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (!cfg) return <Loading />;

  const rowSwitch = (label: string, val: boolean, onChange: (v: boolean) => void) => (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 4 }}>
      <T weight="600" size={13}>{label}</T>
      <Switch value={!!val} onValueChange={onChange} trackColor={{ true: "#129A63" }} />
    </View>
  );

  return (
    <View style={{ gap: space.md }}>
      <Card style={{ gap: space.sm, backgroundColor: "#FFFFFF" }}>
        <T weight="800" size={15}>Maintenance &amp; App Release Controls</T>
        {rowSwitch("Maintenance Mode (existing bookings remain accessible)", cfg.maintenance_mode, (v) => setCfg({ ...cfg, maintenance_mode: v }))}
        <Field label="Maintenance Banner Message" value={cfg.maintenance_message || ""} onChangeText={(v) => setCfg({ ...cfg, maintenance_message: v })} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          <View style={{ width: 170 }}><Field label="Platform Commission (%)" keyboardType="numeric" value={String(cfg.platform_commission_pct ?? 10)} onChangeText={(v) => setCfg({ ...cfg, platform_commission_pct: Number(v) || 0 })} /></View>
          <View style={{ width: 170 }}><Field label="Min Android Version" value={cfg.min_supported_version_android || "1.0.0"} onChangeText={(v) => setCfg({ ...cfg, min_supported_version_android: v })} /></View>
          <View style={{ width: 170 }}><Field label="Min iOS Version" value={cfg.min_supported_version_ios || "1.0.0"} onChangeText={(v) => setCfg({ ...cfg, min_supported_version_ios: v })} /></View>
        </View>
        <Field label="App Update Announcement" placeholder="New version available on Google Play Store..." value={cfg.update_announcement || ""} onChangeText={(v) => setCfg({ ...cfg, update_announcement: v })} />
      </Card>

      <Card style={{ gap: space.xs, backgroundColor: "#FFFFFF" }}>
        <T weight="800" size={15}>Service Activation &amp; Registration</T>
        {Object.entries(cfg.services || {}).map(([k, v]) => (
          <View key={k}>
            {rowSwitch(`Service: ${k.replace(/_/g, " ").toUpperCase()}`, Boolean(v), (nv) => setCfg({ ...cfg, services: { ...cfg.services, [k]: nv } }))}
          </View>
        ))}
        {rowSwitch("Allow New Passenger Registrations", cfg.registration?.allow_passenger_signup ?? true, (v) => setCfg({ ...cfg, registration: { ...cfg.registration, allow_passenger_signup: v } }))}
        {rowSwitch("Allow New Driver Registrations", cfg.registration?.allow_driver_signup ?? true, (v) => setCfg({ ...cfg, registration: { ...cfg.registration, allow_driver_signup: v } }))}
      </Card>

      <Btn icon="cloud-upload-outline" label="Publish Remote Configuration" loading={saving} onPress={save} />
    </View>
  );
}

const ROLE_OPTIONS = [
  ["super_admin", "Super Admin"],
  ["operations_manager", "Operations Manager"],
  ["driver_verification_officer", "Driver Verification Officer"],
  ["customer_support_officer", "Customer Support Officer"],
  ["finance_admin", "Finance Administrator"],
  ["technical_admin", "Technical Administrator"],
] as const;

export function StaffRolesSection() {
  const { colors } = useTheme();
  const toast = useToast();
  const [items, setItems] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<string>("operations_manager");

  const load = useCallback(async () => {
    setErr("");
    try {
      const r = await adminApi("/admin/staff");
      setItems(r.items || []);
    } catch (e: any) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const createStaff = async () => {
    if (!name.trim() || !email.trim() || password.length < 10) return toast("Enter name, email, and 10+ char strong password", "error");
    try {
      await adminApi("/admin/staff", { body: { name: name.trim(), email: email.trim().toLowerCase(), password, admin_role: role } });
      setName("");
      setEmail("");
      setPassword("");
      toast("Staff account created");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const toggleSuspend = async (u: any) => {
    try {
      await adminApi(`/admin/staff/${u.user_id}`, { method: "PUT", body: { suspended: !u.suspended } });
      toast(u.suspended ? "Staff reactivated" : "Staff suspended");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (items === null) return <Loading />;

  return (
    <View style={{ gap: space.md }}>
      <Card style={{ gap: space.sm, backgroundColor: "#FFFFFF" }}>
        <T weight="800" size={15}>Create Administrative Staff Account (Super Admin Only)</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          <View style={{ flex: 1, minWidth: 180 }}><Field label="Full Name" value={name} onChangeText={setName} /></View>
          <View style={{ flex: 1, minWidth: 200 }}><Field label="Work Email" autoCapitalize="none" value={email} onChangeText={setEmail} /></View>
          <View style={{ flex: 1, minWidth: 180 }}><Field label="Initial Password (10+ chars)" secureTextEntry value={password} onChangeText={setPassword} /></View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
          {ROLE_OPTIONS.map(([k, l]) => <Chip key={k} label={l} active={role === k} onPress={() => setRole(k)} />)}
        </View>
        <Btn small icon="person-add-outline" label="Create Staff Account" onPress={createStaff} />
      </Card>

      <View style={{ gap: space.sm }}>
        {items.map((u) => (
          <Card key={u.user_id} style={{ gap: 4, backgroundColor: "#FFFFFF" }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <View>
                <T weight="800">{u.name} · {u.email}</T>
                <T size={12} color={colors.muted}>Role: {u.role_label} · MFA: {u.mfa_enabled ? "Enabled" : "Off"}</T>
              </View>
              <View style={{ flexDirection: "row", gap: space.xs, alignItems: "center" }}>
                <Badge label={u.suspended ? "Suspended" : "Active"} tone={u.suspended ? "error" : "success"} />
                <Btn small variant="outline" label={u.suspended ? "Reactivate" : "Suspend"} onPress={() => toggleSuspend(u)} />
              </View>
            </View>
          </Card>
        ))}
      </View>
    </View>
  );
}

export function AuditLogsSection() {
  const { colors } = useTheme();
  const { fmtDate } = useI18n();
  const [items, setItems] = useState<any[] | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      const r = await adminApi("/admin/audit-log");
      setItems(Array.isArray(r) ? r : r.items || []);
    } catch (e: any) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (items === null) return <Loading />;
  if (!items.length) return <Empty icon="document-text-outline" title="No audit events recorded yet" />;

  return (
    <View style={{ gap: space.xs }}>
      {items.slice(0, 100).map((a: any, i: number) => (
        <Card key={`${a.at || i}-${i}`} style={{ gap: 2, backgroundColor: "#FFFFFF" }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <T weight="800" size={13}>{a.action}</T>
            <T size={11} color={colors.muted}>{a.at ? fmtDate(a.at) : ""}</T>
          </View>
          <T size={12} color={colors.muted}>Actor: {a.actor_id} · Target: {a.target_id || "—"}</T>
        </Card>
      ))}
    </View>
  );
}
