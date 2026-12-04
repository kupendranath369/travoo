import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

import { AdminAuthError, adminApi, adminLogout } from "@/src/adminApi";
import { AdminShell, SUPER_NAV, canSee } from "@/src/components/admin/AdminShell";
import { AuditLogsSection, RemoteConfigSection, StaffRolesSection, SystemHealthSection } from "@/src/components/admin/sections/InfraAndAdminSection";
import { BookingsSection, FaresSection, RegionsSection } from "@/src/components/admin/sections/OperationsSection";
import { OverviewSection } from "@/src/components/admin/sections/OverviewSection";
import { FinanceSection, SafetySection, SupportTicketsSection } from "@/src/components/admin/sections/SafetyFinanceSupportSection";
import { DriversVerificationSection, UsersSection } from "@/src/components/admin/sections/UsersAndDriversSection";
import { useToast } from "@/src/components/toast";
import { ErrorBox, Loading } from "@/src/components/ui";

export default function SuperAdminDashboard() {
  const router = useRouter();
  const toast = useToast();
  const [admin, setAdmin] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<string>("overview");
  const [err, setErr] = useState("");

  const loadMe = useCallback(async () => {
    setErr("");
    try {
      const me = await adminApi("/admin/auth/me");
      if (me.must_change_password) {
        router.replace("/admin/change-password");
        return;
      }
      setAdmin(me);
      const firstAllowed = SUPER_NAV.find((n) => canSee(me.permissions, n.perm));
      if (firstAllowed && !canSee(me.permissions, SUPER_NAV.find((n) => n.key === activeTab)?.perm || "overview")) {
        setActiveTab(firstAllowed.key);
      }
    } catch (e: any) {
      if (e instanceof AdminAuthError) {
        router.replace("/admin/login");
        return;
      }
      setErr(e.message);
    }
  }, [router, activeTab]);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const handleLogout = async () => {
    await adminLogout();
    router.replace("/admin/login");
  };

  const handleToggleMfa = async () => {
    if (!admin) return;
    try {
      const next = !admin.mfa_enabled;
      await adminApi("/admin/auth/mfa/toggle", { body: { enabled: next } });
      setAdmin({ ...admin, mfa_enabled: next });
      toast(next ? "Admin MFA enabled (6-digit email OTP on login)" : "Admin MFA disabled");
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  if (err) return <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}><ErrorBox message={err} onRetry={loadMe} /></View>;
  if (!admin) return <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}><Loading /></View>;

  const renderContent = () => {
    switch (activeTab) {
      case "overview":
        return <OverviewSection onNavigate={setActiveTab} />;
      case "users":
        return <UsersSection />;
      case "drivers":
        return <DriversVerificationSection mode="drivers" />;
      case "pro":
        return <DriversVerificationSection mode="pro" />;
      case "bookings":
        return <BookingsSection />;
      case "regions":
        return <RegionsSection />;
      case "fares":
        return <FaresSection />;
      case "safety":
        return <SafetySection />;
      case "finance":
        return <FinanceSection />;
      case "tickets":
        return <SupportTicketsSection />;
      case "health":
        return <SystemHealthSection />;
      case "remote_config":
        return <RemoteConfigSection />;
      case "staff":
        return <StaffRolesSection />;
      case "audit":
        return <AuditLogsSection />;
      default:
        return <OverviewSection onNavigate={setActiveTab} />;
    }
  };

  return (
    <AdminShell
      activeKey={activeTab}
      onSelect={setActiveTab}
      admin={admin}
      onLogout={handleLogout}
      onToggleMfa={handleToggleMfa}
    >
      {renderContent()}
    </AdminShell>
  );
}
