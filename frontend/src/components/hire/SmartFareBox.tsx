import Ionicons from "@react-native-vector-icons/ionicons";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from "react-native";

import { api, Loc, locPayload } from "@/src/api";
import { fmtDur } from "@/src/components/RideCard";
import { Btn, Card, T, radius, space } from "@/src/components/ui";
import { inr } from "@/src/i18n";
import { useTheme } from "@/src/theme";

type VehicleOption = {
  category: string;
  label: string;
  seats: number;
  rate_per_km: number;
  recommended_fare: number;
};

type SmartEstimate = {
  service: "rent" | "book";
  recommended_fare: number;
  min_offer: number;
  max_offer: number;
  increment: number;
  distance_km: number;
  billable_km?: number;
  duration_min: number;
  breakdown: Record<string, number>;
  vehicle_options: VehicleOption[];
};

const CAT_ICON: Record<string, any> = {
  hatchback: "car-outline",
  sedan: "car-sport-outline",
  suv: "car",
  muv: "bus-outline",
  premium: "diamond-outline",
};

export function SmartFareBox({
  service,
  serviceType,
  pickup,
  dest,
  time,
  hours,
  days,
  vehicleCategory,
  onSelectVehicle,
  onSubmitOffer,
  submitting,
  afterRecommended,
}: {
  service: "rent" | "book";
  serviceType: string;
  pickup: Loc | null;
  dest: Loc | null;
  time: string;
  hours: number;
  days: number;
  vehicleCategory: string;
  onSelectVehicle: (cat: string) => void;
  onSubmitOffer: (offerRs: number) => void;
  submitting: boolean;
  afterRecommended?: React.ReactNode;
}) {
  const { colors } = useTheme();
  const [est, setEst] = useState<SmartEstimate | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [offerStr, setOfferStr] = useState("");
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    setTouched(false);
  }, [service, serviceType, vehicleCategory, pickup?.loc_id, dest?.loc_id, hours, days]);

  useEffect(() => {
    if (!pickup || !dest) {
      setEst(null);
      setOfferStr("");
      return;
    }
    let live = true;
    setLoading(true);
    setErr("");
    api<SmartEstimate>("/smart-fare/estimate", {
      body: {
        service,
        service_type: serviceType,
        pickup: locPayload(pickup),
        destination: locPayload(dest),
        time: time || "09:00",
        hours,
        days,
        vehicle_category: vehicleCategory || "sedan",
      },
    })
      .then((r) => {
        if (!live) return;
        setEst(r);
        if (!touched) setOfferStr(String(r.recommended_fare));
      })
      .catch((e: any) => {
        if (live) {
          setEst(null);
          setErr(e.message || "Could not calculate recommended fare");
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [service, serviceType, pickup, dest, time, hours, days, vehicleCategory, touched]);

  if (!pickup || !dest) {
    return (
      <View style={{ gap: space.md }}>
        <Card testID="smart-fare-placeholder" style={{ gap: 4 }}>
          <T weight="800">Travoo Smart Fare</T>
          <T size={12} color={colors.muted}>Select pickup and destination to see Travoo&apos;s recommended fare and offer your price.</T>
        </Card>
        {afterRecommended}
      </View>
    );
  }

  if (loading && !est) {
    return (
      <Card style={{ alignItems: "center", paddingVertical: space.lg, gap: space.sm }}>
        <ActivityIndicator color={colors.brandPrimary} />
        <T size={12} color={colors.muted}>Calculating road distance &amp; recommended fare…</T>
      </Card>
    );
  }

  if (err && !est) {
    return (
      <Card style={{ gap: 4 }}>
        <T color={colors.error} weight="700">{err}</T>
      </Card>
    );
  }

  if (!est) return null;

  const inc = est.increment || 50;
  const offerNum = parseInt(offerStr.replace(/\D/g, ""), 10) || 0;
  const diff = offerNum - est.recommended_fare;
  const compText =
    diff === 0
      ? "Matches recommended fare"
      : diff < 0
        ? `${inr(Math.abs(diff))} below recommended fare`
        : `${inr(diff)} above recommended fare`;
  const compColor = diff === 0 ? colors.success : diff < 0 ? colors.brandTertiary : colors.brandPrimary;
  const outOfRange = offerNum < est.min_offer || offerNum > est.max_offer;

  const step = (delta: number) => {
    setTouched(true);
    const next = Math.max(est.min_offer, Math.min(est.max_offer, (offerNum || est.recommended_fare) + delta));
    setOfferStr(String(next));
  };

  return (
    <View testID="smart-fare-box" style={{ gap: space.md }}>
      {/* Prominent Recommended Fare Card */}
      <Card testID="smart-fare-recommended-card" style={{ backgroundColor: colors.brand, borderWidth: 0, gap: 6 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <T size={12} weight="700" color="rgba(255,255,255,0.8)">TRAVOO RECOMMENDED FARE</T>
          <T size={11} weight="700" color={colors.brandTertiary}>
            {est.distance_km} km · {fmtDur(est.duration_min)}
          </T>
        </View>
        <T testID="smart-fare-recommended-amount" size={32} weight="800" color="#FFFFFF">
          {inr(est.recommended_fare)}
        </T>
        <T size={12} color="rgba(255,255,255,0.82)">
          {service === "rent"
            ? "Estimated driver service charge (your own vehicle · no fuel or car rental included)."
            : `Estimated fare (${est.billable_km ?? est.distance_km} km billable · includes driver allowance${est.breakdown?.estimated_tolls ? ` & est. tolls ${inr(est.breakdown.estimated_tolls)}` : ""}).`}
        </T>
      </Card>

      {afterRecommended}

      {/* Offer Your Price Card */}
      <Card testID="smart-fare-offer-card" style={{ gap: space.md }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <T size={16} weight="800">Offer Your Price</T>
          <Pressable
            testID="smart-fare-use-recommended"
            onPress={() => {
              setTouched(false);
              setOfferStr(String(est.recommended_fare));
            }}
            hitSlop={8}
          >
            <T size={12} weight="700" color={colors.brandPrimary}>Use Recommended Fare</T>
          </Pressable>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Pressable
            testID="smart-fare-minus"
            onPress={() => step(-inc)}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              borderWidth: 1.5,
              borderColor: colors.borderStrong,
              backgroundColor: colors.surfaceTertiary,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="remove" size={22} color={colors.onSurface} />
          </Pressable>

          <View
            style={{
              flex: 1,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              height: 52,
              borderRadius: radius.md,
              borderWidth: 1.5,
              borderColor: outOfRange ? colors.error : colors.brandPrimary,
              backgroundColor: colors.surfaceSecondary,
              paddingHorizontal: space.md,
            }}
          >
            <T size={22} weight="800" color={colors.muted}>₹ </T>
            <TextInput
              testID="smart-fare-input"
              value={offerStr}
              onChangeText={(x) => {
                setTouched(true);
                setOfferStr(x.replace(/\D/g, ""));
              }}
              keyboardType="number-pad"
              maxLength={6}
              style={{ fontSize: 22, fontWeight: "800", color: colors.onSurface, minWidth: 80, textAlign: "center" }}
            />
          </View>

          <Pressable
            testID="smart-fare-plus"
            onPress={() => step(inc)}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              borderWidth: 1.5,
              borderColor: colors.brandPrimary,
              backgroundColor: colors.brandSoft,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="add" size={22} color={colors.brandPrimary} />
          </Pressable>
        </View>

        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <T testID="smart-fare-comparison" size={12} weight="700" color={outOfRange ? colors.error : compColor}>
            {outOfRange ? `Allowed range: ${inr(est.min_offer)} – ${inr(est.max_offer)}` : compText}
          </T>
          <T size={11} color={colors.muted}>±{inr(inc)} step</T>
        </View>

        <Btn
          testID="smart-fare-find-drivers"
          icon="search"
          label="Find Drivers"
          loading={submitting}
          disabled={outOfRange || !offerNum}
          onPress={() => onSubmitOffer(offerNum)}
        />
        <T size={12} color={colors.muted} center>
          Drivers can accept your fare or offer a different price.
        </T>
      </Card>
    </View>
  );
}
