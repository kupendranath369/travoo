import Ionicons from "@react-native-vector-icons/ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Switch, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Loc, locPayload } from "@/src/api";
import { DateField } from "@/src/components/Calendar";
import { isoDate, TimeChips } from "@/src/components/DateChips";
import { LocationField } from "@/src/components/LocationField";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Field, Header, Stepper, T, space } from "@/src/components/ui";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";

const FLEX_OPTIONS: [number, string][] = [
  [60, "±1 hr"],
  [120, "±2 hrs"],
  [180, "±3 hrs"],
  [360, "±6 hrs"],
];

export default function RequestRideScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { fmtDate, fmtTime } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const p = useLocalSearchParams<{ from?: string; to?: string; date?: string; seats?: string; edit?: string }>();

  const [editId, setEditId] = useState<string | null>(null);
  const [from, setFrom] = useState<Loc | null>(null);
  const [to, setTo] = useState<Loc | null>(null);
  const [pickupAddress, setPickupAddress] = useState("");
  const [dropAddress, setDropAddress] = useState("");
  const [date, setDate] = useState<string | null>(isoDate(new Date(Date.now() + 86400000)));
  const [time, setTime] = useState("09:00");
  const [flexible, setFlexible] = useState(true);
  const [flexMins, setFlexMins] = useState(180);
  const [seats, setSeats] = useState(1);
  const [preferredPrice, setPreferredPrice] = useState("");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [created, setCreated] = useState<any | null>(null);

  useEffect(() => {
    if (p.edit) {
      try {
        const req = JSON.parse(p.edit);
        setEditId(req.request_id);
        setFrom(req.origin);
        setTo(req.destination);
        setPickupAddress(req.pickup_address || req.origin?.name || "");
        setDropAddress(req.drop_address || req.destination?.name || "");
        setDate(req.date || isoDate(new Date(Date.now() + 86400000)));
        setTime(req.time || "09:00");
        setFlexible(Boolean(req.flexible_time));
        setFlexMins(req.flex_window_minutes || 180);
        setSeats(Number(req.seats || 1));
        setPreferredPrice(req.preferred_price ? String(req.preferred_price) : "");
        setInstructions(req.instructions || "");
        return;
      } catch {}
    }
    if (p.from) {
      try {
        const f = JSON.parse(p.from);
        setFrom(f);
        setPickupAddress((prev) => prev || f.address || f.name || "");
      } catch {}
    }
    if (p.to) {
      try {
        const t = JSON.parse(p.to);
        setTo(t);
        setDropAddress((prev) => prev || t.address || t.name || "");
      } catch {}
    }
    if (p.date) setDate(p.date);
    if (p.seats) setSeats(Math.max(1, Math.min(8, Number(p.seats) || 1)));
  }, [p.from, p.to, p.date, p.seats, p.edit]);

  const submit = async () => {
    if (!from || !to) return setErr("Please select both Leaving from and Going to locations.");
    if (from.loc_id === to.loc_id) return setErr("Pickup and destination must be different.");
    if (!date) return setErr("Please choose a journey date.");
    const priceNum = preferredPrice.trim() ? parseInt(preferredPrice.trim(), 10) : null;
    if (preferredPrice.trim() && (Number.isNaN(priceNum) || (priceNum ?? 0) < 10)) {
      return setErr("Enter a valid preferred price per passenger (at least ₹10) or leave it blank.");
    }
    setErr("");
    setBusy(true);
    try {
      if (editId) {
        await api(`/ride-requests/${editId}`, {
          method: "PUT",
          body: {
            pickup_address: pickupAddress.trim() || from.name,
            drop_address: dropAddress.trim() || to.name,
            date,
            time,
            flexible_time: flexible,
            flex_window_minutes: flexMins,
            seats,
            preferred_price: priceNum,
            instructions: instructions.trim(),
          },
        });
        toast("Ride request updated");
        router.replace("/bookings?tab=requests");
      } else {
        const r = await api("/ride-requests", {
          body: {
            origin: locPayload(from),
            destination: locPayload(to),
            pickup_address: pickupAddress.trim() || from.name,
            drop_address: dropAddress.trim() || to.name,
            date,
            time,
            flexible_time: flexible,
            flex_window_minutes: flexMins,
            seats,
            preferred_price: priceNum,
            instructions: instructions.trim(),
          },
        });
        setCreated(r);
      }
    } catch (e: any) {
      setErr(e.message || "Could not submit ride request");
    }
    setBusy(false);
  };

  if (created) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface }}>
        <Header title="Ride Request" />
        <View style={{ flex: 1, padding: space.lg, justifyContent: "center", gap: space.lg }}>
          <Card testID="request-ride-confirmation" style={{ alignItems: "center", gap: space.md, paddingVertical: space.xl }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.successSoft, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="checkmark-circle" size={44} color={colors.success} />
            </View>
            <T size={20} weight="800" center>Ride Request Created</T>
            <T testID="request-ride-confirm-msg" size={14} color={colors.muted} center>
              Your ride request has been created. We will notify you when a matching ride becomes available.
            </T>
            <View style={{ width: "100%", padding: space.md, borderRadius: 12, backgroundColor: colors.surfaceTertiary, gap: 4 }}>
              <T weight="800">{created.origin.name} → {created.destination.name}</T>
              <T size={13} color={colors.muted}>{fmtDate(created.date)} · {fmtTime(created.time)}{created.flexible_time ? " (Flexible)" : ""} · {created.seats} passenger{created.seats > 1 ? "s" : ""}</T>
              <View style={{ flexDirection: "row", gap: space.sm, marginTop: 4 }}>
                <Badge label={created.status === "ride_found" ? `${created.matching_count} Matching Ride(s) Found` : "Active Request"} tone={created.status === "ride_found" ? "success" : "info"} />
              </View>
            </View>
            <T size={12} color={colors.muted} center>
              This is a ride request, not a confirmed booking. You will never be charged for creating a request.
            </T>
          </Card>
          <Btn testID="request-view-mine" icon="list-outline" label="View My Requests" onPress={() => router.replace("/bookings?tab=requests")} />
          <Btn testID="request-back-home" variant="outline" icon="home-outline" label="Back to Home" onPress={() => router.replace("/")} />
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <Header title={editId ? "Edit Ride Request" : "Request a Ride"} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }}>
        <Card style={{ gap: space.sm }}>
          <T weight="800">Route</T>
          <LocationField
            testID="req-from-field"
            label="Leaving from"
            value={from}
            onChange={(l) => { setFrom(l); if (!pickupAddress) setPickupAddress(l.address || l.name); }}
            icon="radio-button-on"
          />
          <LocationField
            testID="req-to-field"
            label="Going to"
            value={to}
            onChange={(l) => { setTo(l); if (!dropAddress) setDropAddress(l.address || l.name); }}
            icon="location"
          />
          <Field testID="req-pickup-address" label="Exact pickup location" value={pickupAddress} onChangeText={setPickupAddress} placeholder="Bus stand, metro station, landmark..." />
          <Field testID="req-drop-address" label="Exact drop location" value={dropAddress} onChangeText={setDropAddress} placeholder="Junction, circle, college gate..." />
        </Card>

        <Card style={{ gap: space.md }}>
          <T weight="800">Date &amp; Time</T>
          <DateField testID="req-date" label="Journey date" value={date} onChange={setDate} />
          <T size={13} weight="600" color={colors.muted}>Preferred departure time</T>
          <TimeChips testID="req-time" value={time} onChange={setTime} />
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: space.xs }}>
            <View style={{ flex: 1, paddingRight: space.md }}>
              <T weight="700">Flexible departure time</T>
              <T size={12} color={colors.muted}>Get notified for rides around your preferred time</T>
            </View>
            <Switch testID="req-flexible-toggle" value={flexible} onValueChange={setFlexible} trackColor={{ true: colors.brandPrimary }} />
          </View>
          {flexible ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {FLEX_OPTIONS.map(([m, lbl]) => (
                <Chip key={m} testID={`req-flex-${m}`} label={lbl} active={flexMins === m} onPress={() => setFlexMins(m)} />
              ))}
            </View>
          ) : null}
        </Card>

        <Card style={{ gap: space.md }}>
          <T weight="800">Passengers &amp; Preferences</T>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <T weight="600">Number of passengers</T>
            <Stepper testID="req-passengers" value={seats} min={1} max={8} onChange={setSeats} />
          </View>
          <Field
            testID="req-preferred-price"
            label="Preferred price per passenger (optional, ₹)"
            value={preferredPrice}
            onChangeText={(x) => setPreferredPrice(x.replace(/\D/g, ""))}
            placeholder="e.g. 350"
            keyboardType="number-pad"
            maxLength={5}
          />
          <Field
            testID="req-instructions"
            label="Additional travel instructions (optional)"
            value={instructions}
            onChangeText={setInstructions}
            placeholder="Luggage details, preferred pickup landmark..."
            multiline
            maxLength={400}
          />
        </Card>

        {err ? <T testID="req-error" color={colors.error} weight="700">{err}</T> : null}
        <Btn testID="req-submit-button" icon="notifications-outline" label={editId ? "Save Changes" : "Submit Ride Request"} loading={busy} onPress={submit} />
      </KeyboardAwareScrollView>
    </View>
  );
}
