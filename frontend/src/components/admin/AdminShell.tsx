import Ionicons from "@react-native-vector-icons/ionicons";
import React, { useState } from "react";
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Badge, T, radius, space } from "@/src/components/ui";
import { useTheme } from "@/src/theme";

export type NavItem = {
  key: string;
  label: string;
  icon: any;
  perm: string;
  group: string;
  badge?: number;
};

export const SUPER_NAV: NavItem[] = [
  { key: "overview", label: "Overview", icon: "grid-outline", perm: "overview", group: "Core" },
  { key: "users", label: "Users", icon: "people-outline", perm: "users", group: "Core" },
  { key: "drivers", label: "Driver Verification", icon: "shield-checkmark-outline", perm: "drivers", group: "Operations" },
  { key: "pro", label: "Local Drivers", icon: "car-sport-outline", perm: "drivers", group: "Operations" },
  { key: "bookings", label: "Rides & Bookings", icon: "ticket-outline", perm: "bookings", group: "Operations" },
  { key: "regions", label: "Cities & Taluks", icon: "map-outline", perm: "regions", group: "Operations" },
  { key: "fares", label: "Fare Management", icon: "pricetag-outline", perm: "fares", group: "Operations" },
  { key: "safety", label: "Live Trips & Safety", icon: "warning-outline", perm: "safety", group: "Safety & Finance" },
  { key: "finance", label: "Revenue & Finance", icon: "wallet-outline", perm: "finance", group: "Safety & Finance" },
  { key: "tickets", label: "Customer Support", icon: "headset-outline", perm: "tickets", group: "Safety & Finance" },
  { key: "health", label: "System Health", icon: "pulse-outline", perm: "system_health", group: "Infrastructure" },
  { key: "remote_config", label: "Remote App Config", icon: "options-outline", perm: "remote_config", group: "Infrastructure" },
  { key: "staff", label: "Staff & Roles", icon: "key-outline", perm: "*", group: "Administration" },
  { key: "audit", label: "Audit Logs", icon: "document-text-outline", perm: "audit", group: "Administration" },
];

export function canSee(perms: string[] | undefined, perm: string): boolean {
  if (!perms || perms.includes("*")) return true;
  return perms.includes(perm);
}

