import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { View } from "react-native";

import { api } from "@/src/api";
import { Badge, Btn, Card, T, radius, space } from "@/src/components/ui";
import { useTheme } from "@/src/theme";

export type VerifyCheck = {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
};

export type VerifyReport = {
  passed: boolean;
  decision: "approved" | "rejected";
  checks: VerifyCheck[];
  errors: string[];
  aadhaar_masked?: string | null;
};

/**
 * Live Instant Document Verification card:
 * Checks User Profile Photo, Aadhaar Card & 12-digit UIDAI checksum,
 * Driving Licence front/back + number + expiry, and optional Vehicle RC.
 * Immediately flags any incomplete or invalid data.
 */
export function InstantVerifyCard({
  licence_no,
  licence_expiry,
  aadhaar_no,
  rc_no,
  vehicle_name,
  require_rc = false,
  report,
  onReport,
}: {
  licence_no?: string;
  licence_expiry?: string;
  aadhaar_no?: string;
  rc_no?: string;
  vehicle_name?: string;
  require_rc?: boolean;
  report: VerifyReport | null;
  onReport: (r: VerifyReport) => void;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState("");

  const runCheck = async () => {
    setChecking(true);
    setErr("");
    try {
      const r = await api<VerifyReport>("/driver/instant-verify-check", {
        body: {
          licence_no: licence_no || null,
          licence_expiry: licence_expiry || null,
          aadhaar_no: aadhaar_no || null,
          rc_no: rc_no || null,
          vehicle_name: vehicle_name || null,
          require_rc,
        },
      });
      onReport(r);
    } catch (e: any) {
      setErr(e?.message || "Could not run instant verification check");
    }
    setChecking(false);
  };

  return (
    <Card
      testID="instant-verify-card"
      style={{
        gap: space.sm,
        borderColor: report ? (report.passed ? colors.success : colors.error) : colors.border,
        borderWidth: 1.5,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs, flex: 1 }}>
          <Ionicons name="shield-checkmark" size={20} color={report?.passed ? colors.success : colors.brandPrimary} />
          <T weight="800" size={14}>Instant Document Verification</T>
        </View>
        {report ? (
          <Badge
            testID="instant-verify-badge"
            label={report.passed ? "Ready for Instant Approval" : "Incomplete — Rejected"}
            tone={report.passed ? "success" : "error"}
          />
        ) : null}
      </View>

      <T size={12} color={colors.muted}>
        Automatically verifies your profile photo, 12-digit Aadhaar number &amp; card, and Driving Licence{require_rc ? " & Vehicle RC" : ""}. Incomplete or invalid data is rejected immediately.
      </T>

      <Btn
        small
        variant={report?.passed ? "outline" : "primary"}
        icon="flash-outline"
        label={report ? "Re-check Instant Verification" : "Run Instant Verification Check"}
        loading={checking}
        testID="instant-verify-run-btn"
        onPress={runCheck}
      />

      {err ? <T size={12} color={colors.error} weight="700">{err}</T> : null}

      {report ? (
        <View style={{ gap: 6, marginTop: 4 }}>
          {report.checks.map((c) => (
            <View
              key={c.key}
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: space.sm,
                padding: space.sm,
                borderRadius: radius.md,
                backgroundColor: c.ok ? colors.successSoft : "#FEECEC",
              }}
            >
              <Ionicons
                name={c.ok ? "checkmark-circle" : "close-circle"}
                size={18}
                color={c.ok ? colors.success : colors.error}
                style={{ marginTop: 1 }}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <T size={12} weight="800" color={c.ok ? colors.success : colors.error}>{c.label}</T>
                <T size={12} color={colors.onSurface}>{c.detail}</T>
                {!c.ok && c.key === "user_photo" ? (
                  <Btn
                    small
                    variant="ghost"
                    label="Upload Photo in Profile →"
                    onPress={() => router.push("/profile")}
                  />
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}
