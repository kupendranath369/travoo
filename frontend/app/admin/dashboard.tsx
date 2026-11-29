import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import React, { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Loc, locPayload } from "@/src/api";
import { adminApi as api, adminFileUrl as fileUrl, adminLogout } from "@/src/adminApi";
import { LocationField } from "@/src/components/LocationField";
import { MapDataCard } from "@/src/components/MapDataCard";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Empty, ErrorBox, Field, Header, Loading, Section, Stepper, T, radius, space, statusTone } from "@/src/components/ui";
import { inr, useI18n } from "@/src/i18n";
import { AdminProCard } from "@/src/components/localdriver/AdminProCard";
import { useTheme } from "@/src/theme";

const TABS = ["overview", "smart_pricing", "smart_requests", "ride_requests", "notifications", "drivers", "passengers", "rides", "activity", "licence_verifications", "pro", "hire_bookings", "hire_reports", "places", "users", "trips", "bookings", "tickets", "reviews", "featured", "routes", "settings"] as const;
type Tab = (typeof TABS)[number];
const PATH: Record<Tab, string> = { overview: "/admin/stats", smart_pricing: "/admin/smart-fare/pricing", smart_requests: "/admin/smart-fare/requests", ride_requests: "/admin/ride-requests", notifications: "/admin/notifications", rides: "/admin/rides", activity: "/admin/activity", drivers: "/admin/drivers", passengers: "/admin/passengers", licence_verifications: "/admin/licence-verifications", pro: "/admin/pro-drivers", hire_bookings: "/admin/hire-bookings", hire_reports: "/admin/hire-reports", places: "/admin/locations/missing", users: "/admin/users", trips: "/admin/trips", bookings: "/admin/bookings", tickets: "/admin/tickets", reviews: "/admin/reviews", featured: "/admin/featured", routes: "/routes/popular", settings: "/admin/settings" };

const TAB_LABEL: Partial<Record<string, string>> = { smart_pricing: "Pricing Management", smart_requests: "Smart Fare Requests", ride_requests: "Ride Requests", notifications: "Alerts", rides: "Rides", activity: "Activity log", passengers: "Passengers", licence_verifications: "Licence checks", featured: "Featured", pro: "Local drivers", hire_bookings: "Driver hire bookings", hire_reports: "Driver reports" };
const RIDE_TONE: Record<string, any> = { scheduled: "info", started: "warning", completed: "success", cancelled: "error" };

