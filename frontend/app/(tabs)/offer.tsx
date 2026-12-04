import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Switch, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Loc, locPayload } from "@/src/api";
import { useAuth } from "@/src/auth";
import { DateField } from "@/src/components/Calendar";
import { formatClock } from "@/src/components/ClockTimePicker";
import { TimeChips, isoDate } from "@/src/components/DateChips";
import { LocationField, LocationSearchModal } from "@/src/components/LocationField";
import { MapPicker } from "@/src/components/MapPicker";
import { NearbyChips } from "@/src/components/NearbyChips";
import { OsmMap } from "@/src/components/OsmMap";
import { fmtDur } from "@/src/components/RideCard";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Empty, Field, Loading, Stepper, T, space } from "@/src/components/ui";
import { inr, useI18n } from "@/src/i18n";
import { usesNativeTabs } from "@/src/navigation";
import { useTheme } from "@/src/theme";

const km = (a: Loc, b: Loc) => {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};

export default function OfferScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { user, refresh } = useAuth();
  const router = useRouter();
  const { request_id } = useLocalSearchParams<{ request_id?: string }>();
  const toast = useToast();
  const [vehicles, setVehicles] = useState<any[] | null>(null);
  const [o, setO] = useState<Loc | null>(null);
  const [d, setD] = useState<Loc | null>(null);
  const [stops, setStops] = useState<Loc[]>([]);
  const [routeCities, setRouteCities] = useState<Loc[]>([]);
  const [stopOpen, setStopOpen] = useState(false);
  const [pickup, setPickup] = useState("");
  const [drop, setDrop] = useState("");
  const [date, setDate] = useState<string | null>(isoDate(new Date(Date.now() + 86400000)));
  const [time, setTime] = useState("08:00");
  const [seats, setSeats] = useState(3);
  const [price, setPrice] = useState("");
  const [vid, setVid] = useState<string | null>(null);
  const [instant, setInstant] = useState(true);
  const [notes, setNotes] = useState("");
  const [caps] = useState<Record<string, number>>({ hatchback: 3, sedan: 3, suv: 8, muv: 8, other: 3 });
  const [rules, setRules] = useState<{ rate_per_km: Record<string, number>; base_fare: number; min_fare: number; max_price_factor: number } | null>(null);
  const [priceTouched, setPriceTouched] = useState(false);
  const [pin, setPin] = useState<{ kind: "pickup" | "drop" } | null>(null);
  const [pickupPin, setPickupPin] = useState<{ lat: number; lng: number } | null>(null);
  const [dropPin, setDropPin] = useState<{ lat: number; lng: number } | null>(null);
  const [routes, setRoutes] = useState<{ source: string; routes: any[] } | null>(null);
  const [choice, setChoice] = useState(0);
  const road = routes?.routes[choice] ? { ...routes.routes[choice], source: routes.source.startsWith("osrm") ? "osrm" : "estimate" } : null;
  const [retOn, setRetOn] = useState(false);
  const [retDate, setRetDate] = useState<string | null>(null);
  const [retTime, setRetTime] = useState("17:00");
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useFocusEffect(
    useCallback(() => {
      refresh();
      api("/driver/profile").then((r) => {
        setVehicles(r.vehicles);
        if (r.vehicles[0]) setVid((v) => v ?? r.vehicles[0].vehicle_id);
      }).catch(() => setVehicles([]));
    }, [refresh]),
  );

  // Pre-fill Offer a Ride when driver taps "Offer a Ride" on a passenger demand notification
  useEffect(() => {
    if (!request_id) return;
    api(`/ride-requests/${request_id}/driver-view`)
      .then((req) => {
        if (req.origin) setO(req.origin);
        if (req.destination) setD(req.destination);
        if (req.pickup_address) setPickup(req.pickup_address);
        if (req.drop_address) setDrop(req.drop_address);
        if (req.date) setDate(req.date);
        if (req.time) setTime(req.time);
        if (req.seats) setSeats(Math.max(1, Math.min(8, Number(req.seats))));
        if (req.preferred_price) {
          setPrice(String(req.preferred_price));
          setPriceTouched(true);
        }
        toast("Pre-filled from passenger ride request — review & edit before publishing");
      })
      .catch(() => {});
  }, [request_id, toast]);

  const est = useMemo(() => {
    if (!o || !d) return null;
    const pts = [o, ...stops, d];
    let dist = 0;
    for (let i = 0; i < pts.length - 1; i++) dist += km(pts[i], pts[i + 1]);
    const real = routes?.source.startsWith("osrm") ? routes.routes[choice] : null;
    const road = real?.distance_km ?? Math.round(dist * 1.3);
    const mins = (real?.duration_min ?? Math.round((road / 55) * 60)) + stops.length * 10;
    const [h, m] = time.split(":").map(Number);
    const tot = h * 60 + m + mins;
    return { road, mins, arrival: `${String(Math.floor(tot / 60) % 24).padStart(2, "0")}:${String(tot % 60).padStart(2, "0")}` };
  }, [o, d, stops, time, routes, choice]);

  const veh0 = vehicles?.find((v) => v.vehicle_id === vid);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pinInitial = useMemo(() => (pin?.kind === "drop" ? dropPin ?? (d ? { lat: d.lat, lng: d.lng } : null) : pickupPin ?? (o ? { lat: o.lat, lng: o.lng } : null)), [pin]);
  const maxSeats = veh0 ? Math.min(veh0.seats, caps[veh0.vtype] ?? 3) : 3;
  useEffect(() => {
    setSeats((s) => Math.min(Math.max(1, s), maxSeats));
  }, [maxSeats]);
  useEffect(() => {
    setChoice(0);
    if (!o || !d) return setRoutes(null);
    const pts = [o, ...stops, d].map((p) => `${p.lat},${p.lng}`).join(";");
    api(`/geo/route?points=${pts}`).then(setRoutes).catch(() => setRoutes(null));
  }, [o, d, stops]);
  useEffect(() => {
    if (!o || !d) return setRouteCities([]);
    api<{ cities: Loc[] }>(`/geo/route-cities?from_lat=${o.lat}&from_lng=${o.lng}&to_lat=${d.lat}&to_lng=${d.lng}`)
      .then((r) => setRouteCities(r.cities ?? []))
      .catch(() => setRouteCities([]));
  }, [o, d]);
  useEffect(() => {
    api("/settings").then((s) => setRules(s.pricing)).catch(() => {});
  }, []);

  // Suggested contribution per person: road km x vehicle-category rate / passenger seats (+ base fare), set by Travoo admin
  const cost = useMemo(() => {
    const km = road?.distance_km ?? est?.road;
    if (!km || !seats || !rules) return null;
    const rate = rules.rate_per_km[veh0?.vtype ?? "sedan"] ?? rules.rate_per_km.sedan;
    const rec = Math.max(rules.min_fare, Math.round((km * rate) / seats + rules.base_fare));
    return { km, rate, rec, max: Math.max(rec, Math.round(rec * rules.max_price_factor)) };
  }, [road, est, seats, rules, veh0?.vtype]);
  useEffect(() => {
    if (cost && !priceTouched) setPrice(String(cost.rec));
  }, [cost?.rec, priceTouched]); // eslint-disable-line react-hooks/exhaustive-deps

  const bottom = (usesNativeTabs ? insets.bottom : 0) + space.xl;
  if (!user || vehicles === null) return <Loading />;

  if (user.driver_status !== "approved") {
    const review = user.driver_status === "under_review";
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface, paddingTop: insets.top + space.xl, padding: space.lg, justifyContent: "center" }}>
        <Empty
          icon={review ? "hourglass-outline" : "shield-checkmark-outline"}
          title={review ? t("offer.under_review") : t("offer.need_verify")}
          body={review ? t(`verify.status.${user.driver_status}`) : t("offer.need_verify_d")}
          action={<Btn testID="offer-verify-button" label={review ? t("profile.verification") : t("offer.verify_btn")} onPress={() => router.push("/driver")} style={{ marginTop: space.md, alignSelf: "stretch" }} />}
        />
      </View>
    );
  }
  if (!vehicles.length)
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface, padding: space.lg, justifyContent: "center" }}>
        <Empty icon="car-outline" title={t("offer.need_vehicle")} action={<Btn testID="offer-add-vehicle-button" label={t("vehicle.add")} onPress={() => router.push("/driver")} style={{ marginTop: space.md, alignSelf: "stretch" }} />} />
      </View>
    );

  const validate = () => {
    if (!o || !d) return t("search.pick_both");
    if (!pickup.trim()) return `${t("offer.pickup")} *`;
    if (!drop.trim()) return `${t("offer.drop")} *`;
    if (!date) return `${t("offer.date")} *`;
    if (!Number(price) || Number(price) < 50) return `${t("offer.price")} * (min ₹50)`;
    return "";
  };

  const publish = async () => {
    setBusy(true);
    setErr("");
    try {
      const trip = await api("/trips", {
        body: { origin: locPayload(o!), destination: locPayload(d!), stops: stops.map(locPayload), pickup_point: pickup.trim(), drop_point: drop.trim(), date, time, seats, price: Number(price), vehicle_id: vid, instant_booking: instant, notes: notes.trim(),
          route_choice: stops.length ? 0 : choice,
          pickup_pin: pickupPin, drop_pin: dropPin,
          return_date: retOn ? retDate ?? date : null, return_time: retOn ? retTime : null },
      });
      toast(t("offer.published"));
      setPreview(false);
      setO(null); setD(null); setStops([]); setPickup(""); setDrop(""); setPrice(""); setNotes(""); setPickupPin(null); setDropPin(null); setPriceTouched(false);
      router.push(`/trip/${trip.trip_id}`);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const veh = vehicles.find((v) => v.vehicle_id === vid);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, paddingBottom: space.md, backgroundColor: colors.surfaceSecondary, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <T size={22} weight="800">{t("offer.title")}</T>
      </View>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: bottom }}>
        {preview && est ? (
          <Card testID="offer-preview-card" style={{ gap: space.md }}>
            <Badge label={t("offer.preview")} tone="warning" />
            <T size={18} weight="800">{o!.name} → {d!.name}</T>
            <T color={colors.muted}>{date} · {time} → {est.arrival} ({t("ride.est")})</T>
            <T color={colors.muted}>{t("trip.pickup")}: {pickup}</T>
            <T color={colors.muted}>{t("trip.drop")}: {drop}</T>
            {stops.length ? <T color={colors.muted}>{t("trip.stops")}: {stops.map((s) => s.name).join(", ")}</T> : null}
            <T color={colors.muted}>{veh?.make} {veh?.model} · {veh?.vtype?.toUpperCase()} · {veh?.ac ? t("ride.ac") : t("ride.nonac")}</T>
            <T color={colors.muted}>~{est.road} km · {fmtDur(est.mins)}</T>
            {cost ? (
              <View testID="offer-preview-suggestion" style={{ gap: 2, backgroundColor: colors.surfaceTertiary, borderRadius: 12, padding: space.md }}>
                <T size={13} color={colors.muted}>{t("offer.suggested_label")}: {inr(cost.rec)} {t("offer.per_person_short")}</T>
              </View>
            ) : null}
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <T weight="700">{seats} × {inr(Number(price))}</T>
              <T testID="offer-max-earnings" weight="800" color={colors.brandPrimary}>{inr(seats * Number(price))}</T>
            </View>
            <T size={12} color={colors.muted}>{t("offer.max_earn")} · {t("earn.no_commission")}</T>
            {err ? <T testID="offer-error" color={colors.error}>{err}</T> : null}
            <Btn testID="offer-publish-button" label={t("offer.publish")} icon="checkmark-circle" onPress={publish} loading={busy} />
            <Btn testID="offer-edit-button" variant="ghost" label={t("common.back")} onPress={() => setPreview(false)} />
          </Card>
        ) : (
          <>
            <Card style={{ paddingVertical: space.sm, gap: 0 }}>
              <LocationField testID="offer-origin-field" label={t("offer.origin")} value={o} onChange={setO} icon="radio-button-on" />
              <View style={{ height: 1, backgroundColor: colors.divider }} />
              <LocationField testID="offer-dest-field" label={t("offer.dest")} value={d} onChange={setD} icon="location" />
            </Card>
            {o && d && routes ? (
              <View style={{ gap: space.sm }}>
                <OsmMap testID="offer-route-map"
                  markers={[
                    ...[o, ...stops, d].map((p, i, a) => ({ lat: p.lat, lng: p.lng, label: p.name, color: i === 0 ? colors.brandPrimary : i === a.length - 1 ? colors.brandTertiary : colors.muted })),
                    ...(pickupPin ? [{ ...pickupPin, label: pickup || t("trip.pickup"), color: colors.success }] : []),
                    ...(dropPin ? [{ ...dropPin, label: drop || t("trip.drop"), color: colors.error }] : []),
                  ]}
                  lines={routes.routes.map((r, i) => ({ coords: r.geometry, id: i, color: i === choice ? colors.brandPrimary : colors.borderStrong, width: i === choice ? 6 : 4, dashed: !routes.source.startsWith("osrm") })).sort((a, b) => Number(a.id === choice) - Number(b.id === choice))}
                  onLinePress={setChoice} />
                {est ? (
                  <View testID="offer-route-summary" style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                    <Ionicons name="speedometer-outline" size={18} color={colors.brandPrimary} />
                    <T weight="800" style={{ flex: 1 }}>{t("offer.route_summary", { km: est.road, dur: fmtDur(est.mins) })}</T>
                    <Badge label={road?.source === "osrm" ? "OpenStreetMap" : t("ride.est")} tone={road?.source === "osrm" ? "success" : "warning"} />
                  </View>
                ) : null}
                {routes.routes.length > 1 ? (
                  <View style={{ gap: space.xs }}>
                    <T size={13} weight="600" color={colors.muted}>{t("geo.routes")}</T>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                      {routes.routes.map((r, i) => (
                        <Chip key={i} testID={`offer-route-${i}`} active={i === choice} icon="git-branch-outline" label={`${t("geo.route_n", { n: i + 1 })} · ${r.distance_km} km · ${fmtDur(r.duration_min)}${r.via?.[0] ? ` · ${r.via[0]}` : ""}`} onPress={() => setChoice(i)} />
                      ))}
                    </View>
                  </View>
                ) : road?.via?.length ? <T size={12} color={colors.muted}>{t("geo.via")} {road.via.join(", ")}</T> : null}
              </View>
            ) : null}
            <Field testID="offer-pickup-input" label={t("offer.pickup")} value={pickup} onChangeText={setPickup} placeholder="e.g. Silk Board Junction, Gate 2" />
            {o ? <Btn small variant="outline" icon={pickupPin ? "checkmark-circle" : "pin-outline"} testID="offer-pickup-pin-button" label={pickupPin ? t("offer.pickup_pinned") : t("offer.pin_on_map")} onPress={() => setPin({ kind: "pickup" })} style={{ alignSelf: "flex-start" }} /> : null}
            <NearbyChips loc={o} onPick={setPickup} testID="offer-pickup-nearby" />
            <Field testID="offer-drop-input" label={t("offer.drop")} value={drop} onChangeText={setDrop} placeholder="e.g. Koyambedu Bus Terminus" />
            {d ? <Btn small variant="outline" icon={dropPin ? "checkmark-circle" : "pin-outline"} testID="offer-drop-pin-button" label={dropPin ? t("offer.drop_pinned") : t("offer.pin_on_map")} onPress={() => setPin({ kind: "drop" })} style={{ alignSelf: "flex-start" }} /> : null}
            <NearbyChips loc={d} onPick={setDrop} testID="offer-drop-nearby" />
            <View style={{ gap: space.sm }}>
              <T size={13} weight="600" color={colors.muted}>{t("offer.stops")}</T>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                {stops.map((s, i) => (
                  <Chip key={s.loc_id} testID={`offer-stop-${i}`} icon="close" label={s.name} active onPress={() => setStops(stops.filter((_, j) => j !== i))} />
                ))}
                {stops.length < 6 ? <Chip testID="offer-add-stop-button" icon="add" label={t("offer.add_stop")} onPress={() => setStopOpen(true)} /> : null}
              </View>
            </View>
            <View style={{ gap: space.xs }}>
              <DateField testID="offer-date" label={t("offer.date")} value={date} onChange={setDate} />
            </View>
            <View style={{ gap: space.xs }}>
              <T size={13} weight="600" color={colors.muted}>{t("offer.time")}{est ? `  ·  ${t("offer.est_arrival")}: ${formatClock(est.arrival)}` : ""}</T>
              <TimeChips testID="offer-time" value={time} onChange={setTime} />
            </View>
            <View style={{ gap: space.xs }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <T weight="600">{t("offer.seats")}</T>
                <Stepper testID="offer-seats" value={seats} max={maxSeats} onChange={setSeats} />
              </View>
              {veh ? <T testID="offer-seat-limit" size={12} color={colors.muted}>{t("offer.seat_limit", { type: (veh.vtype ?? "").toUpperCase(), n: maxSeats })}</T> : null}
            </View>
            <Card testID="offer-price-suggestion" style={{ gap: space.sm }}>
              <T weight="800">{t("offer.suggested_title")}</T>
              {cost ? (
                <>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm }}>
                    <T testID="offer-recommended" size={22} weight="800" color={colors.brandPrimary} style={{ flex: 1 }}>{inr(cost.rec)} <T size={13} color={colors.muted}>{t("offer.per_person_short")}</T></T>
                    {priceTouched ? <Btn small variant="outline" label={t("v2.use_recommended")} onPress={() => { setPriceTouched(false); setPrice(String(cost.rec)); }} testID="offer-use-recommended" /> : null}
                  </View>
                  <T size={11} color={colors.muted}>{t("offer.suggested_note", { km: cost.km, n: cost.max })}</T>
                </>
              ) : <T size={12} color={colors.muted}>{t("offer.suggested_wait")}</T>}
            </Card>
            <Field testID="offer-price-input" label={t("offer.your_price_pp")} value={price} onChangeText={(v) => { setPriceTouched(true); setPrice(v.replace(/\D/g, "")); }} keyboardType="number-pad" placeholder="700" />
            {cost && Number(price) > cost.max ? <T testID="offer-over-cap" size={12} color={colors.error}>{t("v2.over_cap", { n: cost.max })}</T> : null}
            {Number(price) ? <T size={13} color={colors.brandPrimary} weight="700">{t("offer.max_earn")}: {inr(seats * Number(price))}</T> : null}
            <View style={{ gap: space.sm }}>
              <T size={13} weight="600" color={colors.muted}>{t("offer.vehicle")}</T>
              {vehicles.map((v) => (
                <Pressable key={v.vehicle_id} testID={`offer-vehicle-${v.vehicle_id}`} onPress={() => setVid(v.vehicle_id)} style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: 12, borderWidth: vid === v.vehicle_id ? 2 : 1, borderColor: vid === v.vehicle_id ? colors.brandPrimary : colors.border, backgroundColor: colors.surfaceSecondary }}>
                  <Ionicons name="car-sport" size={22} color={colors.brandPrimary} />
                  <View style={{ flex: 1 }}>
                    <T weight="700">{v.make} {v.model}</T>
                    <T size={12} color={colors.muted}>{v.reg_no} · {(v.vtype ?? "").toUpperCase()} · {Math.min(v.seats, caps[v.vtype] ?? 3)} {t("vehicle.passenger_seats").toLowerCase()} · {v.ac ? t("ride.ac") : t("ride.nonac")}</T>
                  </View>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
              <T weight="600" style={{ flex: 1 }}>{t("offer.instant")}</T>
              <Switch testID="offer-instant-switch" value={instant} onValueChange={setInstant} trackColor={{ true: colors.brandPrimary, false: colors.border }} />
            </View>
            <Field testID="offer-notes-input" label={t("offer.notes")} value={notes} onChangeText={setNotes} multiline maxLength={500} />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
              <T weight="600" style={{ flex: 1 }}>{t("v2.return_trip")}</T>
              <Switch testID="offer-return-switch" value={retOn} onValueChange={setRetOn} trackColor={{ true: colors.brandPrimary, false: colors.border }} />
            </View>
            {retOn ? (
              <>
                <DateField testID="offer-return-date" label={t("v2.return_date")} value={retDate ?? date} onChange={setRetDate} />
                <T size={13} weight="600" color={colors.muted}>{t("v2.return_time")}</T>
                <TimeChips testID="offer-return-time" value={retTime} onChange={setRetTime} />
              </>
            ) : null}
            {err ? <T testID="offer-error" color={colors.error}>{err}</T> : null}
            <Btn testID="offer-preview-button" label={t("offer.preview")} icon="eye-outline" onPress={() => { const v = validate(); if (v) setErr(v); else { setErr(""); setPreview(true); } }} />
          </>
        )}
      </KeyboardAwareScrollView>
      <LocationSearchModal
        visible={stopOpen}
        title={t("offer.add_stop")}
        suggested={routeCities.filter((c) => !stops.some((s) => s.loc_id === c.loc_id || s.name.toLowerCase() === c.name.toLowerCase()))}
        suggestedTitle="Main cities along your route"
        onClose={() => setStopOpen(false)}
        onSelect={(l) => { setStops([...stops, l]); setStopOpen(false); }}
      />
      <MapPicker visible={!!pin} title={pin?.kind === "drop" ? t("offer.drop") : t("offer.pickup")}
        initial={pinInitial}
        onClose={() => setPin(null)}
        onConfirm={(l) => {
          const label = [l.name, l.district].filter(Boolean).join(", ");
          if (pin?.kind === "drop") { setDropPin({ lat: l.lat, lng: l.lng }); setDrop(label); } else { setPickupPin({ lat: l.lat, lng: l.lng }); setPickup(label); }
          setPin(null);
        }} />
    </View>
  );
}
