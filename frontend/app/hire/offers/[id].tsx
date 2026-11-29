import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, pictureUrl } from "@/src/api";
import { useToast } from "@/src/components/toast";
import { Avatar, Badge, Btn, Card, Chip, Empty, ErrorBox, Header, Loading, Rating, T, radius, space } from "@/src/components/ui";
import { inr, useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";

type SortBy = "lowest_fare" | "highest_rating" | "experience";

export default function SmartFareOffersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { fmtDate, fmtTime } = useI18n();
  const router = useRouter();
  const toast = useToast();

  const [sort, setSort] = useState<SortBy>("lowest_fare");
  const [data, setData] = useState<{ request: any; offers: any[] } | null>(null);
  const [err, setErr] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [newPrice, setNewPrice] = useState("");
  const [reviewOffer, setReviewOffer] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setErr("");
    try {
      const r = await api<{ request: any; offers: any[] }>(`/smart-fare/requests/${id}?sort=${sort}`);
      setData(r);
    } catch (e: any) {
      setErr(e.message || "Could not load driver offers");
    }
  }, [id, sort]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Live poll every 5s while request is open
  useEffect(() => {
    if (data?.request?.status !== "open") return;
    const t = setInterval(() => { load(); }, 5000);
    return () => clearInterval(t);
  }, [data?.request?.status, load]);

  const revisePrice = async () => {
    const val = parseInt(newPrice.replace(/\D/g, ""), 10);
    if (!val) return;
    setBusy(true);
    try {
      await api(`/smart-fare/requests/${id}/price`, { method: "PUT", body: { passenger_offer: val } });
      toast(`Price updated to ${inr(val)}. Drivers have been notified.`);
      setEditOpen(false);
      await load();
    } catch (e: any) {
      toast(e.message, "error");
    }
    setBusy(false);
  };

  const cancelReq = async () => {
    setBusy(true);
    try {
      await api(`/smart-fare/requests/${id}/cancel`, { method: "POST" });
      toast("Fare request cancelled");
      await load();
    } catch (e: any) {
      toast(e.message, "error");
    }
    setBusy(false);
  };

  const confirmBooking = async () => {
    if (!reviewOffer) return;
    setBusy(true);
    try {
      const booking = await api(`/smart-fare/requests/${id}/confirm`, {
        body: { offer_id: reviewOffer.offer_id },
      });
      toast(`Booking confirmed at ${inr(booking.service_fee)}!`);
      setReviewOffer(null);
      router.replace(`/hire/${booking.booking_id}`);
    } catch (e: any) {
      toast(e.message, "error");
      setReviewOffer(null);
      await load();
    }
    setBusy(false);
  };

  if (err && !data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface }}>
        <Header title="Driver Offers" />
        <ErrorBox message={err} onRetry={load} />
      </View>
    );
  }

  if (!data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface }}>
        <Header title="Driver Offers" />
        <Loading />
      </View>
    );
  }

  const req = data.request;
  const offers = data.offers || [];
  const isOpen = req.status === "open";

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <Header title="Driver Offers" />
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }}
      >
        {/* Summary Card */}
        <Card testID="smart-offers-summary" style={{ gap: space.sm }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <T size={16} weight="800" style={{ flex: 1 }}>{req.pickup?.name} → {req.destination?.name}</T>
            <Badge
              label={req.status === "open" ? "Waiting for Offers" : req.status === "confirmed" ? "Confirmed" : req.status === "cancelled" ? "Cancelled" : "Expired"}
              tone={req.status === "open" ? "info" : req.status === "confirmed" ? "success" : "muted"}
            />
          </View>
          <T size={12} color={colors.muted}>
            {fmtDate(req.date)} · {fmtTime(req.time)} · {req.service === "book" ? `Book a Car (${(req.vehicle_category || "sedan").toUpperCase()})` : "Rent a Driver"} · {req.distance_km} km
          </T>
          <View style={{ flexDirection: "row", gap: space.sm, marginTop: 4 }}>
            <View style={{ flex: 1, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.surfaceTertiary }}>
              <T size={11} color={colors.muted}>Recommended Fare</T>
              <T size={16} weight="800">{inr(req.recommended_fare)}</T>
            </View>
            <View style={{ flex: 1, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.brandSoft }}>
              <T size={11} color={colors.brandPrimary}>Your Offer</T>
              <T testID="smart-offers-pax-price" size={16} weight="800" color={colors.brandPrimary}>{inr(req.passenger_offer)}</T>
            </View>
            <View style={{ padding: space.sm, borderRadius: radius.md, backgroundColor: colors.surfaceTertiary, alignItems: "center", minWidth: 74 }}>
              <T size={11} color={colors.muted}>Offers</T>
              <T testID="smart-offers-count" size={16} weight="800">{offers.length}</T>
            </View>
          </View>
          {isOpen ? (
            <View style={{ flexDirection: "row", gap: space.sm, marginTop: 4 }}>
              <Btn
                style={{ flex: 1 }}
                small
                variant="outline"
                icon="create-outline"
                testID="smart-offers-edit-price"
                label="Edit Price"
                onPress={() => {
                  setNewPrice(String(req.passenger_offer));
                  setEditOpen(true);
                }}
              />
              <Btn
                style={{ flex: 1 }}
                small
                variant="ghost"
                testID="smart-offers-cancel"
                label="Cancel Request"
                loading={busy}
                onPress={cancelReq}
              />
            </View>
          ) : req.booking_id ? (
            <Btn small label="View Confirmed Booking" onPress={() => router.replace(`/hire/${req.booking_id}`)} />
          ) : null}
        </Card>

        {/* Sort Chips */}
        {offers.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            <Chip testID="sort-lowest" label="Lowest fare" active={sort === "lowest_fare"} onPress={() => setSort("lowest_fare")} />
            <Chip testID="sort-rating" label="Highest rating" active={sort === "highest_rating"} onPress={() => setSort("highest_rating")} />
            <Chip testID="sort-exp" label="Experience" active={sort === "experience"} onPress={() => setSort("experience")} />
          </ScrollView>
        ) : null}

        {/* Offers List */}
        {offers.length === 0 ? (
          <Card testID="smart-offers-empty" style={{ alignItems: "center", paddingVertical: space.xl, gap: space.sm }}>
            <Ionicons name="hourglass-outline" size={34} color={colors.brandPrimary} />
            <T weight="800" center>Waiting for driver offers</T>
            <T size={13} color={colors.muted} center>
              No driver offers received yet. You can wait, revise your price or cancel your request.
            </T>
          </Card>
        ) : (
          offers.map((o) => {
            const d = o.driver || {};
            return (
              <Card key={o.offer_id} testID={`smart-offer-card-${o.offer_id}`} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                  <Avatar name={d.name || "Driver"} uri={pictureUrl(d.picture)} size={48} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <T weight="800" size={15}>{d.name}</T>
                      {d.verified ? <Ionicons name="shield-checkmark" size={15} color={colors.success} /> : null}
                    </View>
                    <Rating value={d.rating_avg} count={d.rating_count} />
                    <T size={11} color={colors.muted}>
                      {d.completed_trips ?? 0} trips{d.experience_years ? ` · ${d.experience_years} yrs exp` : ""}{d.km_to_pickup != null ? ` · ${d.km_to_pickup} km away` : ""}
                    </T>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <T testID={`smart-offer-price-${o.offer_id}`} size={20} weight="800" color={colors.brandPrimary}>{inr(o.driver_fare)}</T>
                    <Badge
                      label={o.accepted_passenger_fare ? "Accepted your price" : "Driver's own fare"}
                      tone={o.accepted_passenger_fare ? "success" : "info"}
                    />
                  </View>
                </View>

                {req.service === "book" && o.vehicle ? (
                  <T size={12} color={colors.muted}>Vehicle: {o.vehicle.name || `${o.vehicle.make || ""} ${o.vehicle.model || ""}`.trim()} ({(o.vehicle.vtype || "").toUpperCase()})</T>
                ) : null}

                {(o.inclusions || []).length ? (
                  <T size={12} color={colors.success}>Includes: {o.inclusions.join(", ")}</T>
                ) : null}
                {(o.exclusions || []).length ? (
                  <T size={12} color={colors.muted}>Extra / Excluded: {o.exclusions.join(", ")}</T>
                ) : null}
                {o.note ? <T size={12} color={colors.muted}>Note: {o.note}</T> : null}

                <View style={{ flexDirection: "row", gap: space.sm, marginTop: 4 }}>
                  <Btn small variant="outline" label="View Profile" onPress={() => router.push(`/user/${o.driver_id}`)} />
                  {isOpen ? (
                    <Btn style={{ flex: 1 }} small testID={`smart-offer-accept-${o.offer_id}`} label="Accept Driver" onPress={() => setReviewOffer(o)} />
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Edit Passenger Price Modal */}
      <Modal visible={editOpen} transparent animationType="slide" onRequestClose={() => setEditOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim }} onPress={() => setEditOpen(false)} />
        <View style={{ backgroundColor: colors.surfaceSecondary, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}>
          <T size={18} weight="800">Revise Your Offered Fare</T>
          <T size={12} color={colors.muted}>Allowed range: {inr(req.min_offer)} – {inr(req.max_offer)}. Revising your fare will notify drivers and invalidate previous offers.</T>
          <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderColor: colors.brandPrimary, borderRadius: radius.md, paddingHorizontal: space.md, height: 52 }}>
            <T size={20} weight="800">₹ </T>
            <TextInput value={newPrice} onChangeText={(x) => setNewPrice(x.replace(/\D/g, ""))} keyboardType="number-pad" style={{ flex: 1, fontSize: 20, fontWeight: "800", color: colors.onSurface }} />
          </View>
          <Btn label="Update Offered Fare" loading={busy} onPress={revisePrice} />
        </View>
      </Modal>

      {/* Booking Confirmation Review Modal */}
      <Modal visible={!!reviewOffer} transparent animationType="slide" onRequestClose={() => setReviewOffer(null)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim }} onPress={() => setReviewOffer(null)} />
        {reviewOffer ? (
          <View testID="smart-confirm-modal" style={{ backgroundColor: colors.surfaceSecondary, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <T size={18} weight="800">Confirm Booking</T>
              <Pressable onPress={() => setReviewOffer(null)} hitSlop={10}><Ionicons name="close" size={24} color={colors.muted} /></Pressable>
            </View>
            <T weight="800">{req.pickup?.name} → {req.destination?.name}</T>
            <T size={12} color={colors.muted}>{fmtDate(req.date)} · {fmtTime(req.time)} · Driver: {reviewOffer.driver?.name}</T>
            <View style={{ padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceTertiary, gap: 6 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <T size={13} color={colors.muted}>Travoo Recommended Fare</T>
                <T size={13} weight="700">{inr(req.recommended_fare)}</T>
              </View>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <T size={13} color={colors.muted}>Your Offered Fare</T>
                <T size={13} weight="700">{inr(req.passenger_offer)}</T>
              </View>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <T size={13} color={colors.muted}>Driver Quoted Fare</T>
                <T size={13} weight="700">{inr(reviewOffer.driver_fare)}</T>
              </View>
              <View style={{ height: 1, backgroundColor: colors.divider, marginVertical: 2 }} />
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <T size={15} weight="800">Final Agreed Fare</T>
                <T testID="smart-confirm-final-fare" size={18} weight="800" color={colors.brandPrimary}>{inr(reviewOffer.driver_fare)}</T>
              </View>
            </View>
            {(reviewOffer.inclusions || []).length ? <T size={12} color={colors.success}>Included: {reviewOffer.inclusions.join(", ")}</T> : null}
            {(reviewOffer.exclusions || []).length ? <T size={12} color={colors.muted}>Excluded: {reviewOffer.exclusions.join(", ")}</T> : null}
            <T size={11} color={colors.muted}>
              Once confirmed, the final agreed fare is locked and cannot be changed unilaterally. Driver contact number will be shared immediately after confirmation. Free cancellation applies per Travoo policy.
            </T>
            <Btn testID="smart-confirm-booking-btn" icon="checkmark-circle" label="Confirm Booking" loading={busy} onPress={confirmBooking} />
          </View>
        ) : null}
      </Modal>
    </View>
  );
}
