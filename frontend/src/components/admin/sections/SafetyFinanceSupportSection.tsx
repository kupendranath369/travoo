import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

import { adminApi, adminDownloadCsv } from "@/src/adminApi";
import { AdminBarChart, KpiCard } from "@/src/components/admin/AdminCharts";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Empty, ErrorBox, Field, Loading, T, space, statusTone } from "@/src/components/ui";
import { inr, useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";

export function SafetySection() {
  const { colors } = useTheme();
  const { fmtDate } = useI18n();
  const toast = useToast();
  const [live, setLive] = useState<any>(null);
  const [sos, setSos] = useState<any[]>([]);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      const [l, s] = await Promise.all([adminApi("/admin/safety/live-trips"), adminApi("/admin/safety/sos")]);
      setLive(l);
      setSos(s.items || []);
    } catch (e: any) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateIncident = async (id: string, status: "escalated" | "resolved") => {
    try {
      await adminApi(`/admin/safety/sos/${id}/escalate`, { body: { status, note: `Marked ${status} from Super Admin Safety Desk` } });
      toast(`Incident ${status}`);
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (!live) return <Loading />;

  return (
    <View style={{ gap: space.md }}>
      <Card style={{ backgroundColor: "#FEF3C7", borderColor: "#E8A317" }}>
        <T size={12} weight="700" color="#0B1D33">{live.tracking_policy}</T>
      </Card>

      <T weight="800" size={16}>SOS Alerts &amp; Safety Reports ({sos.length})</T>
      {!sos.length ? <Empty icon="shield-checkmark-outline" title="No open SOS or safety incidents" /> : sos.map((inc) => (
        <Card key={inc.incident_id} style={{ gap: space.xs, backgroundColor: "#FFFFFF", borderLeftWidth: 4, borderLeftColor: inc.status === "resolved" ? "#129A63" : "#DC2626" }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <T weight="800">{inc.incident_id} · {(inc.category || "sos").toUpperCase()}</T>
            <Badge label={inc.status} tone={inc.status === "resolved" ? "success" : "error"} />
          </View>
          <T size={13}>{inc.description}</T>
          <T size={11} color={colors.muted}>Booking: {inc.booking_id || inc.trip_id || "—"} · {inc.created_at ? fmtDate(inc.created_at) : ""}</T>
          {inc.status !== "resolved" ? (
            <View style={{ flexDirection: "row", gap: space.xs, marginTop: 4 }}>
              <Btn small variant="danger" label="Escalate Emergency" onPress={() => updateIncident(inc.incident_id, "escalated")} />
              <Btn small label="Mark Resolved" onPress={() => updateIncident(inc.incident_id, "resolved")} />
            </View>
          ) : null}
        </Card>
      ))}

      <T weight="800" size={16}>Authorized Active Live Trips</T>
      {!(live.active_carpool?.length || live.active_hire?.length) ? (
        <Empty icon="navigate-outline" title="No active trips currently in progress" />
      ) : (
        <View style={{ gap: space.sm }}>
          {(live.active_carpool || []).map((t: any) => (
            <Card key={t.trip_id} style={{ gap: 4, backgroundColor: "#FFFFFF" }}>
              <T weight="800">Carpool {t.trip_id}: {t.origin?.name} → {t.destination?.name}</T>
              <T size={12} color={colors.muted}>Driver: {t.driver_name || t.driver_id} · Status: {t.status}</T>
            </Card>
          ))}
          {(live.active_hire || []).map((h: any) => (
            <Card key={h.booking_id} style={{ gap: 4, backgroundColor: "#FFFFFF" }}>
              <T weight="800">Local Hire {h.booking_id}: {h.route}</T>
              <T size={12} color={colors.muted}>Driver: {h.driver_id} · Status: {h.status}</T>
            </Card>
          ))}
        </View>
      )}
    </View>
  );
}

export function FinanceSection() {
  const { colors } = useTheme();
  const toast = useToast();
  const [range, setRange] = useState<"daily" | "weekly" | "monthly" | "yearly">("monthly");
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [expTitle, setExpTitle] = useState("");
  const [expAmt, setExpAmt] = useState("");
  const [expCat, setExpCat] = useState("hosting");

  const load = useCallback(async () => {
    setErr("");
    try {
      setData(await adminApi(`/admin/finance/summary?range=${range}`));
    } catch (e: any) {
      setErr(e.message);
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  const addExpense = async () => {
    if (!expTitle.trim() || !(Number(expAmt) > 0)) return toast("Enter expense title and positive amount", "error");
    try {
      await adminApi("/admin/finance/expenses", { body: { title: expTitle.trim(), amount: Number(expAmt), category: expCat } });
      setExpTitle("");
      setExpAmt("");
      toast("Operating expense recorded");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const exportCsv = async () => {
    try {
      await adminDownloadCsv(`/admin/finance/export.csv?range=${range}`, `travoo-finance-${range}.csv`);
      toast("Finance CSV exported");
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (!data) return <Loading />;

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: space.sm }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
          {(["daily", "weekly", "monthly", "yearly"] as const).map((r) => (
            <Chip key={r} label={r[0].toUpperCase() + r.slice(1)} active={range === r} onPress={() => setRange(r)} />
          ))}
        </View>
        <Btn small icon="download-outline" label="Export CSV" onPress={exportCsv} />
      </View>

      <Card style={{ backgroundColor: "#F8FAFC" }}>
        <T size={12} color={colors.muted}>{data.note}</T>
      </Card>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <KpiCard label="Estimated Earnings (Pending)" value={inr(data.estimated_gross || 0)} accent="#64748B" />
        <KpiCard label="Confirmed Gross Volume" value={inr(data.confirmed_gross || 0)} accent="#0B1D33" />
        <KpiCard label="Actual Collected Payments" value={inr(data.collected_gross || 0)} accent="#129A63" />
        <KpiCard label={`Platform Commission (${data.commission_pct}%)`} value={inr(data.platform_commission || 0)} accent="#129A63" />
        <KpiCard label="Driver Earnings" value={inr(data.driver_earnings || 0)} accent="#0B1D33" />
        <KpiCard label="Operating Expenses" value={inr(data.operating_expenses_total || 0)} accent="#E8A317" />
        <KpiCard label="Outstanding Payments" value={inr(data.outstanding_payments || 0)} accent="#E8A317" />
        <KpiCard label="Estimated Net Profit / Loss" value={inr(data.net_profit_estimate || 0)} accent={(data.net_profit_estimate || 0) >= 0 ? "#129A63" : "#DC2626"} />
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
        <View style={{ flex: 1, minWidth: 280 }}>
          <AdminBarChart
            title="Service-wise Revenue"
            data={(data.by_service || []).map((s: any) => ({ label: s.service, value: s.gross }))}
            color="#0B1D33"
            valuePrefix="₹"
          />
        </View>
        <View style={{ flex: 1, minWidth: 280 }}>
          <AdminBarChart
            title="Top Cities by Revenue"
            data={(data.by_city || []).slice(0, 8).map((c: any) => ({ label: c.city, value: c.gross }))}
            color="#129A63"
            valuePrefix="₹"
          />
        </View>
      </View>

      <Card style={{ gap: space.sm, backgroundColor: "#FFFFFF" }}>
        <T weight="800" size={15}>Record Operating Expense</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          <View style={{ flex: 2, minWidth: 180 }}><Field label="Expense Title" placeholder="MongoDB Atlas / Cloud Server" value={expTitle} onChangeText={setExpTitle} /></View>
          <View style={{ flex: 1, minWidth: 120 }}><Field label="Amount (₹)" keyboardType="numeric" placeholder="2500" value={expAmt} onChangeText={setExpAmt} /></View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
          {["hosting", "maps_api", "sms_otp", "marketing", "staff", "support", "other"].map((c) => (
            <Chip key={c} label={c.replace("_", " ")} active={expCat === c} onPress={() => setExpCat(c)} />
          ))}
        </View>
        <Btn small icon="add" label="Add Expense" onPress={addExpense} />
      </Card>
    </View>
  );
}

const TICKET_CATS = ["all", "booking", "driver_complaint", "passenger_complaint", "fare_dispute", "cancellation", "payment", "technical", "safety"];

export function SupportTicketsSection() {
  const { colors } = useTheme();
  const { fmtDate } = useI18n();
  const toast = useToast();
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState("all");
  const [items, setItems] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setErr("");
    try {
      const r = await adminApi(`/admin/super/tickets?category=${cat}&status=${status}`);
      setItems(r.items || []);
    } catch (e: any) {
      setErr(e.message);
    }
  }, [cat, status]);

  useEffect(() => {
    load();
  }, [load]);

  const updateTicket = async (tid: string, patch: any) => {
    try {
      await adminApi(`/admin/super/tickets/${tid}/update`, { body: patch });
      setNoteMap((m) => ({ ...m, [tid]: "" }));
      toast("Ticket updated");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
        {TICKET_CATS.map((c) => <Chip key={c} label={c.replace("_", " ")} active={cat === c} onPress={() => setCat(c)} />)}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
        {["all", "open", "in_progress", "resolved", "closed"].map((s) => <Chip key={s} label={s.replace("_", " ")} active={status === s} onPress={() => setStatus(s)} />)}
      </View>

      {err ? <ErrorBox message={err} onRetry={load} /> : items === null ? <Loading /> : !items.length ? (
        <Empty icon="headset-outline" title="No support tickets in this view" />
      ) : (
        <View style={{ gap: space.sm }}>
          {items.map((t: any) => (
            <Card key={t.ticket_id} style={{ gap: space.xs, backgroundColor: "#FFFFFF" }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <T weight="800">{t.ticket_id} · {t.subject || t.category || "Support"}</T>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Badge label={t.priority || "medium"} tone={t.priority === "critical" || t.priority === "high" ? "error" : "info"} />
                  <Badge label={t.status || "open"} tone={statusTone(t.status || "open")} />
                </View>
              </View>
              <T size={13}>{t.message || t.description}</T>
              <T size={11} color={colors.muted}>User: {t.user_id} · Assigned: {t.assigned_to || "Unassigned"} · {t.created_at ? fmtDate(t.created_at) : ""}</T>
              <View style={{ flexDirection: "row", gap: space.xs, alignItems: "center" }}>
                <View style={{ flex: 1 }}>
                  <Field placeholder="Internal staff note or resolution..." value={noteMap[t.ticket_id] || ""} onChangeText={(v) => setNoteMap((m) => ({ ...m, [t.ticket_id]: v }))} />
                </View>
                <Btn small variant="outline" label="In Progress" onPress={() => updateTicket(t.ticket_id, { status: "in_progress", internal_note: noteMap[t.ticket_id] || undefined })} />
                <Btn small label="Resolve" onPress={() => updateTicket(t.ticket_id, { status: "resolved", resolution: noteMap[t.ticket_id] || "Resolved by support" })} />
              </View>
            </Card>
          ))}
        </View>
      )}
    </View>
  );
}