export default function AdminScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t, fmtDate, fmtTime } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<any>(null);
  const [dataTab, setDataTab] = useState<Tab | null>(null);
  const [err, setErr] = useState("");
  const [dStatus, setDStatus] = useState("under_review");
  const [rrStatus, setRrStatus] = useState("all");
  const [sfStatus, setSfStatus] = useState("all");
  const [sfCfg, setSfCfg] = useState<any>(null);
  const [q, setQ] = useState("");
  const [rStatus, setRStatus] = useState("active");
  const [rFrom, setRFrom] = useState<Loc | null>(null);
  const [rTo, setRTo] = useState<Loc | null>(null);
  const [rPrice, setRPrice] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [fStatus, setFStatus] = useState("pending");
  const [svc, setSvc] = useState("all");
  const [featPrice, setFeatPrice] = useState("");
  const [featUpi, setFeatUpi] = useState("");
  const [mil, setMil] = useState<Record<string, string>>({});
  useEffect(() => {
    if (dataTab === "settings" && data) {
      setFeatPrice(String(data.featured_price ?? 199));
      setFeatUpi(data.featured_upi_id ?? "");
      const pr = data.pricing ?? {};
      const m = { hatchback: 6, sedan: 7, suv: 9, muv: 9, ...(pr.rate_per_km ?? {}) } as Record<string, number>;
      setMil({ ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, String(v)])), base_fare: String(pr.base_fare ?? 0), min_fare: String(pr.min_fare ?? 50) });
    }
  }, [dataTab, data]);
  const [reviewDriver, setReviewDriver] = useState<any | null>(null);
  const [validationChecks, setValidationChecks] = useState<Record<string, boolean>>({
    licence_expiry_valid: false,
    rc_matches_vehicle: false,
    profile_matches_licence: false,
    documents_clear: false,
    vehicle_verified: false,
  });
  const [parivahanEnabled, setParivahanEnabled] = useState(false);
  const [digilockerEnabled, setDigilockerEnabled] = useState(false);
  const [parivahanUrl, setParivahanUrl] = useState<string | null>(null);
  const [digilockerStatus, setDigilockerStatus] = useState<any>(null);
  useEffect(() => {
  }, [tab]);

  useEffect(() => {
    if (dataTab === "smart_pricing" && data?.config) {
      setSfCfg(JSON.parse(JSON.stringify(data.config)));
    }
  }, [dataTab, data]);

  const load = useCallback(async () => {
    setErr("");
    try {
      const path = tab === "smart_requests" ? `${PATH.smart_requests}?status=${sfStatus}&q=${encodeURIComponent(q)}` : tab === "ride_requests" ? `${PATH.ride_requests}?status=${rrStatus}&q=${encodeURIComponent(q)}` : tab === "drivers" ? `${PATH.drivers}?status=${dStatus}&q=${encodeURIComponent(q)}` : tab === "pro" ? `${PATH[tab]}?status=${dStatus}&service=${svc}` : tab === "hire_bookings" ? `${PATH[tab]}?service=${svc}` : tab === "rides" ? `${PATH.rides}?status=${rStatus}&q=${encodeURIComponent(q)}` : tab === "featured" ? `${PATH.featured}?status=${fStatus}` : tab === "users" || tab === "passengers" ? `${PATH[tab]}?q=${encodeURIComponent(q)}` : PATH[tab];
      const res = await api(path);
      setData(res);
      setDataTab(tab);
    } catch (e: any) {
      setErr(e.message);
    }
  }, [tab, dStatus, rrStatus, sfStatus, rStatus, fStatus, q, svc]);
  useEffect(() => { setData(null); load(); }, [load]);

  const act = async (path: string, body: any = {}, method = "POST") => {
    try {
      await api(path, { method, body: method === "DELETE" ? undefined : body });
      toast("Done");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const validateDriverDocuments = (driver: any) => {
    const docs = driver.documents || {};
    const checks = { ...validationChecks };
    
    // Validate licence expiry
    if (docs.licence_expiry) {
      const expiryDate = new Date(docs.licence_expiry);
      const today = new Date();
      checks.licence_expiry_valid = expiryDate > today;
    }
    
    // Validate RC matches vehicle (basic check - if vehicle name exists and RC exists)
    checks.rc_matches_vehicle = !!(docs.vehicle_name && docs.rc_no);
    
    // Profile matches licence (basic check - if both exist)
    checks.profile_matches_licence = !!(docs.photos?.profile && docs.photos?.licence);
    
    // All documents uploaded
    checks.documents_clear = !!(docs.photos?.profile && docs.photos?.licence && docs.photos?.rc && docs.photos?.vehicle);
    
    // Vehicle verified
    checks.vehicle_verified = driver.vehicles && driver.vehicles.length > 0;
    
    setValidationChecks(checks);
    return checks;
  };

  const openDriverReview = (driver: any) => {
    setReviewDriver(driver);
    validateDriverDocuments(driver);
  };

  const checkParivahan = async (licenceNo: string) => {
    try {
      const res = await api(`/admin/parivahan/check/${licenceNo}`);
      setParivahanUrl(res.parivahan_url);
      toast("Parivahan link generated");
      // Open the URL in browser
      await WebBrowser.openBrowserAsync(res.parivahan_url);
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const checkDigilocker = async () => {
    try {
      const res = await api("/admin/digilocker/status");
      setDigilockerStatus(res);
      toast("DigiLocker status checked");
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const openParivahan = async () => {
    if (parivahanUrl) {
      await WebBrowser.openBrowserAsync(parivahanUrl);
    }
  };


  const stat = (k: string, v: any, id: string) => (
    <Card key={k} style={{ width: "47%", flexGrow: 1, padding: space.md, gap: 2 }}>
      <T size={11} color={colors.muted}>{t(k)}</T>
      <T testID={id} size={20} weight="800">{v}</T>
    </Card>
  );

  const body = () => {
    if (err) return <ErrorBox message={err} onRetry={load} />;
    if (!data || dataTab !== tab) return <Loading />;
    switch (tab) {
      case "overview":
        return (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
              {stat("admin.stat.users", data.users, "admin-stat-users")}
              {stat("admin.stat.passengers", data.passengers, "admin-stat-passengers")}
              {stat("admin.stat.drivers", data.drivers, "admin-stat-drivers")}
              {stat("admin.stat.verified", data.verified, "admin-stat-verified")}
              {stat("admin.stat.pending", data.pending, "admin-stat-pending")}
              {stat("admin.stat.trips", data.trips, "admin-stat-trips")}
              {stat("admin.stat.active", data.active, "admin-stat-active")}
              {stat("admin.stat.bookings", data.bookings, "admin-stat-bookings")}
              {stat("admin.stat.completed", data.completed, "admin-stat-completed")}
              {stat("admin.stat.cancelled", data.cancelled, "admin-stat-cancelled")}
              {stat("admin.stat.value", inr(data.value), "admin-stat-value")}
              {stat("admin.stat.earnings", inr(data.earnings), "admin-stat-earnings")}
              {stat("Registered passengers", data.passengers_registered, "admin-stat-passengers-registered")}
              {stat("Rejected drivers", data.rejected, "admin-stat-rejected")}
              {stat("Resubmission requested", data.resubmit, "admin-stat-resubmit")}
              {stat("Active rides", data.rides_active, "admin-stat-rides-active")}
              {stat("Completed rides", data.rides_completed, "admin-stat-rides-completed")}
              {stat("Cancelled rides", data.rides_cancelled, "admin-stat-rides-cancelled")}
              {stat("Open complaints", `${data.complaints_open} / ${data.complaints_total}`, "admin-stat-complaints")}
              {stat("New registrations (7 days)", data.new_7d, "admin-stat-new-7d")}
              {stat("Unread alerts", data.unread_alerts, "admin-stat-unread-alerts")}
            </View>
            <T size={12} color={colors.muted}>{t("admin.not_revenue")}</T>
            <Section title={t("admin.monthly")}>
              {data.monthly.map((m: any) => {
                const max = Math.max(...data.monthly.map((x: any) => x.bookings), 1);
                return (
                  <View key={m._id} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                    <T size={12} style={{ width: 64 }}>{m._id}</T>
                    <View style={{ flex: 1, height: 14, backgroundColor: colors.surfaceTertiary, borderRadius: 7, overflow: "hidden" }}>
                      <View style={{ width: `${(m.bookings / max) * 100}%`, height: "100%", backgroundColor: colors.brandPrimary }} />
                    </View>
                    <T size={12} weight="700">{m.bookings} / {m.completed}✓</T>
                  </View>
                );
              })}
            </Section>
            <Section title={t("admin.top_drivers")}>
              {data.top_drivers.length === 0 ? <T color={colors.muted}>{t("admin.empty")}</T> : null}
              {data.top_drivers.map((d: any) => (
                <View key={d._id} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <T>{d.name} · {d.trips} trips</T>
                  <T weight="800">{inr(d.v)}</T>
                </View>
              ))}
            </Section>
            <Section title={t("home.popular")}>
              {data.top_routes.map((r: any) => <T key={r._id} size={13}>{r._id} — {r.n}</T>)}
            </Section>
            <MapDataCard />
            <Section title="User growth">
              {data.growth.map((g: any) => <T key={g._id} size={13}>{g._id}: +{g.users}</T>)}
            </Section>
          </>
        );
      case "notifications":
        return (
          <>
            <Btn small testID="admin-alerts-read-button" variant="outline" icon="checkmark-done" label={`Mark all read (${data.unread})`} onPress={() => act("/admin/notifications/read")} />
            {data.items.length === 0 ? <Empty title="No alerts yet" /> : null}
            {data.items.map((n: any) => (
              <Card key={n.notif_id} testID={`admin-alert-${n.notif_id}`} style={{ gap: 2, padding: space.md, borderLeftWidth: 3, borderLeftColor: n.read ? colors.border : colors.brandPrimary }}
                onPress={() => n.ref && (["verification_submitted", "resubmission"].includes(n.kind) ? router.push(`/admin/driver/${n.ref}`) : n.kind === "registration" ? router.push(`/admin/passenger/${n.ref}`) : null)}>
                <T size={11} weight="700" color={n.kind === "system_error" ? colors.error : colors.muted}>{String(n.kind).replace(/_/g, " ").toUpperCase()}</T>
                <T weight="700">{n.title}</T>
                {n.extra?.error ? <T size={12} color={colors.error}>{n.extra.error}</T> : null}
                <T size={11} color={colors.muted}>{fmtDate(n.created_at)} {String(n.created_at).slice(11, 16)}</T>
              </Card>
            ))}
          </>
        );
      case "rides":
        return (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {["active", "completed", "cancelled", "all"].map((s) => <Chip key={s} testID={`admin-rides-filter-${s}`} label={s[0].toUpperCase() + s.slice(1)} active={rStatus === s} onPress={() => setRStatus(s)} />)}
            </ScrollView>
            <Field testID="admin-rides-search" placeholder="Search city or ride ID" value={q} onChangeText={setQ} autoCapitalize="none" />
            {data.length === 0 ? <Empty title="No rides" /> : null}
            {data.map((r: any) => (
              <Card key={r.trip_id} testID={`admin-ride-${r.trip_id}`} style={{ gap: 4, padding: space.md }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <T weight="800" style={{ flex: 1 }}>{r.origin?.name} → {r.destination?.name}</T>
                  <Badge label={r.status} tone={RIDE_TONE[r.status] ?? "info"} />
                </View>
                <T size={12} color={colors.muted}>Pickup: {r.pickup_point} · Drop: {r.drop_point}</T>
                <T size={12}>{r.date} {r.time} · {inr(r.price)}/seat · {r.seats_total - r.seats_available}/{r.seats_total} seats booked · booked value {inr(r.booked_value)}</T>
                <T size={12}>Driver: {r.driver?.name ?? "—"} {r.driver?.phone ? `· ${r.driver.phone}` : ""}</T>
                {r.bookings.map((b: any) => (
                  <T key={b.booking_id} size={12} color={colors.muted}>• {b.booking_id} · {b.passenger?.name} · {b.seats} seat · {inr(b.fare_total)} · {b.status} · booked {fmtDate(b.created_at)}</T>
                ))}
                {r.cancel_reason ? <T size={12} color={colors.error}>Cancelled: {r.cancel_reason}</T> : null}
              </Card>
            ))}
          </>
        );
      case "smart_pricing": {
        const cfg = sfCfg || data.config;
        if (!cfg) return <Loading />;
        const setBC = (k: string, v: string) => setSfCfg({ ...cfg, book_car: { ...cfg.book_car, [k]: Number(v) || 0 } });
        const setBCRate = (cat: string, v: string) => setSfCfg({ ...cfg, book_car: { ...cfg.book_car, rate_per_km: { ...cfg.book_car.rate_per_km, [cat]: Number(v) || 0 } } });
        const setRD = (k: string, v: string) => setSfCfg({ ...cfg, rent_driver: { ...cfg.rent_driver, [k]: Number(v) || 0 } });
        const setGen = (k: string, v: string) => setSfCfg({ ...cfg, general: { ...cfg.general, [k]: Number(v) || 0 } });
        return (
          <>
            <Card style={{ gap: space.md }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flex: 1 }}>
                  <T weight="800" size={16}>Smart Fare System (v{cfg.version})</T>
                  <T size={12} color={colors.muted}>Enable or disable Smart Fare negotiation. Updates never alter past confirmed bookings.</T>
                </View>
                <Switch testID="admin-sf-enabled" value={!!cfg.enabled} onValueChange={(v) => setSfCfg({ ...cfg, enabled: v })} trackColor={{ true: colors.brandPrimary }} />
              </View>
            </Card>
            <Card style={{ gap: space.sm }}>
              <T weight="800">Book a Car Rates (₹ / km &amp; allowances)</T>
              {(["hatchback", "sedan", "suv", "muv", "premium"] as const).map((cat) => (
                <Field key={cat} label={`${cat.toUpperCase()} rate / km (₹)`} value={String(cfg.book_car?.rate_per_km?.[cat] ?? "")} onChangeText={(v) => setBCRate(cat, v)} keyboardType="number-pad" />
              ))}
              <Field label="Minimum booking fare (₹)" value={String(cfg.book_car?.min_booking_fare ?? "")} onChangeText={(v) => setBC("min_booking_fare", v)} keyboardType="number-pad" />
              <Field label="Driver allowance / day (₹)" value={String(cfg.book_car?.driver_allowance_per_day ?? "")} onChangeText={(v) => setBC("driver_allowance_per_day", v)} keyboardType="number-pad" />
              <Field label="Night allowance (₹)" value={String(cfg.book_car?.night_allowance ?? "")} onChangeText={(v) => setBC("night_allowance", v)} keyboardType="number-pad" />
              <Field label="Return journey allowance (one-way, ₹)" value={String(cfg.book_car?.return_allowance ?? "")} onChangeText={(v) => setBC("return_allowance", v)} keyboardType="number-pad" />
            </Card>
            <Card style={{ gap: space.sm }}>
              <T weight="800">Rent a Driver Rates (₹)</T>
              <Field label="Hourly driver rate (₹)" value={String(cfg.rent_driver?.hourly_rate ?? "")} onChangeText={(v) => setRD("hourly_rate", v)} keyboardType="number-pad" />
              <Field label="Half-day rate (4 hrs, ₹)" value={String(cfg.rent_driver?.half_day_rate ?? "")} onChangeText={(v) => setRD("half_day_rate", v)} keyboardType="number-pad" />
              <Field label="Full-day rate (8 hrs, ₹)" value={String(cfg.rent_driver?.full_day_rate ?? "")} onChangeText={(v) => setRD("full_day_rate", v)} keyboardType="number-pad" />
              <Field label="Night allowance (₹)" value={String(cfg.rent_driver?.night_allowance ?? "")} onChangeText={(v) => setRD("night_allowance", v)} keyboardType="number-pad" />
              <Field label="Outstation allowance / day (₹)" value={String(cfg.rent_driver?.outstation_allowance_per_day ?? "")} onChangeText={(v) => setRD("outstation_allowance_per_day", v)} keyboardType="number-pad" />
              <Field label="Food & accommodation / day (₹)" value={String(cfg.rent_driver?.food_accommodation_allowance_per_day ?? "")} onChangeText={(v) => setRD("food_accommodation_allowance_per_day", v)} keyboardType="number-pad" />
            </Card>
            <Card style={{ gap: space.sm }}>
              <T weight="800">General Settings</T>
              <Field label="Platform commission (%)" value={String(cfg.general?.commission_pct ?? "")} onChangeText={(v) => setGen("commission_pct", v)} keyboardType="decimal-pad" />
              <Field label="Fare adjustment increment (₹)" value={String(cfg.general?.fare_increment ?? "")} onChangeText={(v) => setGen("fare_increment", v)} keyboardType="number-pad" />
              <Field label="Request expiry (minutes)" value={String(cfg.general?.request_expiry_minutes ?? "")} onChangeText={(v) => setGen("request_expiry_minutes", v)} keyboardType="number-pad" />
              <Field label="Driver offer expiry (minutes)" value={String(cfg.general?.offer_expiry_minutes ?? "")} onChangeText={(v) => setGen("offer_expiry_minutes", v)} keyboardType="number-pad" />
            </Card>
            <Btn
              testID="admin-sf-save-pricing"
              label="Save Pricing Configuration"
              onPress={() => act("/admin/smart-fare/pricing", { enabled: cfg.enabled, book_car: cfg.book_car, rent_driver: cfg.rent_driver, general: cfg.general }, "PUT")}
            />
          </>
        );
      }
      case "smart_requests": {
        const s = data.summary || {};
        const kpis: [string, string | number][] = [
          ["Total Requests", s.total ?? 0],
          ["Active / Open", s.open ?? 0],
          ["Awaiting Offers", s.awaiting_offers ?? 0],
          ["Driver Offers", s.total_offers ?? 0],
          ["Confirmed Bookings", s.confirmed ?? 0],
          ["Conversion Rate", `${s.conversion_rate ?? 0}%`],
          ["Avg Recommended", inr(s.avg_recommended_fare ?? 0)],
          ["Avg Passenger Offer", inr(s.avg_passenger_offer ?? 0)],
          ["Avg Driver Quote", inr(s.avg_driver_quote ?? 0)],
          ["Avg Final Agreed", inr(s.avg_final_fare ?? 0)],
          ["Recorded Commission", inr(s.recorded_commission ?? 0)],
          ["Cancelled / Expired", `${s.cancelled ?? 0} / ${s.expired ?? 0}`],
        ];
        return (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {kpis.map(([label, val]) => (
                <Card key={label} style={{ width: "47%", flexGrow: 1, padding: space.md, gap: 2 }}>
                  <T size={11} color={colors.muted}>{label}</T>
                  <T size={18} weight="800" color={colors.brandPrimary}>{val}</T>
                </Card>
              ))}
            </View>
            {(data.top_routes || []).length ? (
              <Card style={{ gap: space.xs }}>
                <T weight="800">Most Requested Routes</T>
                {data.top_routes.map((rt: any) => (
                  <View key={rt.route} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
                    <T size={13} style={{ flex: 1 }} numberOfLines={1}>{rt.route}</T>
                    <T size={12} weight="700" color={colors.muted}>{rt.count}</T>
                  </View>
                ))}
              </Card>
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {["all", "open", "confirmed", "cancelled", "expired"].map((st) => (
                <Chip key={st} label={st[0].toUpperCase() + st.slice(1)} active={sfStatus === st} onPress={() => setSfStatus(st)} />
              ))}
            </ScrollView>
            <Field placeholder="Search route or request ID" value={q} onChangeText={setQ} autoCapitalize="none" />
            {!(data.requests || []).length ? <Empty title="No Smart Fare requests yet" /> : null}
            {(data.requests || []).map((req: any) => (
              <Card key={req.request_id} style={{ gap: 4, padding: space.md }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <T weight="800" style={{ flex: 1 }}>{req.route}</T>
                  <Badge label={req.status} tone={req.status === "confirmed" ? "success" : req.status === "open" ? "info" : "muted"} />
                </View>
                <T size={12} color={colors.muted}>
                  {req.request_id} · {req.service.toUpperCase()} · {fmtDate(req.date)} {fmtTime(req.time)} · Offers: {req.offer_count}
                </T>
                <T size={12} color={colors.muted}>
                  Rec: {inr(req.recommended_fare)} · Pax: {inr(req.passenger_offer)}{req.final_fare ? ` · Final: ${inr(req.final_fare)}` : ""}
                </T>
              </Card>
            ))}
          </>
        );
      }
      case "ride_requests": {
        const s = data.summary || {};
        const kpis: [string, string | number][] = [
          ["Total Requests", s.total ?? 0],
          ["Active", s.active ?? 0],
          ["Matched", s.matched ?? 0],
          ["Booked", s.booked ?? 0],
          ["Cancelled", s.cancelled ?? 0],
          ["Expired", s.expired ?? 0],
          ["Unfulfilled", s.unfulfilled ?? 0],
          ["Conversion Rate", `${s.conversion_rate ?? 0}%`],
        ];
        return (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {kpis.map(([label, val]) => (
                <Card key={label} style={{ width: "47%", flexGrow: 1, padding: space.md, gap: 2 }}>
                  <T size={11} color={colors.muted}>{label}</T>
                  <T size={20} weight="800" color={colors.brandPrimary}>{val}</T>
                </Card>
              ))}
            </View>
            {(data.top_routes || []).length ? (
              <Card style={{ gap: space.xs }}>
                <T weight="800">Most Requested Routes</T>
                {data.top_routes.map((rt: any) => (
                  <View key={rt.route} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
                    <T size={13} style={{ flex: 1 }} numberOfLines={1}>{rt.route}</T>
                    <T size={12} weight="700" color={colors.muted}>{rt.count} req · {rt.unfulfilled} unfulfilled</T>
                  </View>
                ))}
              </Card>
            ) : null}
            {(data.taluk_demand || []).length ? (
              <Card style={{ gap: space.xs }}>
                <T weight="800">Taluk-wise Travel Demand</T>
                {data.taluk_demand.map((td: any) => (
                  <View key={td.area} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
                    <T size={13} style={{ flex: 1 }} numberOfLines={1}>{td.area}</T>
                    <T size={12} weight="700" color={colors.brandPrimary}>{td.count}</T>
                  </View>
                ))}
              </Card>
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {["all", "active", "ride_found", "booked", "cancelled", "expired"].map((st) => (
                <Chip key={st} testID={`admin-rr-filter-${st}`} label={st === "ride_found" ? "Ride Found" : st[0].toUpperCase() + st.slice(1)} active={rrStatus === st} onPress={() => setRrStatus(st)} />
              ))}
            </ScrollView>
            <Field testID="admin-rr-search" placeholder="Search route or request ID" value={q} onChangeText={setQ} autoCapitalize="none" />
            {!(data.requests || []).length ? <Empty title="No ride requests found" /> : null}
            {(data.requests || []).map((req: any) => (
              <Card key={req.request_id} testID={`admin-rr-${req.request_id}`} style={{ gap: 4, padding: space.md }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <T weight="800" style={{ flex: 1 }}>{req.origin} → {req.destination}</T>
                  <Badge label={req.status === "ride_found" ? "Ride Found" : req.status} tone={req.status === "booked" ? "success" : req.status === "ride_found" ? "info" : req.status === "cancelled" ? "error" : "muted"} />
                </View>
                <T size={12} color={colors.muted}>
                  {req.request_id} · {req.passenger_first_name} · {fmtDate(req.date)} · {fmtTime(req.time)}{req.flexible_time ? " (Flex)" : ""} · {req.seats} seat{req.seats > 1 ? "s" : ""}
                </T>
                <T size={12} color={colors.muted}>
                  Matches: {req.matching_count}{req.preferred_price ? ` · Max ${inr(req.preferred_price)}/seat` : ""}{req.booking_id ? ` · Booking ${req.booking_id}` : ""}
                </T>
              </Card>
            ))}
          </>
        );
      }
      case "activity":
        return (
          <>
            {data.length === 0 ? <Empty title="No admin activity yet" /> : null}
            {data.map((a: any, i: number) => (
              <View key={i} testID={`admin-activity-${i}`} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 2 }}>
                <T size={13} weight="700">{a.action}</T>
                <T size={12} color={colors.muted}>{a.actor_name} ({a.actor}) → {a.target}</T>
                {a.extra?.note ? <T size={12}>Note: {a.extra.note}</T> : null}
                <T size={11} color={colors.muted}>{new Date(a.created_at + (String(a.created_at).endsWith("Z") ? "" : "Z")).toLocaleString()}</T>
              </View>
            ))}
          </>
        );
      case "drivers":
        return (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {["under_review", "approved", "rejected", "resubmit", "all"].map((s) => <Chip key={s} testID={`admin-driver-filter-${s}`} label={s === "all" ? "All drivers" : t(`verify.status.${s}`)} active={dStatus === s} onPress={() => setDStatus(s)} />)}
            </ScrollView>
            <Field testID="admin-driver-search" placeholder="Search by name, phone, email or ID" value={q} onChangeText={setQ} autoCapitalize="none" />
            <Field testID="admin-review-note" placeholder={t("verify.admin_note")} value={note} onChangeText={setNote} />
            {data.length === 0 ? <Empty title={t("admin.empty")} /> : null}
            {data.map((u: any) => (
              <Card key={u.user_id} testID={`admin-driver-${u.user_id}`} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <T weight="800">{u.name} · {u.email}</T>
                  <View style={{ flexDirection: "row", gap: space.xs }}>
                    <Btn small testID={`admin-driver-open-${u.user_id}`} icon="folder-open-outline" label="Review" onPress={() => router.push(`/admin/driver/${u.user_id}`)} />
                    <Btn small variant="outline" icon="document-text-outline" label="Checklist" onPress={() => openDriverReview(u)} />
                  </View>
                </View>
                <View style={{ flexDirection: "row", gap: space.sm }}>
                  {["profile", "licence", "rc", "vehicle"].map((k) => (
                    <Pressable key={k} testID={`admin-doc-${k}-${u.user_id}`} onPress={() => u.documents?.photos?.[k] && setPreview(fileUrl(u.documents.photos[k]))} style={{ flex: 1, aspectRatio: 1, borderRadius: 8, overflow: "hidden", backgroundColor: colors.surfaceTertiary, alignItems: "center", justifyContent: "center" }}>
                      {u.documents?.photos?.[k] ? <Image source={{ uri: fileUrl(u.documents.photos[k]) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : <Ionicons name="image-outline" size={18} color={colors.muted} />}
                      <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: colors.brand, paddingVertical: 2 }}>
                        <T size={10} weight="700" color={colors.onBrand} center numberOfLines={1} adjustsFontSizeToFit>{t(`verify.photo.${k}`)}</T>
                      </View>
                    </Pressable>
                  ))}
                </View>
                {u.documents?.vehicle_name ? <T size={12}>{t("verify.vehicle_name")}: {u.documents.vehicle_name}</T> : null}
                <T size={12}>{t("verify.legal_name")}: {u.documents?.legal_name} · {u.documents?.phone}</T>
                <T size={12}>{t("verify.licence")}: {u.documents?.licence_no} (till {u.documents?.licence_expiry})</T>
                <T size={12}>{t("verify.rc")}: {u.documents?.rc_no}</T>
                <T size={12} color={colors.muted}>{u.vehicles.map((v: any) => `${v.make} ${v.model} ${v.reg_no}`).join(", ") || "No vehicles"}</T>
                <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
                  <Btn small testID={`admin-approve-${u.user_id}`} label={t("admin.approve")} onPress={() => act(`/admin/drivers/${u.user_id}/review`, { decision: "approved", note })} />
                  <Btn small variant="danger" testID={`admin-reject-${u.user_id}`} label={t("admin.reject")} onPress={() => act(`/admin/drivers/${u.user_id}/review`, { decision: "rejected", note })} />
                  <Btn small variant="outline" testID={`admin-resubmit-${u.user_id}`} label={t("admin.resubmit")} onPress={() => act(`/admin/drivers/${u.user_id}/review`, { decision: "resubmit", note })} />
                </View>
              </Card>
            ))}
          </>
        );
      case "licence_verifications":
        return (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {["pending", "under_review", "verified", "rejected", "resubmit_required"].map((s) => <Chip key={s} label={s} active={dStatus === s} onPress={() => setDStatus(s)} />)}
            </ScrollView>
            {data.length === 0 ? <Empty title={t("admin.empty")} /> : null}
            {data.map((v: any) => (
              <Card key={v.verification_id} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <T weight="800">{v.user?.name} · {v.user?.email}</T>
                  <Badge label={v.status} tone={statusTone(v.status)} />
                </View>
                <View style={{ flexDirection: "row", gap: space.sm }}>
                  <Pressable style={{ flex: 1, aspectRatio: 1.6, borderRadius: 8, overflow: "hidden", backgroundColor: colors.surfaceTertiary, alignItems: "center", justifyContent: "center" }} onPress={() => v.licence_front && setPreview(fileUrl(v.licence_front))}>
                    {v.licence_front ? <Image source={{ uri: fileUrl(v.licence_front) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : <Ionicons name="card-outline" size={18} color={colors.muted} />}
                    <T size={10} weight="700" color={colors.onSurface} center>Licence Front</T>
                  </Pressable>
                  <Pressable style={{ flex: 1, aspectRatio: 1.6, borderRadius: 8, overflow: "hidden", backgroundColor: colors.surfaceTertiary, alignItems: "center", justifyContent: "center" }} onPress={() => v.licence_back && setPreview(fileUrl(v.licence_back))}>
                    {v.licence_back ? <Image source={{ uri: fileUrl(v.licence_back) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : <Ionicons name="card-outline" size={18} color={colors.muted} />}
                    <T size={10} weight="700" color={colors.onSurface} center>Licence Back</T>
                  </Pressable>
                </View>
                <T size={12}>Licence No: {v.manual_licence_no}</T>
                <T size={12}>Expiry: {v.manual_expiry}</T>
                <T size={12}>Name: {v.manual_name}</T>
                {v.ocr_data?.name ? <T size={12} color={colors.muted}>OCR Name: {v.ocr_data.name}</T> : null}
                <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
                  <Btn small label="Verify" onPress={() => act(`/admin/licence-verifications/${v.verification_id}/review`, { decision: "verified", reason: note, verification_method: "manual", official_verified: false })} />
                  <Btn small variant="danger" label="Reject" onPress={() => act(`/admin/licence-verifications/${v.verification_id}/review`, { decision: "rejected", reason: note, verification_method: "manual", official_verified: false })} />
                  <Btn small variant="outline" label="Resubmit" onPress={() => act(`/admin/licence-verifications/${v.verification_id}/review`, { decision: "resubmit_required", reason: note, verification_method: "manual", official_verified: false })} />
                </View>
              </Card>
            ))}
          </>
        );
      case "passengers":
        return (
          <>
            <Field placeholder="Search passengers..." value={note} onChangeText={setNote} />
            {data.length === 0 ? <Empty title={t("admin.empty")} /> : null}
            {data.map((u: any) => (
              <Card key={u.user_id} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <T weight="800">{u.name} · {u.email}</T>
                  <Badge label={u.driver_status} tone={statusTone(u.driver_status)} />
                </View>
                <View style={{ flexDirection: "row", gap: space.md, flexWrap: "wrap" }}>
                  <T size={12}>Bookings: {u.booking_count}</T>
                  <T size={12}>Completed: {u.completed_trips}</T>
                  <T size={12}>Cancelled: {u.cancelled_trips}</T>
                  <T size={12}>Total Spent: ₹{u.total_spent}</T>
                </View>
                {u.recent_bookings?.length > 0 ? (
                  <View style={{ gap: space.xs }}>
                    <T size={12} weight="700">Recent Bookings:</T>
                    {u.recent_bookings.slice(0, 3).map((b: any) => (
                      <T key={b.booking_id} size={11} color={colors.muted}>{b.route} · ₹{b.fare_total} · {b.status}</T>
                    ))}
                  </View>
                ) : null}
                <View style={{ flexDirection: "row", gap: space.sm }}>
                  <Btn small variant="outline" label="View Details" onPress={() => router.push(`/admin/passenger/${u.user_id}`)} />
                  {u.suspended ? <Btn small variant="danger" label="Unsuspend" onPress={() => act(`/admin/users/${u.user_id}/suspend`, { suspended: false }, "PUT")} /> : <Btn small variant="outline" label="Suspend" onPress={() => act(`/admin/users/${u.user_id}/suspend`, { suspended: true }, "PUT")} />}
                </View>
              </Card>
            ))}
          </>
        );
      case "pro":
        return (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {["under_review", "approved", "resubmit", "rejected", "suspended", "all"].map((s) => <Chip key={s} testID={`admin-pro-filter-${s}`} label={s === "suspended" ? "Suspended" : s === "all" ? "All" : t(`verify.status.${s}`)} active={dStatus === s} onPress={() => setDStatus(s)} />)}
            </ScrollView>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {[["all", "All services"], ["rent", "Rent a Driver"], ["book", "Book a Car"]].map(([k, l]) => <Chip key={k} testID={`admin-svc-filter-${k}`} label={l} active={svc === k} onPress={() => setSvc(k)} />)}
            </ScrollView>
            {data.length === 0 ? <Empty title={t("admin.empty")} /> : null}
            {data.map((p: any) => <AdminProCard key={p.user_id} p={p} act={act} onPreview={setPreview} />)}
          </>
        );
      case "places":
        return data.length === 0 ? <Empty title={t("admin.empty")} /> : data.map((r: any) => (
          <Card key={r.request_id} testID={`admin-place-${r.request_id}`} style={{ gap: 4, padding: space.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <T weight="800" style={{ flex: 1 }}>{r.name} {r.local_name ? `(${r.local_name})` : ""}</T>
              <Badge label={r.status} tone={statusTone(r.status === "pending" ? "pending" : r.status)} />
            </View>
            <T size={12}>{r.ltype} · {r.district}, {r.state} {r.pin ?? ""} · {r.lat.toFixed(5)}, {r.lng.toFixed(5)}</T>
            <T size={11} color={colors.muted}>{r.user_name}</T>
            {r.status === "pending" ? (
              <View style={{ flexDirection: "row", gap: space.sm }}>
                <Btn small testID={`admin-place-approve-${r.request_id}`} label={t("admin.approve")} onPress={() => act(`/admin/locations/missing/${r.request_id}`, { decision: "approved" })} />
                <Btn small variant="outline" testID={`admin-place-reject-${r.request_id}`} label={t("admin.reject")} onPress={() => act(`/admin/locations/missing/${r.request_id}`, { decision: "rejected" })} />
              </View>
            ) : null}
          </Card>
        ));
      case "users":
        return (
          <>
            <Field testID="admin-user-search" placeholder="Search name or email" value={q} onChangeText={setQ} autoCapitalize="none" />
            {data.map((u: any) => (
              <Card key={u.user_id} testID={`admin-user-${u.user_id}`} style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md }}>
                <View style={{ flex: 1 }}>
                  <T weight="700">{u.name} {u.role === "admin" ? "(admin)" : ""}</T>
                  <T size={12} color={colors.muted}>{u.email} · {t(`verify.status.${u.driver_status}`)} · {u.language}</T>
                </View>
                {u.role !== "admin" ? <Btn small variant={u.suspended ? "primary" : "danger"} testID={`admin-suspend-${u.user_id}`} label={u.suspended ? t("admin.unsuspend") : t("admin.suspend")} onPress={() => act(`/admin/users/${u.user_id}/suspend`, { suspended: !u.suspended })} /> : null}
              </Card>
            ))}
          </>
        );
      case "trips":
        return data.map((tr: any) => (
          <Card key={tr.trip_id} testID={`admin-trip-${tr.trip_id}`} onPress={() => router.push(`/trip/${tr.trip_id}`)} style={{ gap: 4, padding: space.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <T weight="700" style={{ flex: 1 }}>{tr.origin.name} → {tr.destination.name}</T>
              <Badge label={t(`status.${tr.status}`)} tone={statusTone(tr.status)} />
            </View>
            <T size={12} color={colors.muted}>{tr.driver?.name} · {fmtDate(tr.date)} {tr.time} · {inr(tr.price)} · {tr.seats_total - tr.seats_available}/{tr.seats_total} {tr.is_demo ? "· DEMO" : ""}</T>
            {tr.status === "scheduled" ? <Btn small variant="ghost" testID={`admin-cancel-trip-${tr.trip_id}`} label={t("trip.cancel")} onPress={() => act(`/trips/${tr.trip_id}/cancel`, { reason: "Cancelled by admin" })} /> : null}
          </Card>
        ));
      case "bookings":
        return data.length === 0 ? <Empty title={t("admin.empty")} /> : data.map((b: any) => (
          <Card key={b.booking_id} testID={`admin-booking-${b.booking_id}`} onPress={() => router.push(`/booking/${b.booking_id}`)} style={{ gap: 4, padding: space.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <T weight="700">{b.booking_id}</T>
              <Badge label={t(`status.${b.status}`)} tone={statusTone(b.status)} />
            </View>
            <T size={12} color={colors.muted}>{b.route} · {b.date} · {b.seats} seats · {inr(b.fare_total)} · {b.settlement?.status}</T>
            {b.status === "cancelled" ? <T size={12} color={colors.error}>{b.cancelled_by}: {b.cancel_reason}</T> : null}
          </Card>
        ));
      case "hire_bookings":
        return (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {[["all", "All services"], ["rent", "Rent a Driver"], ["book", "Book a Car"]].map(([k, l]) => <Chip key={k} testID={`admin-svc-filter-${k}`} label={l} active={svc === k} onPress={() => setSvc(k)} />)}
            </ScrollView>
            <T weight="800">Bookings ({data.bookings?.length ?? 0})</T>
            {(data.bookings ?? []).length === 0 ? <Empty title={t("admin.empty")} /> : null}
            {(data.bookings ?? []).map((b: any) => (
              <Card key={b.booking_id} testID={`admin-hire-${b.booking_id}`} onPress={() => router.push(`/hire/${b.booking_id}`)} style={{ gap: 4, padding: space.md }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <T weight="700">{b.booking_id} · {b.service === "book" ? "Book a Car" : "Rent a Driver"}</T>
                  <Badge label={t(`status.${b.status}`)} tone={statusTone(b.status)} />
                </View>
                <T size={12}>{b.route} · {b.date} {b.time} · {inr(b.service_fee)}</T>
                <T size={12} color={colors.muted}>Driver: {b.driver_name} · Customer: {b.customer_name}{b.dest_taluk ? ` · Dest. taluk: ${b.dest_taluk.name}` : ""}{b.vehicle ? ` · ${b.vehicle.name} ${b.vehicle.reg_no}` : ""}</T>
              </Card>
            ))}
            <T weight="800">Customer requests ({data.requests?.length ?? 0})</T>
            {(data.requests ?? []).map((r: any) => (
              <Card key={r.request_id} testID={`admin-hire-req-${r.request_id}`} style={{ gap: 4, padding: space.md }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <T weight="700">{r.request_id} · {r.service === "book" ? "Book a Car" : "Rent a Driver"}</T>
                  <Badge label={r.status} tone={r.status === "fulfilled" ? "success" : r.status === "open" ? "warning" : "muted"} />
                </View>
                <T size={12}>{r.pickup} → {r.destination || "—"} · {r.date} {r.time}</T>
                <T size={12} color={colors.muted}>{r.customer_name} · Dest. taluk: {r.dest_taluk?.name ?? r.pickup_taluk?.name ?? "—"} · notified {r.notified}, declined {r.declined}</T>
              </Card>
            ))}
          </>
        );
      case "hire_reports":
        return data.length === 0 ? <Empty title="No driver complaints or reports" /> : data.map((k: any) => (
          <Card key={k.ticket_id} testID={`admin-hire-report-${k.ticket_id}`} style={{ gap: 4, padding: space.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <T weight="700" style={{ flex: 1 }}>{k.ticket_id} · {k.subject}</T>
              <Badge label={k.status} tone={k.status === "resolved" ? "success" : "warning"} />
            </View>
            <T size={12}>{k.message}</T>
            <T size={11} color={colors.muted}>{k.booking_id ?? ""} {k.reported_user_id ? `· reported ${k.reported_user_id}` : ""}</T>
            {k.status === "open" ? <Btn small variant="outline" testID={`admin-resolve-${k.ticket_id}`} label={t("admin.resolve")} onPress={() => act(`/admin/tickets/${k.ticket_id}/resolve`)} /> : null}
          </Card>
        ));
      case "tickets":
        return data.length === 0 ? <Empty title={t("admin.empty")} /> : data.map((k: any) => (
          <Card key={k.ticket_id} testID={`admin-ticket-${k.ticket_id}`} style={{ gap: 4, padding: space.md, borderColor: k.priority === "high" ? colors.error : colors.border }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <T weight="700" style={{ flex: 1 }}>{k.ticket_id} · {k.type} · {k.subject}</T>
              <Badge label={k.status} tone={k.status === "resolved" ? "success" : "warning"} />
            </View>
            <T size={12}>{k.message}</T>
            <T size={11} color={colors.muted}>{k.user_name} {k.booking_id ? `· ${k.booking_id}` : ""}</T>
            {k.status === "open" ? <Btn small variant="outline" testID={`admin-resolve-${k.ticket_id}`} label={t("admin.resolve")} onPress={() => act(`/admin/tickets/${k.ticket_id}/resolve`)} /> : null}
          </Card>
        ));
      case "reviews":
        return data.length === 0 ? <Empty title={t("admin.empty")} /> : data.map((r: any) => (
          <Card key={r.review_id} testID={`admin-review-${r.review_id}`} style={{ gap: 4, padding: space.md, opacity: r.hidden ? 0.5 : 1 }}>
            <T weight="700">{"★".repeat(r.rating)} · {r.reviewer_name} → {r.role}</T>
            <T size={12}>{r.comment}</T>
            {!r.hidden ? <Btn small variant="ghost" testID={`admin-hide-review-${r.review_id}`} label={t("admin.delete")} onPress={() => act(`/admin/reviews/${r.review_id}`, {}, "DELETE")} /> : null}
          </Card>
        ));
      case "featured":
        return (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {["pending", "active", "rejected", "ended"].map((s) => <View key={s} style={{ flexShrink: 0 }}><Chip testID={`admin-featured-filter-${s}`} label={s[0].toUpperCase() + s.slice(1)} active={fStatus === s} onPress={() => setFStatus(s)} /></View>)}
            </ScrollView>
            <T size={12} color={colors.muted}>Drivers pay your UPI ID and send the transaction ID. Check it arrived in your bank/UPI app, then approve to feature the ride on the home screen for 7 days.</T>
            {data.length === 0 ? <Empty title={t("admin.empty")} /> : data.map((f: any) => (
              <Card key={f.feature_id} testID={`admin-featured-${f.feature_id}`} style={{ gap: 4, padding: space.md }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
                  <T weight="700" style={{ flex: 1 }}>{f.route}</T>
                  <Badge label={f.status} tone={f.status === "active" ? "success" : f.status === "pending" ? "warning" : "muted"} />
                </View>
                <T size={12} color={colors.muted}>{f.driver_name} · ride {f.date} {f.time} · {inr(f.amount)}</T>
                <T testID={`admin-featured-ref-${f.feature_id}`} size={13} weight="700">UTR: {f.payment_ref}</T>
                <T size={11} color={colors.muted}>Requested {fmtDate(f.requested_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{f.expires_at ? ` · until ${fmtDate(f.expires_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}</T>
                {f.status === "pending" ? (
                  <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.xs }}>
                    <Btn small style={{ flex: 1 }} testID={`admin-featured-approve-${f.feature_id}`} label="Payment received · Approve" onPress={() => act(`/admin/featured/${f.feature_id}/approve`, { note: "" })} />
                    <Btn small variant="outline" testID={`admin-featured-reject-${f.feature_id}`} label="Reject" onPress={() => act(`/admin/featured/${f.feature_id}/reject`, { note: "Payment not found. Please check the transaction ID." })} />
                  </View>
                ) : f.status === "active" ? (
                  <Btn small variant="ghost" testID={`admin-featured-end-${f.feature_id}`} label="End now" onPress={() => act(`/admin/featured/${f.feature_id}/end`, { note: "" })} />
                ) : null}
              </Card>
            ))}
          </>
        );
      case "routes":
        return (
          <>
            <Card style={{ gap: space.sm }}>
              <LocationField testID="admin-route-from" label={t("search.from")} value={rFrom} onChange={setRFrom} />
              <LocationField testID="admin-route-to" label={t("search.to")} value={rTo} onChange={setRTo} />
              <Field testID="admin-route-price" label={t("offer.price")} value={rPrice} onChangeText={(x) => setRPrice(x.replace(/\D/g, ""))} keyboardType="number-pad" />
              <Btn testID="admin-add-route-button" small label={t("admin.add_route")} disabled={!rFrom || !rTo || !rPrice} onPress={() => act("/admin/routes", { origin: locPayload(rFrom!), destination: locPayload(rTo!), price_hint: Number(rPrice) })} />
            </Card>
            {data.map((r: any) => (
              <Card key={r.route_id} testID={`admin-route-${r.route_id}`} style={{ flexDirection: "row", alignItems: "center", padding: space.md }}>
                <T weight="700" style={{ flex: 1 }}>{r.origin.name} → {r.destination.name} · {inr(r.price_hint)}</T>
                <Btn small variant="ghost" icon="trash-outline" testID={`admin-del-route-${r.route_id}`} label="" onPress={() => act(`/admin/routes/${r.route_id}`, {}, "DELETE")} />
              </Card>
            ))}
          </>
        );
      case "settings":
        return (
          <Card style={{ gap: space.lg }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
              <View style={{ flex: 1 }}>
                <T weight="800">{t("admin.instant_approval")}</T>
                <T size={12} color={colors.muted}>{t("admin.instant_approval_d")}</T>
              </View>
              <Switch testID="admin-instant-approval-switch" value={!!data.instant_driver_approval} onValueChange={(v) => act("/admin/settings", { instant_driver_approval: v }, "PUT")} trackColor={{ true: colors.brandTertiary, false: colors.border }} />
            </View>
            <View style={{ gap: space.sm }}>
              <T size={13} weight="600">{t("admin.cancel_hours")}</T>
              <Stepper testID="admin-cancel-hours" min={0} max={72} value={data.passenger_cancel_hours ?? 6} onChange={(v) => act("/admin/settings", { passenger_cancel_hours: v }, "PUT")} />
            </View>
            <View style={{ gap: space.sm }}>
              <T size={13} weight="600">{t("admin.driver_cancel_hours")}</T>
              <Stepper testID="admin-driver-cancel-hours" min={0} max={72} value={data.driver_cancel_hours ?? 12} onChange={(v) => act("/admin/settings", { driver_cancel_hours: v }, "PUT")} />
            </View>
            <View style={{ gap: space.sm }}>
              <T weight="800">Admin account</T>
              <Btn small variant="outline" icon="key-outline" testID="admin-change-password-button" label="Change admin password" onPress={() => router.push("/admin/change-password")} />
            </View>
            <View testID="admin-pricing-section" style={{ gap: space.sm }}>
              <T weight="800">Recommended price rules</T>
              <T size={12} color={colors.muted}>Suggested contribution per person = road km × rate for the vehicle type ÷ passenger seats + base fare (never below the minimum). Drivers can set their own price up to 1.5× the suggestion.</T>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                {["hatchback", "sedan", "suv", "muv"].map((k) => (
                  <View key={k} style={{ width: "47%" }}>
                    <Field testID={`admin-rate-${k}`} label={`${k.toUpperCase()} ₹/km`} value={mil[k] ?? ""} onChangeText={(x) => setMil({ ...mil, [k]: x.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" />
                  </View>
                ))}
                <View style={{ width: "47%" }}><Field testID="admin-base-fare" label="Base fare ₹" value={mil.base_fare ?? ""} onChangeText={(x) => setMil({ ...mil, base_fare: x.replace(/\D/g, "") })} keyboardType="number-pad" /></View>
                <View style={{ width: "47%" }}><Field testID="admin-min-fare" label="Minimum ₹" value={mil.min_fare ?? ""} onChangeText={(x) => setMil({ ...mil, min_fare: x.replace(/\D/g, "") })} keyboardType="number-pad" /></View>
              </View>
              <Btn small testID="admin-pricing-save" label={t("common.save")} onPress={() => act("/admin/settings", { pricing: { rate_per_km: Object.fromEntries(["hatchback", "sedan", "suv", "muv"].map((k) => [k, Number(mil[k])])), base_fare: Number(mil.base_fare || 0), min_fare: Number(mil.min_fare || 0) } }, "PUT")} />
            </View>
            <View style={{ gap: space.sm }}>
              <T weight="800">Featured rides</T>
              <T size={12} color={colors.muted}>Price for 7 days on the home screen, and the UPI ID drivers pay. Featuring stays closed until a UPI ID is set.</T>
              <Field testID="admin-featured-price" label="Price (₹)" value={featPrice} onChangeText={(v) => setFeatPrice(v.replace(/\D/g, ""))} keyboardType="number-pad" />
              <Field testID="admin-featured-upi" label="Your UPI ID" placeholder="travoo@upi" value={featUpi} onChangeText={setFeatUpi} autoCapitalize="none" />
              <Btn small testID="admin-featured-save" label={t("common.save")} disabled={!featPrice} onPress={() => act("/admin/settings", { featured_price: Number(featPrice), featured_upi_id: featUpi.trim() }, "PUT")} />
            </View>
            <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}>
              <Ionicons name="information-circle-outline" size={18} color={colors.muted} />
              <T size={12} color={colors.muted} style={{ flex: 1 }}>Languages: 23 enabled (22 professionally reviewed). Locations: 36 states/UTs + starter places, OpenStreetMap search for the rest.</T>
            </View>
          </Card>
        );
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <Header title="Travoo Admin Portal" back={false} right={<Btn small testID="admin-logout-button" variant="outline" icon="log-out-outline" label="Log out" onPress={async () => { await adminLogout(); router.replace("/admin/login"); }} />} />
      <View style={{ height: 56, backgroundColor: colors.surfaceSecondary, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, alignItems: "center" }}>
          {TABS.map((k) => <Chip key={k} testID={`admin-tab-${k}`} label={TAB_LABEL[k] ?? t(`admin.${k}`)} active={tab === k} onPress={() => setTab(k)} />)}
        </ScrollView>
      </View>
      <ScrollView testID="admin-content" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}>{body()}</ScrollView>
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <Pressable testID="admin-doc-preview" onPress={() => setPreview(null)} style={{ flex: 1, backgroundColor: colors.surfaceInverse, alignItems: "center", justifyContent: "center", padding: space.lg }}>
          {preview ? <Image source={{ uri: preview }} style={{ width: "100%", height: "80%" }} contentFit="contain" /> : null}
          <T color={colors.onSurfaceInverse} weight="700">{t("common.close")}</T>
        </Pressable>
      </Modal>
      <Modal visible={!!reviewDriver} transparent animationType="slide" onRequestClose={() => setReviewDriver(null)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim }} onPress={() => setReviewDriver(null)} />
        <View style={{ backgroundColor: colors.surfaceSecondary, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md, maxHeight: "90%" }}>
          <ScrollView>
            <T size={20} weight="800" center>Legal Document Review</T>
            <T size={12} color={colors.muted} center>Driver: {reviewDriver?.name} ({reviewDriver?.email})</T>
            
            <Card style={{ gap: space.md }}>
              <T weight="700">Document Validation Checklist</T>
              
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <Switch value={validationChecks.licence_expiry_valid} onValueChange={(v) => setValidationChecks({ ...validationChecks, licence_expiry_valid: v })} trackColor={{ true: colors.success, false: colors.border }} />
                <T>Licence expiry valid (till {reviewDriver?.documents?.licence_expiry})</T>
              </View>
              
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <Switch value={validationChecks.rc_matches_vehicle} onValueChange={(v) => setValidationChecks({ ...validationChecks, rc_matches_vehicle: v })} trackColor={{ true: colors.success, false: colors.border }} />
                <T>RC matches vehicle ({reviewDriver?.documents?.vehicle_name})</T>
              </View>
              
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <Switch value={validationChecks.profile_matches_licence} onValueChange={(v) => setValidationChecks({ ...validationChecks, profile_matches_licence: v })} trackColor={{ true: colors.success, false: colors.border }} />
                <T>Profile photo matches licence</T>
              </View>
              
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <Switch value={validationChecks.documents_clear} onValueChange={(v) => setValidationChecks({ ...validationChecks, documents_clear: v })} trackColor={{ true: colors.success, false: colors.border }} />
                <T>All documents clear and readable</T>
              </View>
              
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <Switch value={validationChecks.vehicle_verified} onValueChange={(v) => setValidationChecks({ ...validationChecks, vehicle_verified: v })} trackColor={{ true: colors.success, false: colors.border }} />
                <T>Vehicle details verified</T>
              </View>
            </Card>
            
            <Card style={{ gap: space.sm }}>
              <T weight="700">Document Details</T>
              <T size={12}>Legal Name: {reviewDriver?.documents?.legal_name}</T>
              <T size={12}>Licence No: {reviewDriver?.documents?.licence_no}</T>
              <T size={12}>Licence Expiry: {reviewDriver?.documents?.licence_expiry}</T>
              <T size={12}>RC No: {reviewDriver?.documents?.rc_no}</T>
              <T size={12}>Vehicle: {reviewDriver?.documents?.vehicle_name}</T>
              <T size={12}>Phone: {reviewDriver?.documents?.phone}</T>
            </Card>
            
            <Card style={{ gap: space.md }}>
              <T weight="700">Government Source Verification</T>
              <T size={12} color={colors.muted}>Verify documents through official government sources</T>
              
              <View style={{ gap: space.sm }}>
                <T size={13} weight="700">Parivahan (Official Government Portal)</T>
                <T size={12} color={colors.muted}>Manually verify licence details on the official Parivahan portal</T>
                {reviewDriver?.documents?.licence_no ? (
                  <Btn variant="outline" icon="globe-outline" label="Open Parivahan Portal" onPress={() => checkParivahan(reviewDriver.documents.licence_no)} />
                ) : (
                  <T size={12} color={colors.brandTertiary}>Licence number required</T>
                )}
              </View>
              
              <View style={{ gap: space.sm }}>
                <T size={13} weight="700">DigiLocker Integration</T>
                <T size={12} color={colors.muted}>Official digital document locker (requires government approval)</T>
                <Btn variant="outline" icon="lock-closed-outline" label="Check DigiLocker Status" onPress={checkDigilocker} />
                {digilockerStatus && (
                  <View style={{ gap: space.xs }}>
                    <T size={11} color={digilockerStatus.enabled ? colors.success : colors.brandTertiary}>
                      Status: {digilockerStatus.enabled ? "Enabled" : "Disabled"}
                    </T>
                    <T size={11} color={colors.muted}>{digilockerStatus.message}</T>
                  </View>
                )}
              </View>
              
              <View style={{ backgroundColor: colors.surfaceTertiary, padding: space.sm, borderRadius: radius.md }}>
                <T size={11} color={colors.muted} center>
                  <Ionicons name="information-circle" size={12} color={colors.brandPrimary} /> 
                  Government verification requires manual review on official portals. Do not scrape or bypass authentication.
                </T>
              </View>
            </Card>
            
            <Card style={{ gap: space.sm }}>
              <T weight="700">Vehicles</T>
              {reviewDriver?.vehicles?.map((v: any) => (
                <T key={v.vehicle_id} size={12}>{v.make} {v.model} ({v.reg_no}) - {v.vtype}</T>
              ))}
            </Card>
            
            <Field placeholder="Additional review notes" value={note} onChangeText={setNote} multiline numberOfLines={3} />
            
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <Btn style={{ flex: 1 }} label="Approve" onPress={() => { act(`/admin/drivers/${reviewDriver.user_id}/review`, { decision: "approved", note }); setReviewDriver(null); }} />
              <Btn style={{ flex: 1 }} variant="danger" label="Reject" onPress={() => { act(`/admin/drivers/${reviewDriver.user_id}/review`, { decision: "rejected", note }); setReviewDriver(null); }} />
              <Btn style={{ flex: 1 }} variant="outline" label="Resubmit" onPress={() => { act(`/admin/drivers/${reviewDriver.user_id}/review`, { decision: "resubmit", note }); setReviewDriver(null); }} />
            </View>
            
            <Btn variant="ghost" label="Cancel" onPress={() => setReviewDriver(null)} />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
