import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Loc, pictureUrl } from "@/src/api";
import { DocPhotos } from "@/src/components/DocPhotos";
import { InstantVerifyCard, VerifyReport } from "@/src/components/InstantVerifyCard";
import { HomeLocationField } from "@/src/components/localdriver/HomeLocationModal";
import { float, ITEM_LABEL, LanguageSelect, ServiceCard } from "@/src/components/localdriver/parts";
import { VehicleForm } from "@/src/components/localdriver/VehicleForm";
import { VehicleRow } from "@/src/components/localdriver/VehicleRow";
import { Taluk } from "@/src/components/TalukPicker";
import { useToast } from "@/src/components/toast";
import { Avatar, Badge, Btn, Card, Field, T, radius, space } from "@/src/components/ui";
import { useTheme } from "@/src/theme";
import { useOtpEnabled } from "@/src/useOtp";
import { aadhaarMask, extractAadhaarInfo, extractLicenceInfo, extractTextFromImage } from "@/src/utils/ocr";

const dmyMask = (x: string) => {
  const digits = x.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join("-");
};

export type Draft = { place: Loc | null; taluk: Taluk | null; languages: string[]; licence_no: string; licence_expiry: string; aadhaar_no: string; services: string[]; vehicle_ids: string[] };

const Flag = ({ k, items }: { k: string; items: string[] }) => items.includes(k) ? <Badge testID={`pro-flag-${k}`} icon="alert-circle" label={`Fix: ${ITEM_LABEL[k]}`} tone="error" /> : null;

