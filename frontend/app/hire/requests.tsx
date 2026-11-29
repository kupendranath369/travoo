import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Modal, Pressable, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { confirmAction, SERVICE_LABEL, TYPE_LABEL } from "@/src/components/LocalDriverParts";
import { fmtDur } from "@/src/components/RideCard";
import { useToast } from "@/src/components/toast";
import { Badge, Btn, Card, Chip, Empty, Header, Loading, T, radius, space } from "@/src/components/ui";
import { inr, useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";

/** Local-taluk hire requests + Smart Fare requests (Accept passenger fare, Offer My Fare with inclusions, Decline). */
export default function HireRequests() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { fmtDate, fmtTime } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<{ mine: any[]; inbox: any[] } | null>(null);
  const [sfInbox, setSfInbox] = useState<any[]>([]);
  const [sfMine, setSfMine] = useState<any[]>([]);
  const [tab, setTab] = useState<"inbox" | "mine">("inbox");
  const [busy, setBusy] = useState("");
  const [quoteModal, setQuoteModal] = useState<any | null>(null);
  const [quoteFare, setQuoteFare] = useState("");
  const [inclusions, setInclusions] = useState<string[]>([]);
  const [quoteNote, setQuoteNote] = useState("");

  const load = useCallback(async () => {
    const [hr, sfi, sfm] = await Promise.all([
      api<{ mine: any[]; inbox: any[] }>("/hire/requests").catch(() => ({ mine: [], inbox: [] })),
      api<any[]>("/smart-fare/driver/inbox").catch(() => []),
      api<any[]>("/smart-fare/requests/mine").catch(() => []),
    ]);
    setData(hr);
    setSfInbox(sfi);
    setSfMine(sfm);
    if (!hr.inbox.length && !sfi.length && (hr.mine.length || sfm.length)) setTab("mine");
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const act = async (rid: string, action: string) => {
    setBusy(rid + action);
    try {
      const r = await api(`/hire/requests/${rid}/${action}`, { method: "POST" });
      toast(action === "accept" ? "Accepted — booking confirmed" : action === "decline" ? "Declined" : "Request cancelled");
      if (r.booking_id) router.push(`/hire/${r.booking_id}`);
      await load();
    } catch (e: any) { toast(e.message, "error"); await load(); }
    setBusy("");
  };

  const acceptSmartFare = async (req: any) => {
    setBusy(req.request_id + "sf_accept");
    try {
      const defIncl = req.service === "book" ? ["Vehicle and driver", "Driver allowance"] : ["Driver service charges"];
      await api(`/smart-fare/requests/${req.request_id}/offer`, {
        body: { accept_passenger_fare: true, inclusions: defIncl, exclusions: [], note: "" },
      });
      toast(`Accepted passenger fare ${inr(req.passenger_offer)}`);
      await load();
    } catch (e: any) { toast(e.message, "error"); }
    setBusy("");
  };

  const openQuote = (req: any) => {
    setQuoteModal(req);
    setQuoteFare(String(req.my_offer?.driver_fare ?? req.recommended_fare));
    setInclusions(req.my_offer?.inclusions?.length ? req.my_offer.inclusions : (req.service === "book" ? ["Vehicle and driver", "Driver allowance"] : ["Driver service charges"]));
    setQuoteNote(req.my_offer?.note ?? "");
  };

  const submitQuote = async () => {
    if (!quoteModal) return;
    const val = parseInt(quoteFare.replace(/\D/g, ""), 10);
    if (!val || val < 50) return toast("Enter a valid fare amount (at least ₹50)", "error");
    setBusy("quote");
    try {
      const allOpts: string[] = quoteModal.inclusions_options || [];
      const exclusions = allOpts.filter((x) => !inclusions.includes(x));
      if (quoteModal.my_offer?.offer_id) {
        await api(`/smart-fare/offers/${quoteModal.my_offer.offer_id}`, {
          method: "PUT",
          body: { accept_passenger_fare: false, driver_fare: val, inclusions, exclusions, note: quoteNote.trim() },
        });
        toast("Your fare offer was updated");
      } else {
        await api(`/smart-fare/requests/${quoteModal.request_id}/offer`, {
          body: { accept_passenger_fare: false, driver_fare: val, inclusions, exclusions, note: quoteNote.trim() },
        });
        toast(`Sent your fare offer of ${inr(val)}`);
      }
      setQuoteModal(null);
      await load();
    } catch (e: any) { toast(e.message, "error"); }
    setBusy("");
  };

  const withdrawOffer = async (oid: string) => {
    setBusy(oid + "withdraw");
    try {
      await api(`/smart-fare/offers/${oid}/withdraw`, { method: "POST" });
      toast("Offer withdrawn");
      await load();
    } catch (e: any) { toast(e.message, "error"); }
    setBusy("");
  };

  const declineSmartFare = async (rid: string) => {
    setBusy(rid + "sf_decline");
    try {
      await api(`/smart-fare/requests/${rid}/decline`, { method: "POST" });
      toast("Request declined");
      await load();
    } catch (e: any) { toast(e.message, "error"); }
    setBusy("");
  };

  const when = (r: any) => `${fmtDate(r.date)} · ${fmtTime(r.time)} · ${r.passengers} passenger${r.passengers > 1 ? "s" : ""}`;
  const rows = tab === "inbox" ? data?.inbox ?? [] : data?.mine ?? [];
  const sfRows = tab === "inbox" ? sfInbox : sfMine;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <Header title="Booking requests" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, height: 56, alignItems: "center" }}>
        <View style={{ flexShrink: 0 }}><Chip testID="hire-requests-tab-inbox" label={`For me (${(data?.inbox.length ?? 0) + sfInbox.length})`} active={tab === "inbox"} onPress={() => setTab("inbox")} /></View>
        <View style={{ flexShrink: 0 }}><Chip testID="hire-requests-tab-mine" label={`My requests (${(data?.mine.length ?? 0) + sfMine.length})`} active={tab === "mine"} onPress={() => setTab("mine")} /></View>
      </ScrollView>
      {!data ? <Loading /> : (
        <ScrollView refreshControl={<RefreshControl refreshing={false} onRefresh={load} />} contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}>
          {rows.length === 0 && sfRows.length === 0 ? <Empty icon="people-outline" title={tab === "inbox" ? "No requests for your service areas yet" : "No driver requests yet"} /> : null}

          {/* Smart Fare Requests */}
          {sfRows.map((r) => (
            <Card key={r.request_id} testID={`smart-fare-card-${r.request_id}`} style={{ gap: space.sm, borderColor: colors.brandPrimary }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm }}>
                <T weight="800" style={{ flex: 1 }}>{r.pickup?.name} → {r.destination?.name}</T>
                <Badge label={r.status === "open" ? "Smart Fare" : r.status} tone={r.status === "open" ? "info" : r.status === "confirmed" ? "success" : "muted"} />
              </View>
              <Badge label={`${SERVICE_LABEL[r.service ?? "rent"]} · ${TYPE_LABEL[r.service_type] ?? r.service_type}${r.vehicle_category ? ` · ${r.vehicle_category.toUpperCase()}` : ""}`} tone="accent" />
              <T size={12} color={colors.muted}>
                {fmtDate(r.date)} · {fmtTime(r.time)} · {r.distance_km} km · {fmtDur(r.duration_min || 0)}
              </T>
              {r.instructions ? <T size={12} color={colors.muted}>Instructions: {r.instructions}</T> : null}

              <View style={{ flexDirection: "row", gap: space.sm }}>
                <View style={{ flex: 1, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.surfaceTertiary }}>
                  <T size={11} color={colors.muted}>Travoo Recommended</T>
                  <T size={16} weight="800">{inr(r.recommended_fare)}</T>
                </View>
                <View style={{ flex: 1, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.brandSoft }}>
                  <T size={11} color={colors.brandPrimary}>Passenger Offer</T>
                  <T size={16} weight="800" color={colors.brandPrimary}>{inr(r.passenger_offer)}</T>
                </View>
              </View>

              {tab === "inbox" ? (
                r.my_offer ? (
                  <View style={{ gap: space.xs }}>
                    <T size={12} weight="700" color={colors.success}>Your active offer: {inr(r.my_offer.driver_fare)}</T>
                    <View style={{ flexDirection: "row", gap: space.sm }}>
                      <Btn style={{ flex: 1 }} small variant="outline" label="Revise Fare" onPress={() => openQuote(r)} />
                      <Btn small variant="ghost" label="Withdraw" loading={busy === r.my_offer.offer_id + "withdraw"} onPress={() => withdrawOffer(r.my_offer.offer_id)} />
                    </View>
                  </View>
                ) : (
                  <View style={{ gap: space.xs }}>
                    <View style={{ flexDirection: "row", gap: space.sm }}>
                      <Btn style={{ flex: 1 }} small testID={`sf-accept-${r.request_id}`} label={`Accept ${inr(r.passenger_offer)}`} loading={busy === r.request_id + "sf_accept"} onPress={() => acceptSmartFare(r)} />
                      <Btn style={{ flex: 1 }} small variant="outline" testID={`sf-quote-${r.request_id}`} label="Offer My Fare" onPress={() => openQuote(r)} />
                    </View>
                    <Btn small variant="ghost" testID={`sf-decline-${r.request_id}`} label="Decline Request" loading={busy === r.request_id + "sf_decline"} onPress={() => declineSmartFare(r.request_id)} />
                  </View>
                )
              ) : (
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <T size={12} color={colors.muted}>{r.offer_count ?? 0} driver offer{(r.offer_count ?? 0) === 1 ? "" : "s"} received</T>
                  <Btn small testID={`sf-open-offers-${r.request_id}`} label={r.booking_id ? "View Booking" : "View Offers"} onPress={() => router.push((r.booking_id ? `/hire/${r.booking_id}` : `/hire/offers/${r.request_id}`) as any)} />
                </View>
              )}
            </Card>
          ))}

          {/* Existing Local-Taluk Direct Requests */}
          {rows.map((r) => (
            <Card key={r.request_id} testID={`hire-request-${r.request_id}`} style={{ gap: space.xs }}>
              <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}>
                <T weight="800" style={{ flex: 1 }}>{r.pickup} → {r.destination || "Local"}</T>
                <Badge testID={`hire-request-status-${r.request_id}`} label={r.status === "open" ? "Open" : r.status === "fulfilled" ? "Driver confirmed" : r.status === "expired" ? "Expired" : r.status === "cancelled" ? "Cancelled" : r.status === "declined" ? "Declined" : r.status} tone={r.status === "open" ? "warning" : r.status === "fulfilled" ? "success" : "muted"} />
              </View>
              <Badge testID={`hire-request-service-${r.request_id}`} label={`${SERVICE_LABEL[r.service ?? "rent"]} · ${TYPE_LABEL[r.service_type] ?? r.service_type}${r.days > 1 ? ` · ${r.days} days` : ""}`} tone="info" />
              <T size={13}>Pickup: {r.pickup}{r.pickup_taluk && r.dest_taluk ? ` (${r.pickup_taluk.name})` : ""}</T>
              {r.dest_taluk ? <T size={13}>Destination taluk: {r.dest_taluk.name} {r.dest_taluk.sub_label}, {r.dest_taluk.district_name}</T> : null}
              <T size={12} color={colors.muted}>{when(r)}{!r.dest_taluk && r.pickup_taluk ? ` · ${r.pickup_taluk.name} ${r.pickup_taluk.sub_label}, ${r.pickup_taluk.district_name}` : ""}</T>
              {r.service === "book" ? <T size={12} color={colors.muted}>Vehicle needed: {(r.vehicle_type || "any").toUpperCase()} for {r.passengers}</T> : r.vehicle_desc ? <T size={12} color={colors.muted}>Customer car: {r.vehicle_desc}</T> : null}
              {r.notes ? <T size={12} color={colors.muted}>Notes: {r.notes}</T> : null}
              {r.service_type === "round_trip" && r.return_date ? <T size={12} color={colors.muted}>Round trip · return {fmtDate(r.return_date)} · {fmtTime(r.return_time)}</T> : <T size={12} color={colors.muted}>{r.service_type === "one_way" ? "One-way" : TYPE_LABEL[r.service_type] ?? r.service_type} · about {r.hours} h</T>}
              {tab === "inbox" ? (
                <>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <T size={12} color={colors.muted}>{r.dispatch?.km_to_pickup != null ? `${r.dispatch.km_to_pickup} km to pickup` : ""}{r.dispatch?.vehicle ? ` · your ${r.dispatch.vehicle.name}` : ""}</T>
                    {r.dispatch?.estimate ? <T testID={`hire-request-earning-${r.request_id}`} size={18} weight="800" color={colors.success}>₹{r.dispatch.estimate}</T> : null}
                  </View>
                  {r.dispatch?.group === "local" ? <Badge label="In your service area" tone="success" /> : r.dispatch?.group === "pickup_area" ? <Badge label="Outstation · from your area" tone="accent" /> : <Badge label="Nearby area request" tone="info" />}
                  {r.status === "open" && !r.dispatch?.response ? (
                    <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.xs }}>
                      <Btn style={{ flex: 1 }} testID={`hire-request-accept-${r.request_id}`} label="Accept" loading={busy === r.request_id + "accept"} onPress={() => act(r.request_id, "accept")} />
                      <Btn variant="outline" testID={`hire-request-decline-${r.request_id}`} label="Reject" loading={busy === r.request_id + "decline"} onPress={() => act(r.request_id, "decline")} />
                    </View>
                  ) : <T size={12} weight="700" color={colors.muted}>{r.dispatch?.response === "accepted" ? "You accepted this request" : r.dispatch?.response === "declined" ? "You rejected this request" : "Closed"}</T>}
                </>
              ) : (
                <>
                  {r.status === "fulfilled" && r.booking_id ? <Btn small testID={`hire-request-open-booking-${r.request_id}`} label="Open booking" onPress={() => router.push(`/hire/${r.booking_id}`)} /> : null}
                  {r.status === "open" ? <Btn variant="outline" testID={`hire-request-cancel-${r.request_id}`} label="Cancel request" loading={busy === r.request_id + "cancel"} onPress={() => confirmAction("Cancel this request?", "Drivers who received it will be told it is closed.", () => act(r.request_id, "cancel"))} /> : null}
                </>
              )}
            </Card>
          ))}
        </ScrollView>
      )}

      {/* Driver Offer My Fare Modal (with Inclusions/Exclusions) */}
      <Modal visible={!!quoteModal} transparent animationType="slide" onRequestClose={() => setQuoteModal(null)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim }} onPress={() => setQuoteModal(null)} />
        {quoteModal ? (
          <View style={{ backgroundColor: colors.surfaceSecondary, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <T size={18} weight="800">Offer My Fare</T>
              <Pressable onPress={() => setQuoteModal(null)} hitSlop={10}><Ionicons name="close" size={24} color={colors.muted} /></Pressable>
            </View>
            <T size={12} color={colors.muted}>
              Recommended: {inr(quoteModal.recommended_fare)} · Passenger Offer: {inr(quoteModal.passenger_offer)}
            </T>
            <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderColor: colors.brandPrimary, borderRadius: radius.md, paddingHorizontal: space.md, height: 52 }}>
              <T size={20} weight="800">₹ </T>
              <TextInput testID="driver-quote-input" value={quoteFare} onChangeText={(x) => setQuoteFare(x.replace(/\D/g, ""))} keyboardType="number-pad" style={{ flex: 1, fontSize: 20, fontWeight: "800", color: colors.onSurface }} />
            </View>
            <View style={{ gap: space.xs }}>
              <T size={12} weight="700" color={colors.muted}>Included in your fare (unchecked items are shown as extra/excluded):</T>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
                {(quoteModal.inclusions_options || []).map((inc: string) => {
                  const on = inclusions.includes(inc);
                  return (
                    <Chip
                      key={inc}
                      label={inc}
                      active={on}
                      onPress={() => setInclusions(on ? inclusions.filter((x) => x !== inc) : [...inclusions, inc])}
                    />
                  );
                })}
              </View>
            </View>
            <TextInput
              value={quoteNote}
              onChangeText={setQuoteNote}
              placeholder="Optional note for passenger (e.g. toll/parking actuals)..."
              placeholderTextColor={colors.muted}
              style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: space.sm, color: colors.onSurface }}
            />
            <Btn testID="driver-quote-submit" label="Offer My Fare" loading={busy === "quote"} onPress={submitQuote} />
          </View>
        ) : null}
      </Modal>
    </View>
  );
}
