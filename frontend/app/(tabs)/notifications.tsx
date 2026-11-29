import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { FlatList, Modal, Pressable, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Empty, Header, Loading, T, radius, space } from "@/src/components/ui";
import { inr, useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";

const ICON: Record<string, any> = {
  booking_request: "hand-left",
  booking_confirmed: "checkmark-circle",
  new_booking: "ticket",
  booking_rejected: "close-circle",
  booking_cancelled: "close-circle",
  trip_cancelled: "close-circle",
  trip_started: "play-circle",
  trip_completed: "flag",
  new_message: "chatbubble",
  driver_approved: "shield-checkmark",
  driver_rejected: "alert-circle",
  ride_request_match: "car-sport",
  ride_demand: "megaphone",
  smart_fare_request: "cash-outline",
  smart_fare_revised: "pricetag",
  smart_fare_offer: "car-outline",
  smart_fare_accepted: "checkmark-circle",
  smart_fare_cancelled: "close-circle",
  smart_fare_withdrawn: "alert-circle",
};

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t, fmtDate, fmtTime } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [items, setItems] = useState<any[] | null>(null);
  const [alertPref, setAlertPref] = useState<{ enabled: boolean; eligible: boolean } | null>(null);
  const [demandDetail, setDemandDetail] = useState<any | null>(null);

  const load = useCallback(() => {
    api("/notifications")
      .then((r) => {
        setItems((r.items ?? []).filter((x: any) => !x.dismissed));
        api("/notifications/read", { method: "POST" }).catch(() => {});
      })
      .catch(() => setItems([]));
    api<{ enabled: boolean; eligible: boolean }>("/ride-requests/driver-alerts")
      .then(setAlertPref)
      .catch(() => {});
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggleAlerts = async (val: boolean) => {
    setAlertPref((p) => (p ? { ...p, enabled: val } : p));
    try {
      await api("/ride-requests/driver-alerts", { method: "PUT", body: { enabled: val } });
      toast(val ? "Ride-demand alerts enabled" : "Ride-demand alerts muted");
    } catch (e: any) {
      toast(e.message, "error");
      load();
    }
  };

  const dismissDemand = async (rid: string, notifId: string) => {
    setItems((prev) => (prev ? prev.filter((x) => x.notif_id !== notifId) : prev));
    try {
      await api(`/ride-requests/${rid}/dismiss`, { method: "POST" });
    } catch {}
  };

  const openDemand = async (rid: string) => {
    try {
      setDemandDetail(await api(`/ride-requests/${rid}/driver-view`));
    } catch (e: any) {
      toast(e.message, "error");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <Header title={t("notif.title")} />
      {alertPref?.eligible ? (
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.md }}>
          <Card style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
            <View style={{ flex: 1 }}>
              <T weight="700" size={14}>Carpool Ride-Demand Alerts</T>
              <T size={12} color={colors.muted}>Get notified when passengers request rides along your routes</T>
            </View>
            <Switch testID="driver-demand-alerts-toggle" value={alertPref.enabled} onValueChange={toggleAlerts} trackColor={{ true: colors.brandPrimary }} />
          </Card>
        </View>
      ) : null}

      {items === null ? (
        <Loading />
      ) : (
        <FlatList
          testID="notifications-list"
          data={items}
          keyExtractor={(n) => n.notif_id}
          contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: insets.bottom + space.xl }}
          ListEmptyComponent={<Empty icon="notifications-off-outline" title={t("notif.empty")} />}
          renderItem={({ item }) => {
            if (item.type === "ride_request_match") {
              const p = item.params || {};
              return (
                <Card testID={`notification-${item.notif_id}`} style={{ gap: space.sm, borderColor: item.read ? colors.border : colors.brandPrimary }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                    <Ionicons name="car-sport" size={22} color={colors.brandPrimary} />
                    <T weight="800" style={{ flex: 1 }}>
                      A ride matching your {p.origin} to {p.destination} request is now available.
                    </T>
                  </View>
                  <View style={{ gap: 2, paddingLeft: 30 }}>
                    <T size={13} weight="700">
                      {p.driver_name}{p.driver_rating ? ` · ★ ${p.driver_rating}` : ""} · {p.vehicle}
                    </T>
                    <T size={12} color={colors.muted}>
                      {fmtDate(p.date)} · {fmtTime(p.time)} · {p.seats_available} seat{p.seats_available === 1 ? "" : "s"} left · {inr(p.price)}/seat
                    </T>
                    <T size={12} color={colors.muted}>{p.pickup_point} → {p.drop_point}</T>
                  </View>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingLeft: 30, marginTop: 2 }}>
                    <T size={11} color={colors.muted}>{fmtDate(item.created_at, { hour: "2-digit", minute: "2-digit" })}</T>
                    <Btn small testID={`notif-view-ride-${item.notif_id}`} label="View Ride" onPress={() => router.push(`/trip/${p.trip_id || item.ref}`)} />
                  </View>
                </Card>
              );
            }

            if (item.type === "ride_demand") {
              const p = item.params || {};
              const rid = p.request_id || item.ref;
              return (
                <Card testID={`notification-${item.notif_id}`} style={{ gap: space.sm, borderColor: item.read ? colors.border : colors.brandTertiary }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                    <Ionicons name="megaphone" size={22} color={colors.brandTertiary} />
                    <T weight="800" style={{ flex: 1 }}>
                      New ride demand: {p.seats} passenger{p.seats === 1 ? "" : "s"} looking for a ride from {p.origin} to {p.destination} on {fmtDate(p.date)}.
                    </T>
                  </View>
                  <T size={12} color={colors.muted} style={{ paddingLeft: 30 }}>
                    Preferred time: {fmtTime(p.time)}{p.preferred_price ? ` · Max ${inr(p.preferred_price)}/seat` : ""}
                  </T>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingLeft: 30, marginTop: 2 }}>
                    <Btn small variant="outline" testID={`demand-view-${rid}`} label="View Request" onPress={() => openDemand(rid)} />
                    <Btn small testID={`demand-offer-${rid}`} label="Offer a Ride" onPress={() => router.push({ pathname: "/(tabs)/offer", params: { request_id: rid } })} />
                    <Btn small variant="ghost" testID={`demand-dismiss-${rid}`} label="Dismiss" onPress={() => dismissDemand(rid, item.notif_id)} />
                  </View>
                </Card>
              );
            }

            if (item.type === "smart_fare_request" || item.type === "smart_fare_revised" || item.type === "smart_fare_offer" || item.type === "smart_fare_accepted") {
              const p = item.params || {};
              const title =
                item.type === "smart_fare_request"
                  ? `New trip request: ${p.pickup} to ${p.destination}. Passenger offered ${inr(p.passenger_offer)}.`
                  : item.type === "smart_fare_revised"
                    ? `Passenger revised offer to ${inr(p.passenger_offer)} for ${p.pickup} to ${p.destination}.`
                    : item.type === "smart_fare_offer"
                      ? `${p.driver_name} offered ${inr(p.driver_fare)} for ${p.pickup} to ${p.destination}.`
                      : `Your fare offer of ${inr(p.fare)} was accepted for ${p.route}!`;
              const dest =
                item.type === "smart_fare_offer"
                  ? `/hire/offers/${p.request_id || item.ref}`
                  : item.type === "smart_fare_accepted"
                    ? `/hire/${p.booking_id || item.ref}`
                    : "/hire/requests";
              return (
                <Card testID={`notification-${item.notif_id}`} onPress={() => router.push(dest as any)} style={{ flexDirection: "row", gap: space.md, alignItems: "center", padding: space.md, borderColor: item.read ? colors.border : colors.brandPrimary }}>
                  <Ionicons name={ICON[item.type] ?? "cash-outline"} size={22} color={colors.brandPrimary} />
                  <View style={{ flex: 1 }}>
                    <T weight={item.read ? "500" : "700"}>{title}</T>
                    <T size={11} color={colors.muted}>{fmtDate(item.created_at, { hour: "2-digit", minute: "2-digit" })}</T>
                  </View>
                </Card>
              );
            }

            return (
              <Card
                testID={`notification-${item.notif_id}`}
                onPress={() =>
                  item.ref &&
                  router.push(
                    item.type === "new_message"
                      ? `/chat/${item.ref}`
                      : item.ref.startsWith("LHR-")
                        ? "/hire/requests"
                        : item.ref.startsWith("HIR-")
                          ? `/hire/${item.ref}`
                          : `/booking/${item.ref}`,
                  )
                }
                style={{ flexDirection: "row", gap: space.md, alignItems: "center", padding: space.md, borderColor: item.read ? colors.border : colors.brandPrimary }}
              >
                <Ionicons name={ICON[item.type] ?? "notifications"} size={22} color={colors.brandPrimary} />
                <View style={{ flex: 1 }}>
                  <T weight={item.read ? "500" : "700"}>{t(`notif.${item.type}`, item.params)}</T>
                  <T size={11} color={colors.muted}>{fmtDate(item.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</T>
                </View>
              </Card>
            );
          }}
        />
      )}

      {/* Driver Demand Details Modal */}
      <Modal visible={!!demandDetail} transparent animationType="slide" onRequestClose={() => setDemandDetail(null)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim }} onPress={() => setDemandDetail(null)} />
        {demandDetail ? (
          <View style={{ backgroundColor: colors.surfaceSecondary, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <T size={18} weight="800">Passenger Ride Demand</T>
              <Pressable onPress={() => setDemandDetail(null)} hitSlop={10}>
                <Ionicons name="close" size={24} color={colors.muted} />
              </Pressable>
            </View>
            <T size={16} weight="800">{demandDetail.origin?.name} → {demandDetail.destination?.name}</T>
            <T size={13} color={colors.muted}>Pickup: {demandDetail.pickup_address}</T>
            <T size={13} color={colors.muted}>Drop: {demandDetail.drop_address}</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              <Badge icon="calendar-outline" label={`${fmtDate(demandDetail.date)} · ${fmtTime(demandDetail.time)}`} tone="info" />
              <Badge icon="people-outline" label={`${demandDetail.seats} passenger${demandDetail.seats > 1 ? "s" : ""}`} tone="muted" />
              {demandDetail.preferred_price ? <Badge icon="pricetag-outline" label={`Max ${inr(demandDetail.preferred_price)}/seat`} tone="accent" /> : null}
            </View>
            {demandDetail.instructions ? <T size={13}>Note: {demandDetail.instructions}</T> : null}
            <T size={11} color={colors.muted}>Offer a ride only if you genuinely intend to travel this route. You can review and adjust all details before publishing.</T>
            <Btn
              label="Offer a Ride"
              icon="car-outline"
              onPress={() => {
                const rid = demandDetail.request_id;
                setDemandDetail(null);
                router.push({ pathname: "/(tabs)/offer", params: { request_id: rid } });
              }}
            />
          </View>
        ) : null}
      </Modal>
    </View>
  );
}