/** Responsive Enterprise Super Admin Shell with Collapsible Midnight Navy Sidebar & White Workspace. */
export function AdminShell({
  activeKey,
  onSelect,
  admin,
  onLogout,
  onToggleMfa,
  children,
}: {
  activeKey: string;
  onSelect: (key: string) => void;
  admin: any;
  onLogout: () => void;
  onToggleMfa?: () => void;
  children: React.ReactNode;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const isDesktop = width >= 960;
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const visibleNav = SUPER_NAV.filter((n) => canSee(admin?.permissions, n.perm));
  const activeItem = visibleNav.find((n) => n.key === activeKey) || visibleNav[0];
  const groups = Array.from(new Set(visibleNav.map((n) => n.group)));

  const renderSidebarContent = (compact: boolean) => (
    <View style={{ flex: 1, backgroundColor: "#0B1D33", paddingTop: isDesktop ? space.lg : insets.top + space.md, paddingBottom: space.lg }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: compact ? "center" : "space-between", paddingHorizontal: space.md, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.1)" }}>
        {!compact ? (
          <View>
            <T size={18} weight="800" color="#FFFFFF">TRAVOO</T>
            <T size={11} color="#129A63" weight="700">SUPER ADMIN PORTAL</T>
          </View>
        ) : (
          <T size={18} weight="800" color="#129A63">T</T>
        )}
        {isDesktop ? (
          <Pressable onPress={() => setCollapsed(!collapsed)} hitSlop={8} accessibilityLabel="Toggle sidebar">
            <Ionicons name={compact ? "chevron-forward" : "chevron-back"} size={18} color="#94A3B8" />
          </Pressable>
        ) : (
          <Pressable onPress={() => setDrawerOpen(false)} hitSlop={8}>
            <Ionicons name="close" size={22} color="#94A3B8" />
          </Pressable>
        )}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.sm, gap: 4 }}>
        {groups.map((grp) => (
          <View key={grp} style={{ marginTop: space.xs, gap: 2 }}>
            {!compact ? (
              <T size={10} weight="700" color="#64748B" style={{ paddingHorizontal: space.sm, paddingVertical: 4, textTransform: "uppercase" }}>
                {grp}
              </T>
            ) : null}
            {visibleNav
              .filter((n) => n.group === grp)
              .map((item) => {
                const isActive = item.key === activeKey;
                return (
                  <Pressable
                    key={item.key}
                    testID={`super-nav-${item.key}`}
                    onPress={() => {
                      onSelect(item.key);
                      setDrawerOpen(false);
                    }}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: compact ? "center" : "flex-start",
                      gap: space.sm,
                      paddingHorizontal: space.sm,
                      paddingVertical: 10,
                      borderRadius: radius.md,
                      backgroundColor: isActive ? "#129A63" : pressed ? "rgba(255,255,255,0.08)" : "transparent",
                    })}
                  >
                    <Ionicons name={item.icon} size={18} color={isActive ? "#FFFFFF" : "#CBD5E1"} />
                    {!compact ? (
                      <T size={13} weight={isActive ? "800" : "600"} color={isActive ? "#FFFFFF" : "#E2E8F0"} numberOfLines={1} style={{ flex: 1 }}>
                        {item.label}
                      </T>
                    ) : null}
                  </Pressable>
                );
              })}
          </View>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.1)", gap: 6 }}>
        {!compact && admin ? (
          <View style={{ paddingHorizontal: space.xs }}>
            <T size={12} weight="700" color="#FFFFFF" numberOfLines={1}>{admin.name}</T>
            <T size={10} color="#E8A317" weight="700">{admin.role_label || "Super Admin"}</T>
          </View>
        ) : null}
        <Pressable
          testID="super-admin-logout"
          onPress={onLogout}
          style={{ flexDirection: "row", alignItems: "center", justifyContent: compact ? "center" : "flex-start", gap: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: "rgba(239,68,68,0.14)" }}
        >
          <Ionicons name="log-out-outline" size={18} color="#FCA5A5" />
          {!compact ? <T size={13} weight="700" color="#FCA5A5">Sign Out</T> : null}
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: "#F8FAFC" }}>
      {isDesktop ? (
        <View style={{ width: collapsed ? 68 : 244, borderRightWidth: 1, borderRightColor: "#0B1D33" }}>
          {renderSidebarContent(collapsed)}
        </View>
      ) : (
        <Modal visible={drawerOpen} transparent animationType="fade" onRequestClose={() => setDrawerOpen(false)}>
          <View style={{ flex: 1, flexDirection: "row", backgroundColor: "rgba(11,29,51,0.45)" }}>
            <View style={{ width: 260 }}>{renderSidebarContent(false)}</View>
            <Pressable style={{ flex: 1 }} onPress={() => setDrawerOpen(false)} />
          </View>
        </Modal>
      )}

      <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
        {/* Clean Enterprise Topbar */}
        <View
          style={{
            paddingTop: isDesktop ? space.md : insets.top + space.sm,
            paddingBottom: space.md,
            paddingHorizontal: space.lg,
            backgroundColor: "#FFFFFF",
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: space.md,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flex: 1 }}>
            {!isDesktop ? (
              <Pressable testID="super-menu-btn" onPress={() => setDrawerOpen(true)} hitSlop={10} style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: "#F1F5F9", alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="menu" size={22} color="#0B1D33" />
              </Pressable>
            ) : null}
            <View>
              <T size={18} weight="800" color="#0B1D33">{activeItem?.label || "Super Admin"}</T>
              <T size={11} color={colors.muted}>Travoo Production Operations Console</T>
            </View>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            {onToggleMfa ? (
              <Pressable
                testID="super-mfa-toggle"
                onPress={onToggleMfa}
                style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: admin?.mfa_enabled ? "#EDF9F3" : "#F1F5F9" }}
              >
                <Ionicons name="shield-checkmark" size={14} color={admin?.mfa_enabled ? "#129A63" : "#64748B"} />
                <T size={11} weight="700" color={admin?.mfa_enabled ? "#129A63" : "#64748B"}>
                  MFA {admin?.mfa_enabled ? "ON" : "OFF"}
                </T>
              </Pressable>
            ) : null}
            <Badge label={admin?.role_label || "Super Admin"} tone="info" />
          </View>
        </View>

        <ScrollView style={{ flex: 1, backgroundColor: "#F8FAFC" }} contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + 48 }}>
          {children}
        </ScrollView>
      </View>
    </View>
  );
}