export function StepBasic({ me, d, set, items }: { me: any; d: Draft; set: (p: Partial<Draft>) => void; items: string[] }) {
  const { colors } = useTheme();
  const router = useRouter();
  const otpOn = useOtpEnabled();
  const p = me.personal;
  return (
    <View style={{ gap: space.lg }}>
      <Card testID="pro-personal-card" style={[float, { flexDirection: "row", gap: space.md, alignItems: "center", borderWidth: 0 }]}>
        <Avatar name={p.name} uri={pictureUrl(p.picture)} size={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="800" size={16}>{p.name}</T>
          <T size={12} color={colors.muted}>{p.phone || "No mobile number"} · {p.dob || "DOB not set"} · {p.gender ? p.gender[0].toUpperCase() + p.gender.slice(1) : "Gender not set"}</T>
          <T size={11} color={colors.muted}>From your Travoo profile</T>
        </View>
        <Pressable testID="pro-edit-profile" onPress={() => router.push("/profile")} hitSlop={10}><Ionicons name="create-outline" size={20} color={colors.brandTertiary} /></Pressable>
      </Card>
      {otpOn && !p.phone_ok ? <T testID="pro-phone-warning" size={13} color={colors.error}>Add your mobile number in Profile before submitting.</T> : null}
      <View style={{ gap: space.sm }}>
        <T weight="800">Home location</T>
        <Flag k="home" items={items} />
        <HomeLocationField place={d.place} taluk={d.taluk} onChange={set} testPrefix="pro-home" />
      </View>
      <View style={{ gap: space.sm }}>
        <T weight="800">Languages you speak</T>
        <Flag k="languages" items={items} />
        <LanguageSelect testPrefix="pro-lang" value={d.languages} onChange={(languages) => set({ languages })} />
      </View>
    </View>
  );
}

export function StepDocs({ me, d, set, items, reload }: { me: any; d: Draft; set: (p: Partial<Draft>) => void; items: string[]; reload: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState("");
  const [verifyReport, setVerifyReport] = useState<VerifyReport | null>(null);
  const reuse = me.docs_locked && !me.missing.length;

  const runOcr = async (uri: string, mode: "dl" | "aadhaar" = "dl") => {
    setScanning(true);
    setScanNote("");
    try {
      const res = await extractTextFromImage(uri);
      if (res.text) {
        if (mode === "aadhaar") {
          const info = extractAadhaarInfo(res.text);
          if (info.aadhaarNo) {
            set({ aadhaar_no: info.aadhaarNo });
            const msg = `Auto-fetched Aadhaar Number: ${info.aadhaarNo}`;
            setScanNote(msg);
            toast(msg);
          } else {
            setScanNote("Could not read Aadhaar number clearly — please enter your 12-digit Aadhaar number below.");
          }
        } else {
          const info = extractLicenceInfo(res.text);
          const patch: Partial<Draft> = {};
          const filled: string[] = [];
          if (info.licenceNo) { patch.licence_no = info.licenceNo; filled.push("Licence No"); }
          if (info.expiry) { patch.licence_expiry = info.expiry; filled.push("Expiry Date"); }
          if (filled.length) {
            set(patch);
            const msg = `Auto-fetched from Driving Licence: ${filled.join(", ")}`;
            setScanNote(msg);
            toast(msg);
          } else {
            setScanNote("Could not read Driving Licence clearly — try DigiLocker or enter manually.");
          }
        }
      }
    } catch {
      setScanNote("Could not scan image — try DigiLocker or enter manually.");
    }
    setScanning(false);
  };

  const onFilePicked = (kind: string, file: { uri: string; isPdf: boolean }) => {
    if (file.isPdf) return;
    if (kind === "licence_front" || kind === "licence_back" || kind === "licence") {
      runOcr(file.uri, "dl");
    } else if (kind === "id_proof") {
      runOcr(file.uri, "aadhaar");
    }
  };

  return (
    <View style={{ gap: space.lg }}>
      {reuse ? (
        <View testID="pro-docs-reused" style={{ flexDirection: "row", gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.successSoft }}>
          <Ionicons name="shield-checkmark" size={20} color={colors.success} />
          <T size={13} style={{ flex: 1 }}>Using the documents you already submitted in Carpool Driver Verification. No need to upload again.</T>
        </View>
      ) : <T size={13} color={colors.muted}>Driving licence (front and back) and Aadhaar front only. Uploading your Driving Licence automatically reads the number &amp; expiry date.</T>}
      {["licence_front", "licence_back", "id_proof"].map((k) => <Flag key={k} k={k} items={items} />)}
      <DocPhotos
        files={me.files}
        kinds={me.kinds}
        editable={!me.docs_locked || me.missing.length > 0 || items.some((k) => ["licence_front", "licence_back", "id_proof"].includes(k))}
        onChanged={reload}
        onFilePicked={onFilePicked}
      />
      {me.licence_on_file && !items.includes("licence_no") ? (
        <Card testID="pro-licence-on-file" style={{ gap: 2 }}>
          <T weight="700">Licence {me.licence_masked}</T>
          <T size={12} color={colors.muted}>Valid until {me.licence_expiry_on_file} · from Carpool Driver Verification</T>
        </Card>
      ) : (
        <View style={{ gap: space.md }}>
          {scanning ? (
            <View testID="pro-ocr-scanning" style={{ flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.brandSoft }}>
              <ActivityIndicator size="small" color={colors.brandPrimary} />
              <T size={12} weight="700" color={colors.brandPrimary}>Reading uploaded document details automatically...</T>
            </View>
          ) : scanNote ? (
            <View testID="pro-ocr-note" style={{ padding: space.sm, borderRadius: radius.md, backgroundColor: colors.successSoft }}>
              <T size={12} weight="700" color={colors.success}>{scanNote}</T>
            </View>
          ) : null}
          <Field
            testID="pro-aadhaar-no"
            label="Aadhaar Number (12 digits)"
            placeholder="1234 5678 9012"
            value={d.aadhaar_no}
            onChangeText={(x) => set({ aadhaar_no: aadhaarMask(x) })}
            maxLength={14}
            keyboardType="number-pad"
          />
          <Flag k="licence_no" items={items} />
          <Field testID="pro-licence-no" label="Driving licence number" placeholder="KA0120201234567" autoCapitalize="characters" value={d.licence_no} onChangeText={(x) => set({ licence_no: x.toUpperCase() })} maxLength={20} />
          <Flag k="licence_expiry" items={items} />
          <Field testID="pro-licence-expiry" label="Licence valid until (DD-MM-YYYY)" placeholder="31-12-2030" value={d.licence_expiry} onChangeText={(x) => set({ licence_expiry: dmyMask(x) })} maxLength={10} keyboardType="number-pad" />
        </View>
      )}
      <InstantVerifyCard
        licence_no={d.licence_no || me.profile?.licence_no}
        licence_expiry={d.licence_expiry || me.licence_expiry_on_file}
        aadhaar_no={d.aadhaar_no}
        require_rc={false}
        report={verifyReport}
        onReport={setVerifyReport}
      />
    </View>
  );
}

export function StepServices({ me, d, set, items, reload }: { me: any; d: Draft; set: (p: Partial<Draft>) => void; items: string[]; reload: () => void }) {
  const { colors } = useTheme();
  const [form, setForm] = useState<any>(null);
  const toggle = (s: string) => set({ services: d.services.includes(s) ? d.services.filter((x) => x !== s) : [...d.services, s] });
  const book = d.services.includes("book");
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: "row", gap: space.md }}>
        <ServiceCard testID="pro-service-rent" icon="key-outline" title="Rent a Driver" desc="Drive the customer's own vehicle. No vehicle needed." active={d.services.includes("rent")} onPress={() => toggle("rent")} />
        <ServiceCard testID="pro-service-book" icon="car-sport-outline" title="Book a Car" desc="You provide the vehicle and drive." active={book} onPress={() => toggle("book")} note="Approved vehicle required" />
      </View>
      {book ? (
        <View testID="pro-book-vehicles" style={{ gap: space.sm }}>
          <T weight="800">Vehicles for Book a Car</T>
          <Flag k="vehicles" items={items} />
          {me.vehicles.length ? <T size={12} color={colors.muted}>Select from your vehicle list (shared with Carpool).</T> : null}
          {me.vehicles.map((v: any) => (
            <VehicleRow key={v.vehicle_id} v={v} selected={d.vehicle_ids.includes(v.vehicle_id)} onEdit={() => setForm(v)}
              onSelect={() => set({ vehicle_ids: d.vehicle_ids.includes(v.vehicle_id) ? d.vehicle_ids.filter((x) => x !== v.vehicle_id) : [...d.vehicle_ids, v.vehicle_id] })} />
          ))}
          {form ? (
            <VehicleForm initial={form.vehicle_id ? form : undefined} forBook onCancel={() => setForm(null)}
              onSaved={(v) => { setForm(null); set({ vehicle_ids: [...new Set([...d.vehicle_ids, v.vehicle_id])] }); reload(); }} />
          ) : <Btn testID="pro-add-vehicle" variant="outline" icon="add" label="Add vehicle" onPress={() => setForm({})} />}
        </View>
      ) : null}
    </View>
  );
}
