import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { T, radius, space } from "@/src/components/ui";
import { useTheme } from "@/src/theme";

export type ChartPoint = { label: string; value: number; sub?: string };

/** Interactive responsive Bar Chart for Super Admin KPIs & Revenue trends (pure RN views — zero SVG responder warnings on web). */
export function AdminBarChart({
  title,
  subtitle,
  data,
  color = "#129A63",
  valuePrefix = "",
  emptyLabel = "No data for this period yet",
}: {
  title: string;
  subtitle?: string;
  data: ChartPoint[];
  color?: string;
  valuePrefix?: string;
  emptyLabel?: string;
}) {
  const { colors } = useTheme();
  const [active, setActive] = useState<number | null>(null);
  const maxVal = Math.max(1, ...data.map((d) => d.value || 0));

  return (
    <View style={{ backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: space.md, gap: space.sm }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <T weight="800" size={15}>{title}</T>
          {subtitle ? <T size={12} color={colors.muted}>{subtitle}</T> : null}
        </View>
        {active !== null && data[active] ? (
          <View style={{ backgroundColor: "#EDF9F3", paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill }}>
            <T size={12} weight="800" color="#129A63">
              {data[active].label}: {valuePrefix}{Math.round(data[active].value).toLocaleString("en-IN")}
            </T>
          </View>
        ) : null}
      </View>

      {!data.length ? (
        <View style={{ height: 140, alignItems: "center", justifyContent: "center" }}>
          <T size={13} color={colors.muted}>{emptyLabel}</T>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: "flex-end", gap: 14, paddingTop: 12, paddingBottom: 4, minWidth: "100%" }}>
          {data.map((pt, i) => {
            const h = Math.max(8, Math.round((pt.value / maxVal) * 110));
            const isSel = active === i;
            return (
              <Pressable
                key={`${pt.label}-${i}`}
                onPress={() => setActive(isSel ? null : i)}
                style={{ alignItems: "center", justifyContent: "flex-end", minWidth: 44, gap: 4 }}
              >
                <T size={10} weight="700" color="#475569">
                  {valuePrefix}{Math.round(pt.value)}
                </T>
                <View
                  style={{
                    width: 28,
                    height: h,
                    borderRadius: 6,
                    backgroundColor: isSel ? "#0B1D33" : color,
                    opacity: active === null || isSel ? 1 : 0.65,
                  }}
                />
                <T size={10} color="#64748B" numberOfLines={1}>
                  {pt.label.slice(0, 7)}
                </T>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

/** Compact KPI metric card for the enterprise dashboard grid. */
export function KpiCard({
  label,
  value,
  sub,
  accent = "#129A63",
  onPress,
}: {
  label: string;
  value: string | number;
  sub?: string;
  accent?: string;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: 175,
        backgroundColor: "#FFFFFF",
        borderWidth: 1,
        borderColor: colors.border,
        borderLeftWidth: 4,
        borderLeftColor: accent,
        borderRadius: radius.md,
        padding: space.md,
        gap: 4,
        opacity: pressed && onPress ? 0.9 : 1,
      })}
    >
      <T size={12} weight="600" color={colors.muted} numberOfLines={1}>{label}</T>
      <T size={22} weight="800" color="#0B1D33">{value}</T>
      {sub ? <T size={11} color={colors.muted} numberOfLines={1}>{sub}</T> : null}
    </Pressable>
  );
}
