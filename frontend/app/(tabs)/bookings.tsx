import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { FlatList, Modal, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { RideCard } from "@/src/components/RideCard";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Empty, ErrorBox, Loading, T, radius, space, statusTone } from "@/src/components/ui";
import { inr, useI18n } from "@/src/i18n";
import { usesNativeTabs } from "@/src/navigation";
import { useTheme } from "@/src/theme";

const REQ_STATUS: Record<string, { label: string; tone: "info" | "success" | "accent" | "error" | "muted" }> = {
  active: { label: "Active", tone: "info" },
  ride_found: { label: "Ride Found", tone: "success" },
  booked: { label: "Booked", tone: "accent" },
  cancelled: { label: "Cancelled", tone: "error" },
  expired: { label: "Expired", tone: "muted" },
};

export default function BookingsScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t, fmtDate, fmtTime } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<"passenger" | "requests" | "driver" | "hire">("passenger");
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [matchModal, setMatchModal] = useState<{ req: any; matches: any[] | null } | null>(null);

  useEffect(() => {
    if (params.tab && ["passenger", "requests", "driver", "hire"].includes(params.tab)) {
      setRows(null);
      setTab(params.tab as any);
    }
  }, [params.tab]);

  const load = useCallback(async () => {
    setErr("");
    try {
      const path =
        tab === "passenger"
          ? "/bookings/mine"
          : tab === "requests"
            ? "/ride-requests/mine"
            : tab === "hire"
              ? "/hire/bookings"
              : "/trips/mine";
      setRows(await api(path));
    } catch (e: any) {
      setErr(e.message);
    }
  }, [tab]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const status = (s: string) => <Badge label={t(`status.${s}`)} tone={statusTone(s)} />;

  const openMatches = async (req: any) => {
    setMatchModal({ req, matches: null });
    try {
      const r = await api<{ matches: any[] }>(`/ride-requests/${req.request_id}/matches`);
      setMatchModal({ req, matches: r.matches ?? [] });
    } catch (e: any) {
      toast(e.message, "error");
      setMatchModal(null);
    }
  };

  const cancelReq = async (rid: string) => {
    try {
      await api(`/ride-requests/${rid}/cancel`, { method: "POST" });
      toast("Ride request cancelled");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  const reactivateReq = async (rid: string) => {
    try {
      await api(`/ride-requests/${rid}/reactivate`, { method: "POST" });
      toast("Ride request reactivated");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={{ paddingTop: insets.top + space.sm, backgroundColor: colors.surfaceSecondary, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <T size={22} weight="800" style={{ paddingHorizontal: space.lg }}>{t("tab.bookings")}</T>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ height: 56, flexGrow: 0 }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, alignItems: "center" }}>
          <Chip testID="bookings-tab-passenger" icon="person-outline" label={t("bookings.as_passenger")} active={tab === "passenger"} onPress={() => { setRows(null); setTab("passenger"); }} />
          <Chip testID="bookings-tab-requests" icon="notifications-outline" label="My Ride Requests" active={tab === "requests"} onPress={() => { setRows(null); setTab("requests"); }} />
          <Chip testID="bookings-tab-driver" icon="car-outline" label={t("bookings.as_driver")} active={tab === "driver"} onPress={() => { setRows(null); setTab("driver"); }} />
          <Chip testID="bookings-tab-hire" icon="key-outline" label={t("v2.hire_bookings")} active={tab === "hire"} onPress={() => { setRows(null); setTab("hire"); }} />
        </ScrollView>
      </View>
      {err ? (
        <ErrorBox message={err} onRetry={load} />
      ) : rows === null ? (
        <Loading />
      ) : (
        <FlatList
          testID="bookings-list"
          data={rows}
          keyExtractor={(i) => i.request_id ?? i.booking_id ?? i.trip_id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: (usesNativeTabs ? insets.bottom : 0) + space.xl }}
          ListEmptyComponent={
            <Empty
              icon={tab === "requests" ? "notifications-off-outline" : "ticket-outline"}
              title={tab === "requests" ? "No ride requests yet" : tab === "passenger" ? t("bookings.empty") : t("bookings.rides_empty")}
            />
          }
          renderItem={({ item }) =>
            tab === "requests" ? (
              (() => {
                const st = REQ_STATUS[item.status] ?? REQ_STATUS.active;
                const editable = item.status === "active" || item.status === "ride_found";
                return (
                  <Card testID={`ride-request-row-${item.request_id}`} style={{ gap: space.sm }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm }}>
                      <T weight="800" style={{ flex: 1 }} numberOfLines={1}>{item.origin?.name} → {item.destination?.name}</T>
                      <Badge label={st.label} tone={st.tone} />
                    </View>
                    <T size={13} color={colors.muted}>
                      {fmtDate(item.date)} · {fmtTime(item.time)}{item.flexible_time ? " (Flexible)" : ""} · {item.seats} passenger{item.seats > 1 ? "s" : ""}
                    </T>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, alignItems: "center" }}>
                      {item.preferred_price ? <Badge icon="pricetag-outline" label={`Max ${inr(item.preferred_price)}/seat`} tone="muted" /> : null}
                      <Badge icon="car-outline" label={`${item.matching_count ?? 0} matching ride${(item.matching_count ?? 0) === 1 ? "" : "s"}`} tone={(item.matching_count ?? 0) > 0 ? "success" : "muted"} />
                    </View>
                    <T size={11} color={colors.muted}>Requested on {fmtDate(item.created_at)}</T>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: 2 }}>
                      {editable ? (
                        <Btn small testID={`req-matches-${item.request_id}`} icon="search" label="Matching Rides" onPress={() => openMatches(item)} />
                      ) : null}
                      {editable ? (
                        <Btn
                          small
                          variant="outline"
                          testID={`req-edit-${item.request_id}`}
                          icon="create-outline"
                          label="Edit"
                          onPress={() => router.push({ pathname: "/request-ride" as any, params: { edit: JSON.stringify(item) } })}
                        />
                      ) : null}
                      {editable ? (
                        <Btn small variant="ghost" testID={`req-cancel-${item.request_id}`} label="Cancel" onPress={() => cancelReq(item.request_id)} />
                      ) : null}
                      {item.status === "booked" && item.booking_id ? (
                        <Btn small variant="outline" label="View Booking" onPress={() => router.push(`/booking/${item.booking_id}`)} />
                      ) : null}
                      {item.status === "booked" && item.can_reactivate ? (
                        <Btn small testID={`req-reactivate-${item.request_id}`} icon="refresh-outline" label="Reactivate Request" onPress={() => reactivateReq(item.request_id)} />
                      ) : null}
                    </View>
                  </Card>
                );
              })()
            ) : tab === "hire" ? (
              <Card testID={`hire-row-${item.booking_id}`} onPress={() => router.push(`/hire/${item.booking_id}`)} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
                  <T weight="800" style={{ flex: 1 }} numberOfLines={1}>{item.route}</T>
                  {status(item.status)}
                </View>
                <T size={13} color={colors.muted}>{t(`v2.svc.${item.service_type}`)} · {fmtDate(item.date)} · {fmtTime(item.time)} · {item.hours}h</T>
                <T weight="800" color={colors.brandPrimary}>{inr(item.service_fee)}</T>
              </Card>
            ) : tab === "passenger" ? (
              <Card testID={`booking-row-${item.booking_id}`} onPress={() => router.push(`/booking/${item.booking_id}`)} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
                  <T weight="800" style={{ flex: 1 }} numberOfLines={1}>{item.route}</T>
                  {status(item.status)}
                </View>
                <T size={13} color={colors.muted}>{fmtDate(item.date)} · {fmtTime(item.time)} · {item.seats} {t("trip.seats")}</T>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <T size={12} color={colors.muted}>{t("booking.id")}: {item.booking_id}</T>
                  <T weight="800" color={colors.brandPrimary}>{inr(item.fare_total)}</T>
                </View>
              </Card>
            ) : (
              <Card testID={`my-trip-row-${item.trip_id}`} onPress={() => router.push(`/trip/${item.trip_id}`)} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
                  <T weight="800" style={{ flex: 1 }} numberOfLines={1}>{item.origin.name} → {item.destination.name}</T>
                  {status(item.status)}
                </View>
                <T size={13} color={colors.muted}>{fmtDate(item.date)} · {fmtTime(item.time)} · {inr(item.price)} {t("ride.per_seat")}</T>
                <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}>
                  <Ionicons name="people-outline" size={16} color={colors.muted} />
                  <T size={13}>{item.seats_total - item.seats_available}/{item.seats_total}</T>
                  {item.pending_count ? <Badge label={`${item.pending_count} ${t("status.pending")}`} tone="warning" /> : null}
                  {item.is_demo ? <Badge label={t("common.demo")} tone="muted" /> : null}
                </View>
              </Card>
            )
          }
        />
      )}

      {/* Matching Rides Modal */}
      <Modal visible={!!matchModal} transparent animationType="slide" onRequestClose={() => setMatchModal(null)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim }} onPress={() => setMatchModal(null)} />
        <View style={{ maxHeight: "80%", backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <T size={18} weight="800">Matching Rides</T>
            <Pressable onPress={() => setMatchModal(null)} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.muted} />
            </Pressable>
          </View>
          {matchModal?.matches === null ? (
            <Loading />
          ) : !matchModal?.matches.length ? (
            <Empty icon="car-outline" title="No matching rides yet" body="We'll notify you as soon as a matching carpool ride is published." />
          ) : (
            <ScrollView contentContainerStyle={{ gap: space.md }}>
              {matchModal.matches.map((tr) => (
                <View key={tr.trip_id} onTouchEnd={() => setMatchModal(null)}>
                  <RideCard trip={tr} seats={matchModal.req.seats} />
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
  );
}
