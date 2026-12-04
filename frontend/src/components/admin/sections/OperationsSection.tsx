import React, { useCallback, useEffect, useState } from "react";
import { Switch, View } from "react-native";

import { adminApi } from "@/src/adminApi";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Empty, ErrorBox, Field, Loading, T, space, statusTone } from "@/src/components/ui";
import { inr } from "@/src/i18n";
import { useTheme } from "@/src/theme";

export function BookingsSection() {
  const { colors } = useTheme();
  const toast = useToast();
  const [service, setService] = useState("all");
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setErr("");
    try {
      setData(await adminApi(`/admin/super/bookings?service=${service}&status=${status}&q=${encodeURIComponent(q)}&page=${page}&limit=20`));
    } catch (e: any) {
      setErr(e.message);
    }
  }, [service, status, q, page]);

  useEffect(() => {
    load();
  }, [load]);

  const saveNote = async (kind: string, bid: string, dispute_status?: string) => {
    const note = (noteMap[bid] || "").trim();
    if (note.length < 2) return toast("Enter an investigation note first", "error");
    try {
      await adminApi(`/admin/super/bookings/${kind}/${bid}/note`, { body: { note, dispute_status } });
      setNoteMap((m) => ({ ...m, [bid]: "" }));
      toast("Booking note saved");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, alignItems: "flex-end" }}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Field label="Search bookings" placeholder="Booking ID, route, passenger, driver..." value={q} onChangeText={(v) => { setPage(1); setQ(v); }} />
        </View>
        <Btn small icon="search" label="Filter" onPress={load} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
        {[
          ["all", "All Services"],
          ["carpool", "Find / Offer a Ride"],
          ["rent_driver", "Rent a Driver"],
          ["book_car", "Book a Car"],
        ].map(([k, l]) => (
          <Chip key={k} label={l} active={service === k} onPress={() => { setPage(1); setService(k); }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
        {["all", "pending", "confirmed", "in_progress", "completed", "cancelled"].map((s) => (
          <Chip key={s} label={s.replace("_", " ")} active={status === s} onPress={() => { setPage(1); setStatus(s); }} />
        ))}
      </View>

      {err ? <ErrorBox message={err} onRetry={load} /> : !data ? <Loading /> : !data.items?.length ? (
        <Empty icon="ticket-outline" title="No bookings match your filters" />
      ) : (
        <View style={{ gap: space.sm }}>
          <T size={12} color={colors.muted}>Total {data.total} bookings · Page {page}</T>
          {data.items.map((b: any) => (
            <Card key={`${b.kind}-${b.booking_id}`} style={{ gap: space.xs, backgroundColor: "#FFFFFF" }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm }}>
                <T weight="800">{b.booking_id} · {b.service}</T>
                <Badge label={b.status || "unknown"} tone={statusTone(b.status || "pending")} />
              </View>
              <T size={13} weight="700">{b.route || "Route not specified"}</T>
              <T size={12} color={colors.muted}>
                Passenger: {b.passenger_name} · Driver: {b.driver_name} · {b.date || "—"} {b.time || ""}
              </T>
              <T size={12} color="#0B1D33" weight="700">
                Recommended: {inr(b.recommended_fare || 0)} · Passenger Offer: {inr(b.passenger_offered_fare || 0)} · Agreed: {inr(b.agreed_fare || 0)}
              </T>
              {b.cancellation_reason ? <T size={12} color={colors.error}>Cancellation reason: {b.cancellation_reason}</T> : null}
              <View style={{ flexDirection: "row", gap: space.xs, alignItems: "center", marginTop: 4 }}>
                <View style={{ flex: 1 }}>
                  <Field placeholder="Add dispute / investigation note..." value={noteMap[b.booking_id] || ""} onChangeText={(v) => setNoteMap((m) => ({ ...m, [b.booking_id]: v }))} />
                </View>
                <Btn small variant="outline" label="Log Note" onPress={() => saveNote(b.kind, b.booking_id, "investigating")} />
              </View>
            </Card>
          ))}
        </View>
      )}
    </View>
  );
}

export function RegionsSection() {
  const { colors } = useTheme();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      setData(await adminApi(`/admin/regions?q=${encodeURIComponent(q)}&limit=40`));
    } catch (e: any) {
      setErr(e.message);
    }
  }, [q]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleRegion = async (r: any, nextActive: boolean) => {
    try {
      await adminApi(`/admin/regions/${encodeURIComponent(r.code)}`, {
        method: "PUT",
        body: {
          state_name: r.state_name,
          district_name: r.district_name,
          subdistrict_name: r.subdistrict_name,
          active: nextActive,
          services: r.services,
          fare_multiplier: r.fare_multiplier || 1.0,
        },
      });
      toast(`${r.subdistrict_name} ${nextActive ? "activated" : "deactivated"}`);
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Field label="Search Indian State, District or Taluk" placeholder="e.g. Bengaluru, Hiriyur, Mysuru..." value={q} onChangeText={setQ} />
        </View>
        <Btn small icon="search" label="Search" onPress={load} />
      </View>

      {err ? <ErrorBox message={err} onRetry={load} /> : !data ? <Loading /> : (
        <View style={{ gap: space.sm }}>
          {(data.items || []).map((r: any) => (
            <Card key={r.code} style={{ gap: 6, backgroundColor: "#FFFFFF" }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <View style={{ flex: 1 }}>
                  <T weight="800">{r.subdistrict_name}</T>
                  <T size={12} color={colors.muted}>{r.district_name}, {r.state_name} · Code {r.code}</T>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                  {r.driver_shortage ? <Badge label="Driver Shortage" tone="error" /> : null}
                  <Switch value={r.active} onValueChange={(v) => toggleRegion(r, v)} trackColor={{ true: "#129A63" }} />
                </View>
              </View>
              <T size={12} color="#0B1D33">
                Verified Local Drivers: {r.drivers_count} · Regional Demand: {r.booking_demand} · Fare Multiplier: {r.fare_multiplier}x
              </T>
            </Card>
          ))}
        </View>
      )}
    </View>
  );
}

export function FaresSection() {
  const { colors } = useTheme();
  const toast = useToast();
  const [cfg, setCfg] = useState<any>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setErr("");
    try {
      const r = await adminApi("/admin/smart-fare/pricing");
      setCfg(r.config || r);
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
      await adminApi("/admin/smart-fare/pricing", { method: "PUT", body: cfg });
      toast("Recommended fare configuration updated (confirmed bookings unchanged)");
    } catch (e: any) {
      toast(e.message, "error");
    }
    setSaving(false);
  };

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (!cfg) return <Loading />;

  const rates = cfg.book_car_rates_per_km || {};

  return (
    <View style={{ gap: space.md }}>
      <Card style={{ backgroundColor: "#EDF9F3", borderColor: "#129A63" }}>
        <T size={12} weight="700" color="#0B1D33">
          Smart Fare Pricing Policy: These rates calculate Travoo Recommended Fares only. Passengers can still offer their preferred price and drivers can accept or quote independently. Changes never alter previously confirmed bookings.
        </T>
      </Card>

      <Card style={{ gap: space.sm, backgroundColor: "#FFFFFF" }}>
        <T weight="800" size={15}>Book a Car — Rate per km (₹)</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {Object.entries(rates).map(([cat, val]) => (
            <View key={cat} style={{ width: 150 }}>
              <Field
                label={cat.toUpperCase()}
                keyboardType="numeric"
                value={String(val)}
                onChangeText={(v) => setCfg({ ...cfg, book_car_rates_per_km: { ...rates, [cat]: Number(v) || 0 } })}
              />
            </View>
          ))}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          <View style={{ width: 180 }}>
            <Field label="Rent a Driver Hourly (₹)" keyboardType="numeric" value={String(cfg.rent_driver_hourly_rate ?? 150)} onChangeText={(v) => setCfg({ ...cfg, rent_driver_hourly_rate: Number(v) || 0 })} />
          </View>
          <View style={{ width: 180 }}>
            <Field label="Minimum Booking Charge (₹)" keyboardType="numeric" value={String(cfg.min_booking_charge ?? 250)} onChangeText={(v) => setCfg({ ...cfg, min_booking_charge: Number(v) || 0 })} />
          </View>
          <View style={{ width: 180 }}>
            <Field label="Driver Allowance (₹)" keyboardType="numeric" value={String(cfg.driver_allowance ?? 300)} onChangeText={(v) => setCfg({ ...cfg, driver_allowance: Number(v) || 0 })} />
          </View>
        </View>
        <Btn label="Save Fare Configuration" icon="save-outline" loading={saving} onPress={save} />
      </Card>
    </View>
  );
}
