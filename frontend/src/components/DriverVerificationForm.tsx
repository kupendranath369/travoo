import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { DocFile, DocKind, DocPhotos } from "@/src/components/DocPhotos";
import { InstantVerifyCard, VerifyReport } from "@/src/components/InstantVerifyCard";
import { useToast } from "@/src/components/toast";
import { Btn, Card, Field, Header, Loading, T, radius, space } from "@/src/components/ui";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { useOtpEnabled } from "@/src/useOtp";
import { aadhaarMask, extractAadhaarInfo, extractLicenceInfo, extractRCInfo, extractTextFromImage } from "@/src/utils/ocr";

const EMPTY = { aadhaar_no: "", licence_no: "", rc_no: "", licence_expiry: "", vehicle_name: "" };
const DMY = /^\d{2}-\d{2}-\d{4}$/;
const realDate = (s: string) => {
  if (!DMY.test(s)) return false;
  const [d, m, y] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};
const dmyMask = (x: string) => {
  const d = x.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join("-");
};

/** Manual driver verification: 4 documents (licence front/back, Aadhaar, RC) + 4 typed details. Admin approves by hand. */
export function DriverVerificationForm() {
  const otpOn = useOtpEnabled();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { user } = useAuth();
  const [prof, setProf] = useState<{ files: DocFile[]; kinds: DocKind[]; missing: string[] } | null>(null);
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState<string>("");
  const [scanNote, setScanNote] = useState<string>("");
  const [verifyReport, setVerifyReport] = useState<VerifyReport | null>(null);
  const [err, setErr] = useState("");
  const [fieldErr, setFieldErr] = useState<Partial<Record<keyof typeof EMPTY, string>>>({});

  const scanDocument = useCallback(async (kind: string, file: { uri: string; isPdf: boolean }) => {
    if (file.isPdf) return;
    const isDL = kind === "licence_front" || kind === "licence_back" || kind === "licence";
    const isRC = kind === "rc";
    const isAadhaar = kind === "id_proof";
    if (!isDL && !isRC && !isAadhaar) return;
    setScanning(isAadhaar ? "Reading Aadhaar number..." : isDL ? "Reading Driving Licence details..." : "Reading Vehicle RC details...");
    setScanNote("");
    try {
      const res = await extractTextFromImage(file.uri);
      if (!res.text) {
        setScanning("");
        return;
      }
      const filled: string[] = [];
      if (isAadhaar) {
        const info = extractAadhaarInfo(res.text);
        if (info.aadhaarNo) {
          setF((prev) => ({ ...prev, aadhaar_no: info.aadhaarNo || prev.aadhaar_no }));
          filled.push("Aadhaar No");
          setFieldErr((e) => ({ ...e, aadhaar_no: undefined }));
        }
      } else if (isDL) {
        const info = extractLicenceInfo(res.text);
        setF((prev) => ({
          ...prev,
          licence_no: info.licenceNo || prev.licence_no,
          licence_expiry: info.expiry || prev.licence_expiry,
        }));
        if (info.licenceNo) {
          filled.push("Licence No");
          setFieldErr((e) => ({ ...e, licence_no: undefined }));
        }
        if (info.expiry) {
          filled.push("Expiry Date");
          setFieldErr((e) => ({ ...e, licence_expiry: undefined }));
        }
      } else if (isRC) {
        const info = extractRCInfo(res.text);
        setF((prev) => ({
          ...prev,
          rc_no: info.rcNo || prev.rc_no,
          vehicle_name: info.vehicleName || prev.vehicle_name,
        }));
        if (info.rcNo) {
          filled.push("RC No");
          setFieldErr((e) => ({ ...e, rc_no: undefined }));
        }
        if (info.vehicleName) {
          filled.push("Vehicle Name");
          setFieldErr((e) => ({ ...e, vehicle_name: undefined }));
        }
      }
      if (filled.length) {
        const msg = `Auto-filled from photo: ${filled.join(", ")}`;
        setScanNote(msg);
        toast(msg);
      } else {
        setScanNote("Could not read text clearly — please verify or enter details below.");
      }
    } catch {
      setScanNote("Could not auto-read photo — please enter details manually.");
    }
    setScanning("");
  }, [toast]);

  const load = useCallback(async () => {
    const r = await api("/driver/profile");
    setProf({ files: r.files ?? [], kinds: r.kinds ?? [], missing: r.missing ?? [] });
  }, []);
  useFocusEffect(useCallback(() => { load().catch((e) => setErr(e.message)); }, [load]));

  if (!prof) return <View style={{ flex: 1, backgroundColor: colors.surface }}><Header title={t("verify.title")} /><Loading /></View>;
  const missing = prof.missing;
  const labelOf = (k: string) => prof.kinds.find((x) => x.kind === k)?.label ?? k;
  const required = prof.kinds.filter((k) => k.required).length;
  const phone = user?.phone_e164 ? `+${user.phone_e164}` : user?.phone ?? "";
  const phoneOk = /^[6-9]\d{9}$/.test((user?.phone ?? "").replace(/\D/g, "").slice(-10));

  const submit = async () => {
    const fe: typeof fieldErr = {};
    if (f.aadhaar_no.replace(/\D/g, "").length !== 12) fe.aadhaar_no = "Enter your valid 12-digit Aadhaar number";
    if (f.licence_no.replace(/\s/g, "").length < 10) fe.licence_no = "Enter a valid Indian driving licence number (e.g. KA0120200012345)";
    if (f.rc_no.replace(/\s/g, "").length < 6) fe.rc_no = "Enter the RC (registration) number, e.g. KA01AB1234";
    if (!realDate(f.licence_expiry)) fe.licence_expiry = "Enter a real date as DD-MM-YYYY";
    if (f.vehicle_name.trim().length < 2) fe.vehicle_name = "Enter the vehicle make and model";
    setFieldErr(fe);
    if (missing.length) return setErr(`Incomplete documents — please upload: ${missing.map(labelOf).join(", ")}`);
    if (Object.keys(fe).length) return setErr("Please fix the highlighted fields");
    if (otpOn && !phoneOk) return setErr("Verify your mobile number in Profile first");
    setBusy(true);
    setErr("");
    try {
      const r = await api("/driver/verification", {
        body: {
          ...f,
          aadhaar_no: f.aadhaar_no.replace(/\D/g, ""),
          licence_no: f.licence_no.replace(/\s/g, ""),
          rc_no: f.rc_no.replace(/\s/g, ""),
        },
      });
      toast(r.status === "approved" ? "Instant Verification Approved!" : t(`verify.status.${r.status}`));
      if (router.canGoBack()) router.back();
      else router.replace("/driver");
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const fld = (k: keyof typeof EMPTY, label: string, extra: object) => (
    <View style={{ gap: 4 }}>
      <Field
        testID={`verify-${k.replace("_", "-")}`}
        label={label}
        value={f[k]}
        onChangeText={(x) => {
          setF({
            ...f,
            [k]: k === "aadhaar_no" ? aadhaarMask(x) : k === "licence_expiry" ? dmyMask(x) : k === "vehicle_name" ? x : x.toUpperCase(),
          });
          setFieldErr({ ...fieldErr, [k]: undefined });
        }}
        {...extra}
      />
      {fieldErr[k] ? <T testID={`verify-${k.replace("_", "-")}-error`} size={12} color={colors.error}>{fieldErr[k]}</T> : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <Header title={t("verify.title")} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}>
        <Card style={{ gap: space.md }}>
          <T weight="800">1. Upload documents</T>
          <T size={12} color={colors.muted}>Driving licence (front and back), Aadhaar card and vehicle RC. JPG, PNG or PDF. Documents are stored privately and only Travoo verification staff can open them.</T>
          <DocPhotos files={prof.files} kinds={prof.kinds} editable onChanged={() => load().catch(() => {})} onFilePicked={scanDocument} />
          <T testID="verify-photos-progress" size={12} weight="700" color={missing.length ? colors.muted : colors.success}>
            {required - missing.length} of {required} required documents uploaded
          </T>
        </Card>

        <Card style={{ gap: space.md }}>
          <T weight="800">2. Document details (auto-filled when you upload)</T>
          {scanning ? (
            <View testID="verify-ocr-scanning" style={{ flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.brandSoft }}>
              <ActivityIndicator size="small" color={colors.brandPrimary} />
              <T size={12} weight="700" color={colors.brandPrimary}>{scanning}</T>
            </View>
          ) : scanNote ? (
            <View testID="verify-ocr-note" style={{ padding: space.sm, borderRadius: radius.md, backgroundColor: colors.successSoft }}>
              <T size={12} weight="700" color={colors.success}>{scanNote}</T>
            </View>
          ) : null}
          {fld("aadhaar_no", "Aadhaar Number (12 digits)", { placeholder: "1234 5678 9012", keyboardType: "number-pad", maxLength: 14 })}
          {fld("licence_no", "Driving Licence Number", { autoCapitalize: "characters", placeholder: "KA0120200001234" })}
          {fld("rc_no", "Vehicle RC Number", { autoCapitalize: "characters", placeholder: "KA01AB1234" })}
          {fld("licence_expiry", "Driving Licence Expiry Date", { placeholder: "DD-MM-YYYY", keyboardType: "number-pad", maxLength: 10 })}
          {fld("vehicle_name", "Vehicle Name", { placeholder: "Maruti Suzuki Dzire" })}
          <View testID="verify-registered-phone" style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <T size={13} color={colors.muted} style={{ flex: 1 }}>{phoneOk ? `Registered mobile: ${phone}${user?.phone_verified ? " (verified)" : ""}` : otpOn ? "No mobile number on your account. Add it in Profile (Edit profile, or verify by OTP)." : "Mobile number is optional for now. You can add it in Profile."}</T>
            {!phoneOk && otpOn ? <Btn small variant="ghost" testID="verify-add-phone" label="Add" onPress={() => router.push("/profile")} /> : null}
          </View>
        </Card>

        <InstantVerifyCard
          licence_no={f.licence_no}
          licence_expiry={f.licence_expiry}
          aadhaar_no={f.aadhaar_no}
          rc_no={f.rc_no}
          vehicle_name={f.vehicle_name}
          require_rc
          report={verifyReport}
          onReport={setVerifyReport}
        />

        {err ? <T testID="verify-error" color={colors.error} weight="700">{err}</T> : null}
        <Btn testID="verify-submit-button" icon="shield-checkmark-outline" label="Instant Verify & Submit" onPress={submit} loading={busy} />
        <Btn testID="verify-cancel-button" variant="ghost" label={t("common.cancel")} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      </KeyboardAwareScrollView>
    </View>
  );
}
