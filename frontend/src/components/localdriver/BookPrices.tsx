import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import { api, Loc, locPayload } from "@/src/api";
import { T, radius, space } from "@/src/components/ui";
import { inr } from "@/src/i18n";
import { useTheme } from "@/src/theme";

type VehicleOption = {
  category: string;
  label: string;
  seats: number;
  recommended_fare: number;
};

const DEFAULT_CATS: VehicleOption[] = [
  { category: "hatchback", label: "Hatchback", seats: 4, recommended_fare: 0 },
  { category: "sedan", label: "Sedan", seats: 4, recommended_fare: 0 },
  { category: "suv", label: "SUV", seats: 6, recommended_fare: 0 },
  { category: "muv", label: "MUV", seats: 7, recommended_fare: 0 },
  { category: "premium", label: "Premium", seats: 4, recommended_fare: 0 },
];

/** Small animated SVG silhouette tailored to each car category (subtle engine/road bob). */
function AnimatedCarIcon({ category, active }: { category: string; active: boolean }) {
  const { colors } = useTheme();
  const bob = useSharedValue(0);
  useEffect(() => {
    bob.value = withRepeat(
      withSequence(
        withTiming(-2, { duration: active ? 420 : 900, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: active ? 420 : 900, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
    );
  }, [bob, active]);
  const st = useAnimatedStyle(() => ({ transform: [{ translateY: bob.value }] }));
  const body = active ? colors.brandPrimary : colors.brand;
  const glass = active ? "#E6F7F0" : "#E2E8F0";
  const accent = colors.brandTertiary;

  return (
    <Animated.View style={[{ width: 52, height: 28, alignItems: "center", justifyContent: "center" }, st]}>
      <Svg width={52} height={28} viewBox="0 0 64 32">
        {category === "hatchback" ? (
          <>
            <Path d="M10 22 L12 13 Q15 8 23 8 L39 8 Q45 8 49 14 L54 17 Q56 18 56 22 Z" fill={body} />
            <Path d="M16 14 L18 10 L38 10 L44 14 Z" fill={glass} />
            <Rect x={52} y={17} width={3} height={2.5} rx={1} fill={accent} />
          </>
        ) : category === "sedan" ? (
          <>
            <Path d="M6 22 L8 15 L16 14 L22 8 L40 8 L47 14 L56 16 Q58 17 58 22 Z" fill={body} />
            <Path d="M19 14 L23 10 L39 10 L44 14 Z" fill={glass} />
            <Rect x={54} y={17} width={3.5} height={2.5} rx={1} fill={accent} />
          </>
        ) : category === "suv" ? (
          <>
            <Path d="M7 22 L8 10 Q9 7 14 7 L42 7 Q46 7 49 12 L56 14 Q58 15 58 22 Z" fill={body} />
            <Rect x={12} y={9.5} width={13} height={5} rx={1.5} fill={glass} />
            <Rect x={27} y={9.5} width={16} height={5} rx={1.5} fill={glass} />
            <Rect x={54} y={16} width={3.5} height={2.8} rx={1} fill={accent} />
          </>
        ) : category === "muv" ? (
          <>
            <Path d="M6 22 L7 9 Q8 6 13 6 L45 6 Q50 6 53 12 L58 14 Q59 15 59 22 Z" fill={body} />
            <Rect x={11} y={9} width={10} height={5.5} rx={1.5} fill={glass} />
            <Rect x={23} y={9} width={11} height={5.5} rx={1.5} fill={glass} />
            <Rect x={36} y={9} width={11} height={5.5} rx={1.5} fill={glass} />
            <Rect x={55} y={16} width={3} height={2.8} rx={1} fill={accent} />
          </>
        ) : (
          /* premium */
          <>
            <Path d="M5 22 L7 16 L15 14 L23 8 L42 8 L50 14 L58 16 Q60 17 60 22 Z" fill={body} />
            <Path d="M19 14 L24 10 L41 10 L46 14 Z" fill={glass} />
            <Rect x={15} y={16.5} width={34} height={1.4} rx={0.7} fill={accent} />
            <Rect x={55} y={17} width={4} height={2.5} rx={1} fill={accent} />
          </>
        )}
        <Circle cx={17} cy={23} r={5} fill="#0B1D33" />
        <Circle cx={17} cy={23} r={2.2} fill="#CBD5E1" />
        <Circle cx={47} cy={23} r={5} fill="#0B1D33" />
        <Circle cx={47} cy={23} r={2.2} fill="#CBD5E1" />
      </Svg>
    </Animated.View>
  );
}

/** Compact vehicle cards for Choose Your Car: custom animated car icon, category name, and estimated fare only. */
export function BookPrices({
  pickup,
  dest,
  stype,
  days,
  time = "09:00",
  vtype,
  onPick,
}: {
  pickup: Loc | null;
  dest: Loc | null;
  stype: string;
  days: number;
  time?: string;
  vtype: string;
  onPick: (v: string) => void;
}) {
  const { colors } = useTheme();
  const [options, setOptions] = useState<VehicleOption[]>(DEFAULT_CATS);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pickup || !dest) {
      setOptions(DEFAULT_CATS);
      return;
    }
    let live = true;
    setBusy(true);
    api<{ vehicle_options?: VehicleOption[] }>("/smart-fare/estimate", {
      body: {
        service: "book",
        service_type: stype,
        pickup: locPayload(pickup),
        destination: locPayload(dest),
        time: time || "09:00",
        hours: 4,
        days,
        vehicle_category: vtype || "sedan",
      },
    })
      .then((r) => {
        if (live && r.vehicle_options?.length) setOptions(r.vehicle_options);
      })
      .catch(() => {
        if (live) setOptions(DEFAULT_CATS);
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [pickup?.loc_id, dest?.loc_id, pickup, dest, stype, days, time, vtype]);

  return (
    <View testID="book-price-card" style={{ gap: space.xs }}>
      {busy ? <ActivityIndicator testID="book-price-loading" size="small" color={colors.brandPrimary} style={{ alignSelf: "flex-start" }} /> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }}>
        {options.map((v) => {
          const on = (vtype || "sedan").toLowerCase() === v.category;
          const low = v.recommended_fare;
          const spread = low ? Math.max(150, Math.round((low * 0.08) / 50) * 50) : 0;
          const high = low + spread;
          return (
            <Pressable
              key={v.category}
              testID={`book-price-${v.category}`}
              onPress={() => onPick(v.category)}
              style={{
                width: 138,
                paddingVertical: space.md,
                paddingHorizontal: space.sm,
                borderRadius: radius.md,
                borderWidth: on ? 2 : 1,
                borderColor: on ? colors.brandPrimary : colors.border,
                backgroundColor: on ? colors.brandSoft : colors.surfaceSecondary,
                alignItems: "center",
                gap: 5,
                shadowColor: "#0B1D33",
                shadowOpacity: on ? 0.12 : 0.04,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: on ? 3 : 1,
              }}
            >
              <AnimatedCarIcon category={v.category} active={on} />
              <T size={13} weight="800" color={on ? colors.brandPrimary : colors.onSurface}>{v.label}</T>
              <T testID={`book-price-${v.category}-amount`} size={12} weight="800" color={colors.onSurface} numberOfLines={1}>
                {low ? `${inr(low)} – ${inr(high)}` : "—"}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
