import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

import { adminApi } from "@/src/adminApi";
import { AdminBarChart, KpiCard } from "@/src/components/admin/AdminCharts";
import { Badge, Chip, ErrorBox, Loading, T, space } from "@/src/components/ui";
import { inr } from "@/src/i18n";

const RANGES = ["daily", "weekly", "monthly", "yearly"] as const;

export function OverviewSection({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>("monthly");
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      setData(await adminApi(`/admin/super/overview?range=${range}`));
    } catch (e: any) {
      setErr(e.message);
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (!data) return <Loading />;

  const k = data.kpis || {};
  const series: any[] = data.series || [];

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.sm }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
          {RANGES.map((r) => (
            <Chip key={r} label={r[0].toUpperCase() + r.slice(1)} active={range === r} onPress={() => setRange(r)} />
          ))}
        </View>
        <View style={{ flexDirection: "row", gap: space.xs }}>
          <Badge label={`Server: ${k.server_health || "healthy"}`} tone={k.server_health === "healthy" ? "success" : "error"} />
          <Badge label={`DB: ${k.db_health || "connected"}`} tone={k.db_health === "connected" ? "success" : "error"} />
        </View>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <KpiCard label="Total Registered Users" value={k.total_users ?? 0} sub={`${k.total_passengers ?? 0} passengers`} accent="#0B1D33" onPress={() => onNavigate("users")} />
        <KpiCard label="Registered Drivers" value={k.total_drivers ?? 0} sub={`${k.verified_drivers ?? 0} verified`} accent="#129A63" onPress={() => onNavigate("drivers")} />
        <KpiCard label="Pending Verifications" value={k.pending_driver_verifications ?? 0} sub="Manual review queue" accent="#E8A317" onPress={() => onNavigate("drivers")} />
        <KpiCard label="Today's Bookings" value={k.todays_bookings ?? 0} sub={`${k.active_rides ?? 0} active rides`} accent="#129A63" onPress={() => onNavigate("bookings")} />
        <KpiCard label="Completed Rides" value={k.completed_rides ?? 0} sub={`${k.cancelled_rides ?? 0} cancelled`} accent="#0B1D33" onPress={() => onNavigate("bookings")} />
        <KpiCard label="Platform Revenue" value={inr(k.platform_revenue ?? 0)} sub={`Gross ${inr(k.gross_volume ?? 0)}`} accent="#129A63" onPress={() => onNavigate("finance")} />
        <KpiCard label="Driver Earnings" value={inr(k.driver_earnings ?? 0)} sub={`${range} period`} accent="#0B1D33" onPress={() => onNavigate("finance")} />
        <KpiCard label="Open Complaints" value={k.customer_complaints ?? 0} sub={`${k.open_sos_alerts ?? 0} open SOS`} accent={k.open_sos_alerts ? "#DC2626" : "#E8A317"} onPress={() => onNavigate("tickets")} />
        <KpiCard label="Active Cities & Taluks" value={k.active_cities_taluks ?? 0} sub="India LGD network" accent="#129A63" onPress={() => onNavigate("regions")} />
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
        <View style={{ flex: 1, minWidth: 300 }}>
          <AdminBarChart
            title="Bookings Trend"
            subtitle={`Confirmed bookings (${range})`}
            data={series.map((s) => ({ label: s.label, value: s.bookings }))}
            color="#0B1D33"
          />
        </View>
        <View style={{ flex: 1, minWidth: 300 }}>
          <AdminBarChart
            title="Platform Revenue Trend"
            subtitle={`Estimated platform commission (${range})`}
            data={series.map((s) => ({ label: s.label, value: s.revenue }))}
            color="#129A63"
            valuePrefix="₹"
          />
        </View>
      </View>

      <T size={11} color="#64748B">All metrics are queried live from MongoDB. Tap any KPI card to drill into its operational module.</T>
    </View>
  );
}
