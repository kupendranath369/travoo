import Ionicons from "@react-native-vector-icons/ionicons";
import * as WebBrowser from "expo-web-browser";
import React, { useState } from "react";
import { Modal, Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Btn, Field, T, radius, space } from "@/src/components/ui";
import { useTheme } from "@/src/theme";
import { extractLicenceInfo } from "@/src/utils/ocr";

const dmyMask = (x: string) => {
  const d = x.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join("-");
};

export function DigiLockerModal({
  visible,
  onClose,
  onFetched,
}: {
  visible: boolean;
  onClose: () => void;
  onFetched: (data: { licence_no?: string; licence_expiry?: string }) => void;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [dlNo, setDlNo] = useState("");
  const [expiry, setExpiry] = useState("");
  const [raw, setRaw] = useState("");
  const [err, setErr] = useState("");

  const openDigiLocker = async () => {
    try {
      await WebBrowser.openBrowserAsync("https://www.digilocker.gov.in/web/dashboard/issuers");
    } catch {}
  };

  const parsePasted = (text: string) => {
    setRaw(text);
    setErr("");
    if (text.trim().length >= 8) {
      const info = extractLicenceInfo(text);
      if (info.licenceNo) setDlNo(info.licenceNo);
      if (info.expiry) setExpiry(info.expiry);
    }
  };

  const apply = () => {
    const cleanNo = dlNo.replace(/\s/g, "").toUpperCase();
    if (cleanNo.length < 8) return setErr("Enter a valid Driving Licence number (e.g. KA0120200001234)");
    if (expiry && !/^\d{2}-\d{2}-\d{4}$/.test(expiry)) return setErr("Enter expiry date as DD-MM-YYYY");
    onFetched({ licence_no: cleanNo, ...(expiry ? { licence_expiry: expiry } : {}) });
    setDlNo("");
    setExpiry("");
    setRaw("");
    setErr("");
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: colors.scrim }} onPress={onClose} />
      <View
        testID="digilocker-modal"
        style={{
          backgroundColor: colors.surfaceSecondary,
          borderTopLeftRadius: radius.lg,
          borderTopRightRadius: radius.lg,
          padding: space.lg,
          paddingBottom: insets.bottom + space.lg,
          gap: space.md,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brandSoft, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="shield-checkmark" size={22} color={colors.brandPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <T size={17} weight="800">Fetch from DigiLocker</T>
            <T size={12} color={colors.muted}>Ministry of Road Transport &amp; Highways (Parivahan)</T>
          </View>
          <Pressable testID="digilocker-close" onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={24} color={colors.muted} />
          </Pressable>
        </View>

        <Btn
          testID="digilocker-open-portal"
          variant="outline"
          icon="open-outline"
          label="Open DigiLocker (digilocker.gov.in)"
          onPress={openDigiLocker}
        />

        <View style={{ gap: 4 }}>
          <T size={12} weight="700" color={colors.muted}>Paste DigiLocker Driving Licence text / QR data (auto-extracts)</T>
          <TextInput
            testID="digilocker-paste-input"
            multiline
            numberOfLines={3}
            value={raw}
            onChangeText={parsePasted}
            placeholder="Paste text copied from DigiLocker Driving Licence..."
            placeholderTextColor={colors.muted}
            style={{
              minHeight: 68,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surfaceTertiary,
              padding: space.sm,
              color: colors.onSurface,
              fontSize: 13,
              textAlignVertical: "top",
            }}
          />
        </View>

        <Field
          testID="digilocker-dl-no"
          label="Driving Licence Number"
          placeholder="KA0120200001234"
          autoCapitalize="characters"
          value={dlNo}
          onChangeText={(x) => { setDlNo(x.toUpperCase()); setErr(""); }}
          maxLength={20}
        />
        <Field
          testID="digilocker-dl-expiry"
          label="Valid Until (DD-MM-YYYY)"
          placeholder="31-12-2035"
          keyboardType="number-pad"
          value={expiry}
          onChangeText={(x) => { setExpiry(dmyMask(x)); setErr(""); }}
          maxLength={10}
        />

        {err ? <T size={12} color={colors.error} weight="700">{err}</T> : null}

        <Btn testID="digilocker-apply" icon="cloud-download-outline" label="Fetch & Fill Driving Licence Details" onPress={apply} />
      </View>
    </Modal>
  );
}
