import Ionicons from "@react-native-vector-icons/ionicons";
import React, { useRef, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { T, radius, space } from "@/src/components/ui";
import { useTheme } from "@/src/theme";

const parse = (v: string) => {
  const [hh, mm] = (v || "09:00").replace("-", ":").split(":").map((x) => parseInt(x, 10) || 0);
  return { h12: hh % 12 === 0 ? 12 : hh % 12, m: mm, pm: hh >= 12 };
};
const to24 = (h12: number, m: number, pm: boolean) => `${String((h12 % 12) + (pm ? 12 : 0)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
export const formatClock = (v: string) => {
  const p = parse(v);
  return `${String(p.h12).padStart(2, "0")}-${String(p.m).padStart(2, "0")} ${p.pm ? "PM" : "AM"}`;
};

const PRESETS: [string, string][] = [["06:00", "06-00 AM"], ["09:00", "09-00 AM"], ["12:00", "12-00 PM"], ["15:00", "03-00 PM"], ["18:00", "06-00 PM"], ["21:00", "09-00 PM"]];

/** Up/down arrow that repeats while held. */
function Arrow({ dir, onStep, testID }: { dir: "up" | "down"; onStep: () => void; testID: string }) {
  const { colors } = useTheme();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  return (
    <Pressable testID={testID} accessibilityLabel={dir === "up" ? "Increase" : "Decrease"} onPress={onStep} onLongPress={() => { timer.current = setInterval(onStep, 120); }} onPressOut={stop} hitSlop={6}
      style={({ pressed }) => ({ width: 64, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? colors.brandSoft : "transparent" })}>
      <Ionicons name={dir === "up" ? "chevron-up" : "chevron-down"} size={26} color={colors.brandPrimary} />
    </Pressable>
  );
}

function Digit({ value, onUp, onDown, testID }: { value: string; onUp: () => void; onDown: () => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: "center" }}>
      <Arrow dir="up" onStep={onUp} testID={`${testID}-up`} />
      <View style={{ minWidth: 82, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: colors.surfaceInverse, alignItems: "center" }}>
        <T testID={testID} size={42} weight="800" color="#fff" style={{ fontVariant: ["tabular-nums"], letterSpacing: 1 }}>{value}</T>
      </View>
      <Arrow dir="down" onStep={onDown} testID={`${testID}-down`} />
    </View>
  );
}

/** Floating modal time picker (HH-MM + AM/PM, 5-minute steps, quick presets). */
export function ClockTimePicker({ label, value, onChange, open: openProp, onToggle, testID }: { label: string; value: string; onChange: (v: string) => void; open?: boolean; onToggle?: () => void; testID: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [own, setOwn] = useState(false);
  const open = openProp ?? own;
  const toggle = onToggle ?? (() => setOwn((x) => !x));
  const { h12, m, pm } = parse(value);
  const set = (h: number, mm: number, p: boolean) => onChange(to24(h, mm, p));
  const stepH = (d: number) => {
    const h24 = ((h12 % 12) + (pm ? 12 : 0) + d + 24) % 24;
    onChange(`${String(h24).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  };
  const stepM = (d: number) => set(h12, (Math.round(m / 5) * 5 + d * 5 + 60) % 60, pm);

  return (
    <View style={{ gap: space.xs }}>
      {label ? <T size={13} weight="600" color={colors.muted}>{label}</T> : null}
      <Pressable
        testID={testID}
        onPress={toggle}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: space.sm,
          paddingHorizontal: space.md,
          minHeight: 50,
          borderRadius: radius.pill,
          borderWidth: 1.5,
          borderColor: open ? colors.brandPrimary : colors.borderStrong,
          backgroundColor: colors.surfaceSecondary,
          shadowColor: "#0B1D33",
          shadowOpacity: 0.08,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 3 },
          elevation: 3,
        }}
      >
        <Ionicons name="time-outline" size={20} color={colors.brandPrimary} />
        <T testID={`${testID}-value`} size={16} weight="800" style={{ flex: 1, fontVariant: ["tabular-nums"] }}>{formatClock(value)}</T>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={toggle}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim, justifyContent: "center", padding: space.lg }} onPress={toggle}>
          <Pressable
            testID={`${testID}-clock`}
            onPress={() => {}}
            style={{
              gap: space.md,
              padding: space.lg,
              paddingBottom: Math.max(space.lg, insets.bottom),
              borderRadius: radius.lg,
              backgroundColor: colors.surfaceSecondary,
              shadowColor: "#0B1D33",
              shadowOpacity: 0.25,
              shadowRadius: 20,
              shadowOffset: { width: 0, height: 10 },
              elevation: 10,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <T size={16} weight="800">{label || "Select Departure Time (HH-MM)"}</T>
              <Pressable onPress={toggle} hitSlop={10}><Ionicons name="close" size={22} color={colors.muted} /></Pressable>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm }}>
              <Digit testID={`${testID}-hour`} value={String(h12).padStart(2, "0")} onUp={() => stepH(1)} onDown={() => stepH(-1)} />
              <T size={38} weight="800" color={colors.onSurface}>-</T>
              <Digit testID={`${testID}-minute`} value={String(m).padStart(2, "0")} onUp={() => stepM(1)} onDown={() => stepM(-1)} />
              <View style={{ gap: space.sm, marginLeft: space.sm }}>
                {(["AM", "PM"] as const).map((x) => {
                  const on = (x === "PM") === pm;
                  return (
                    <Pressable key={x} testID={`${testID}-${x.toLowerCase()}`} onPress={() => set(h12, m, x === "PM")}
                      style={{ width: 56, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: on ? colors.brandPrimary : colors.surfaceTertiary }}>
                      <T weight="800" color={on ? "#fff" : colors.onSurface}>{x}</T>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: space.xs, justifyContent: "space-between" }}>
              {PRESETS.map(([v, l]) => (
                <Pressable key={v} testID={`${testID}-preset-${v.replace(":", "")}`} onPress={() => onChange(v)}
                  style={{ width: "31%", minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: value === v ? colors.brandSoft : colors.surfaceTertiary, borderWidth: 1, borderColor: value === v ? colors.brandPrimary : "transparent" }}>
                  <T size={12} weight="700" color={value === v ? colors.brandPrimary : colors.onSurface}>{l}</T>
                </Pressable>
              ))}
            </View>
            <Pressable testID={`${testID}-done`} onPress={toggle} style={{ alignSelf: "stretch", alignItems: "center", justifyContent: "center", minHeight: 48, borderRadius: radius.pill, backgroundColor: colors.brandPrimary }}>
              <T weight="800" color="#fff">Done · {formatClock(value)}</T>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
