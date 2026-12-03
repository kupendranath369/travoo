import Ionicons from "@react-native-vector-icons/ionicons";
import React, { useState } from "react";
import { ActivityIndicator, Pressable } from "react-native";

import { useAuth } from "@/src/auth";
import { useToast } from "@/src/components/toast";
import { T, radius, space } from "@/src/components/ui";
import { useTheme } from "@/src/theme";
import { useSetMode } from "@/src/useMode";

/**
 * One-click mode switch button placed on the right side of the main page top navigation.
 * - When in Driver mode: shows "Passenger Mode" (tap switches to Passenger).
 * - When in Passenger mode: shows "Driver Mode" (tap switches to Driver).
 */
export function ModeSwitchPill({ testID = "mode-switch-pill" }: { testID?: string }) {
  const { user } = useAuth();
  const setMode = useSetMode();
  const toast = useToast();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);

  const isDriver = user?.account_type === "driver";
  const target: "passenger" | "driver" = isDriver ? "passenger" : "driver";
  const label = isDriver ? "Passenger Mode" : "Driver Mode";
  const bg = isDriver ? colors.brandPrimary : colors.brandSecondary;

  const toggle = async (e: any) => {
    e?.stopPropagation?.();
    if (busy) return;
    setBusy(true);
    try {
      await setMode(target);
      toast(target === "driver" ? "Switched to Driver Mode" : "Switched to Passenger Mode");
    } catch (err: any) {
      toast(err?.message || "Could not switch mode", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Pressable
      testID={testID}
      disabled={busy}
      onPress={toggle}
      accessibilityRole="button"
      accessibilityLabel={`Switch to ${label}`}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: space.md,
        paddingVertical: 8,
        borderRadius: radius.pill,
        backgroundColor: bg,
        opacity: busy ? 0.7 : pressed ? 0.88 : 1,
        transform: [{ scale: pressed ? 0.96 : 1 }],
        shadowColor: "#0B1D33",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.14,
        shadowRadius: 5,
        elevation: 3,
      })}
    >
      {busy ? (
        <ActivityIndicator size="small" color="#fff" />
      ) : (
        <Ionicons name="swap-horizontal" size={15} color="#fff" />
      )}
      <T size={12} weight="800" color="#fff">{label}</T>
    </Pressable>
  );
}
