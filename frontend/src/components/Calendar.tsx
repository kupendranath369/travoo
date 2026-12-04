import Ionicons from "@react-native-vector-icons/ionicons";
import React, { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isoDate } from "@/src/components/DateChips";
import { Btn, T, radius, space } from "@/src/components/ui";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";

const isoToDmy = (iso: string | null) => {
  if (!iso || iso.length < 10) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}-${m}-${y}` : "";
};

const dmyMask = (raw: string) => {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join("-");
};

const dmyToIso = (dmy: string): string | null => {
  if (!/^\d{2}-\d{2}-\d{4}$/.test(dmy)) return null;
  const [dd, mm, yyyy] = dmy.split("-").map(Number);
  const dt = new Date(yyyy, mm - 1, dd);
  if (dt.getFullYear() !== yyyy || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return null;
  return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
};

/** Month-grid calendar + auto-hyphen DD-MM-YYYY input in a bottom sheet. */
export function DateField({ label, value, onChange, marked, allowClear, testID }: { label: string; value: string | null; onChange: (d: string | null) => void; marked?: Set<string>; allowClear?: boolean; testID: string }) {
  const { colors } = useTheme();
  const { t, fmtDate } = useI18n();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const today = isoDate(new Date());
  const [typed, setTyped] = useState(() => isoToDmy(value));
  const [typeErr, setTypeErr] = useState("");
  const [cursor, setCursor] = useState(() => {
    const d = value ? new Date(`${value}T00:00:00`) : new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  useEffect(() => {
    setTyped(isoToDmy(value));
    setTypeErr("");
  }, [value, open]);

  const days = useMemo(() => {
    const first = (cursor.getDay() + 6) % 7; // Monday first
    const n = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    return [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => isoDate(new Date(cursor.getFullYear(), cursor.getMonth(), i + 1)))];
  }, [cursor]);
  const dayNames = t("v2.days").split(",");
  const minMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

  const onTypeDate = (raw: string) => {
    const masked = dmyMask(raw);
    setTyped(masked);
    setTypeErr("");
    if (masked.length === 10) {
      const iso = dmyToIso(masked);
      if (!iso) {
        setTypeErr("Enter a valid date (DD-MM-YYYY)");
      } else if (iso < today) {
        setTypeErr("Date cannot be in the past");
      } else {
        const [y, m] = iso.split("-").map(Number);
        setCursor(new Date(y, m - 1, 1));
        onChange(iso);
      }
    }
  };

  return (
    <>
      <Pressable testID={testID} onPress={() => setOpen(true)} style={{ flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56 }}>
        <Ionicons name="calendar-outline" size={20} color={colors.brandPrimary} />
        <View style={{ flex: 1 }}>
          <T size={12} color={colors.muted}>{label}</T>
          <T testID={`${testID}-value`} size={15} weight="700">{value ? isoToDmy(value) : t("search.any_date")}</T>
        </View>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim }} onPress={() => setOpen(false)} />
        <View testID={`${testID}-calendar`} style={{ backgroundColor: colors.surfaceSecondary, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}>
          <View style={{ gap: 4 }}>
            <T size={12} weight="700" color={colors.muted}>Enter Date (DD-MM-YYYY)</T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <TextInput
                testID={`${testID}-dmy-input`}
                value={typed}
                onChangeText={onTypeDate}
                placeholder="DD-MM-YYYY"
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
                maxLength={10}
                style={{
                  flex: 1,
                  height: 46,
                  borderRadius: radius.md,
                  borderWidth: 1.5,
                  borderColor: typeErr ? colors.error : colors.brandPrimary,
                  backgroundColor: colors.surface,
                  paddingHorizontal: space.md,
                  fontSize: 16,
                  fontWeight: "700",
                  color: colors.onSurface,
                  letterSpacing: 1,
                }}
              />
              {typed.length === 10 && !typeErr ? (
                <Btn small label="Done" onPress={() => setOpen(false)} />
              ) : null}
            </View>
            {typeErr ? <T size={12} color={colors.error}>{typeErr}</T> : null}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Pressable testID={`${testID}-prev`} disabled={cursor <= minMonth} hitSlop={10} onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} style={{ opacity: cursor <= minMonth ? 0.3 : 1 }}>
              <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
            </Pressable>
            <T size={16} weight="800">{fmtDate(isoDate(cursor), { month: "long", year: "numeric" })}</T>
            <Pressable testID={`${testID}-next`} hitSlop={10} onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}>
              <Ionicons name="chevron-forward" size={24} color={colors.onSurface} />
            </Pressable>
          </View>
          <View style={{ flexDirection: "row" }}>
            {dayNames.map((d) => <T key={d} size={12} weight="700" color={colors.muted} center style={{ flex: 1 }}>{d}</T>)}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {days.map((d, i) => {
              const past = !!d && d < today;
              const sel = d === value;
              return (
                <View key={i} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 2 }}>
                  {d ? (
                    <Pressable testID={`${testID}-day-${d}`} disabled={past} onPress={() => { onChange(d); setOpen(false); }} style={{ flex: 1, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: sel ? colors.brandPrimary : d === today ? colors.brandSoft : "transparent", opacity: past ? 0.3 : 1 }}>
                      <T weight={sel ? "800" : "500"} color={sel ? colors.onBrandPrimary : colors.onSurface}>{Number(d.slice(8))}</T>
                      {marked?.has(d) ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: sel ? colors.onBrandPrimary : colors.brandTertiary, marginTop: 1 }} /> : null}
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
          {marked ? <T size={12} color={colors.muted}>● {t("v2.rides_on_day")}</T> : null}
          {allowClear ? <Btn small variant="ghost" label={t("search.any_date")} onPress={() => { onChange(null); setOpen(false); }} testID={`${testID}-any`} /> : null}
        </View>
      </Modal>
    </>
  );
}
