// 06 · Nearby pharmacies. The map illustration with you in the middle and
// each pharmacy pinned by its real direction and distance, search and quick
// filters on top, and a sheet with the selected pharmacy's details.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import * as Location from "expo-location";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { api } from "../api/client";
import { FALLBACK_COORDS } from "../config";
import { Icon, IconChip, Tag } from "../ui/components";
import { Halo, Rise, Tap, TypingDots } from "../ui/motion";
import { useTabBarSpace } from "../ui/TabBar";
import { colors, fonts, shadow, type } from "../ui/theme";

import MapBase from "../../assets/figma/map-base.svg";
import MyLocation from "../../assets/figma/my-location.svg";

const RADIUS_M = 3000;
const WALK_M_PER_MIN = 80;
// Where "you" sit on the 390 x 520 map illustration.
const ME = { x: 175, y: 300 };
const MAP_W = 390;
const MAP_H = 520;

const FALLBACK_NOTE = {
  denied: "Location is off, so this shows a default area.",
  unavailable: "Couldn't find your location, so this shows a default area.",
};

const FILTERS = [
  { id: "open24", label: "Open 24 hours", icon: "clock", test: (p) => /24\s*\/\s*7|24 hours/i.test(p.opening_hours || "") },
  { id: "phone", label: "Has phone", icon: "phone", test: (p) => !!p.phone },
  { id: "walk", label: "Within 10 min", icon: "navigation", test: (p) => walkMinutes(p.distance_km) <= 10 },
];

async function currentCoords() {
  let status;
  try {
    ({ status } = await Location.requestForegroundPermissionsAsync());
  } catch {
    status = "denied";
  }
  if (status !== "granted") return { ...FALLBACK_COORDS, fallback: "denied" };
  try {
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lon: pos.coords.longitude, fallback: null };
  } catch {
    const last = await Location.getLastKnownPositionAsync().catch(() => null);
    if (last) return { lat: last.coords.latitude, lon: last.coords.longitude, fallback: null };
    return { ...FALLBACK_COORDS, fallback: "unavailable" };
  }
}

export function walkMinutes(km) {
  if (typeof km !== "number") return Infinity;
  return Math.max(1, Math.round((km * 1000) / WALK_M_PER_MIN));
}

export function formatDistance(km) {
  if (typeof km !== "number") return null;
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

// Places each pharmacy on the map by its direction from you, with the
// farthest one near the edge of the visible area.
export function placePins(pharmacies, origin, reach = 150) {
  const kmX = 111.32 * Math.cos((origin.lat * Math.PI) / 180);
  const offsets = pharmacies.map((p) => ({
    dx: ((p.longitude ?? origin.lon) - origin.lon) * kmX,
    dy: ((p.latitude ?? origin.lat) - origin.lat) * 110.57,
  }));
  const far = Math.max(0.05, ...offsets.map((o) => Math.hypot(o.dx, o.dy)));
  return offsets.map(({ dx, dy }) => ({
    x: Math.min(MAP_W - 24, Math.max(24, ME.x + (dx / far) * reach)),
    y: Math.min(MAP_H - 40, Math.max(70, ME.y - (dy / far) * reach)),
  }));
}

function Pin({ at, selected, onPress, label, delay }) {
  return (
    <Rise delay={delay} distance={-30} duration={500} style={[styles.pinWrap, { left: at.x - 21, top: at.y - 48 }]}>
      <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={label} scaleTo={0.9} hitSlop={6}>
        <View style={[styles.pin, selected && styles.pinOn]}>
          <Icon name="plus" size={18} color={selected ? colors.white : colors.blue} strokeWidth={2.8} />
        </View>
        <View style={[styles.pinTip, selected && { borderTopColor: colors.blue }]} />
      </Tap>
    </Rise>
  );
}

function Route({ to, scale }) {
  const mx = (ME.x + to.x) / 2 + 30;
  const my = (ME.y + to.y) / 2;
  return (
    <Svg
      width={MAP_W * scale}
      height={MAP_H * scale}
      viewBox={`0 0 ${MAP_W} ${MAP_H}`}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      <Path
        d={`M${ME.x} ${ME.y} Q${mx} ${my} ${to.x} ${to.y - 6}`}
        stroke={colors.blue}
        strokeWidth={4}
        strokeLinecap="round"
        strokeDasharray="0.1 10"
        fill="none"
      />
    </Svg>
  );
}

function PharmacyCard({ item }) {
  const open = (url) => url && Linking.openURL(url).catch((e) => console.warn("Failed to open URL:", e));
  const mins = walkMinutes(item.distance_km);
  return (
    <View style={{ gap: 14 }}>
      <View style={styles.cardTop}>
        <IconChip icon="plus" size={52} iconSize={26} strokeWidth={2.6} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.name} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={type.sub} numberOfLines={2}>
            {item.address || "Address not listed"}
          </Text>
        </View>
      </View>
      <View style={styles.tags}>
        {Number.isFinite(mins) && (
          <Tag icon="navigation" bg={colors.skyPale}>
            {`${formatDistance(item.distance_km)} · ${mins} min walk`}
          </Tag>
        )}
        {item.opening_hours ? (
          <Tag icon="clock" bg={colors.sageSoft} color={colors.sageInk} style={{ flexShrink: 1 }}>
            {item.opening_hours}
          </Tag>
        ) : (
          <Tag icon="clock" bg={colors.butterSoft} color={colors.butterInk}>
            Hours not listed
          </Tag>
        )}
      </View>
      <View style={styles.actions}>
        <Tap
          onPress={() => open(item.maps_url)}
          disabled={!item.maps_url}
          accessibilityRole="link"
          style={[styles.directions, !item.maps_url && { opacity: 0.5 }]}
        >
          <Icon name="navigation" size={18} color={colors.white} strokeWidth={2.2} />
          <Text style={styles.directionsText}>Directions</Text>
        </Tap>
        {!!item.phone && (
          <Tap
            onPress={() => open(`tel:${item.phone.replace(/[^\d+]/g, "")}`)}
            accessibilityRole="button"
            accessibilityLabel={`Call ${item.name}, ${item.phone}`}
            style={styles.call}
          >
            <Icon name="phone" size={20} color={colors.blue} />
          </Tap>
        )}
      </View>
    </View>
  );
}

export default function NearbyScreen() {
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const { width } = useWindowDimensions();
  const scale = width / MAP_W;
  const [pharmacies, setPharmacies] = useState([]);
  const [origin, setOrigin] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [fallback, setFallback] = useState(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState([]);
  const [selected, setSelected] = useState(0);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const id = ++latest.current;
    const current = () => id === latest.current;
    setLoading(true);
    setError(null);
    try {
      const coords = await currentCoords();
      if (!current()) return;
      setFallback(coords.fallback);
      setOrigin(coords);
      const data = await api.nearbyPharmacies({ lat: coords.lat, lon: coords.lon, radius: RADIUS_M });
      if (!current()) return;
      const list = (data?.pharmacies || []).slice().sort((a, b) => (a.distance_km ?? 99) - (b.distance_km ?? 99));
      setPharmacies(list);
      setSelected(0);
    } catch (err) {
      if (!current()) return;
      setPharmacies([]);
      setError(err?.message || "Could not load nearby pharmacies.");
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = FILTERS.filter((f) => filters.includes(f.id));
    return pharmacies.filter(
      (p) =>
        (!q || `${p.name} ${p.address || ""}`.toLowerCase().includes(q)) && active.every((f) => f.test(p))
    );
  }, [pharmacies, query, filters]);

  const pins = useMemo(() => (origin ? placePins(shown, origin) : []), [shown, origin]);
  const pick = Math.min(selected, Math.max(0, shown.length - 1));
  const current = shown[pick];

  const toggleFilter = (id) => {
    setFilters((list) => (list.includes(id) ? list.filter((f) => f !== id) : [...list, id]));
    setSelected(0);
  };

  let sheetBody;
  if (loading) {
    sheetBody = (
      <View style={styles.status}>
        <TypingDots color={colors.blueSoft} />
        <Text style={type.sub}>Looking for pharmacies near you…</Text>
      </View>
    );
  } else if (error) {
    sheetBody = (
      <View style={styles.status}>
        <Text style={[type.name, { textAlign: "center" }]}>{error}</Text>
        <Tap onPress={load} accessibilityRole="button" style={styles.retry}>
          <Text style={styles.directionsText}>Try again</Text>
        </Tap>
      </View>
    );
  } else if (!current) {
    sheetBody = (
      <View style={styles.status}>
        <Text style={[type.name, { textAlign: "center" }]}>
          {pharmacies.length ? "No pharmacy matches that." : "No pharmacies within 3 km."}
        </Text>
        <Text style={[type.sub, { textAlign: "center" }]}>
          {pharmacies.length ? "Try another name or turn a filter off." : "OpenStreetMap may not list every pharmacy."}
        </Text>
      </View>
    );
  } else {
    sheetBody = <PharmacyCard item={current} />;
  }

  return (
    <View style={styles.root}>
      <View style={[styles.map, { width, height: MAP_H * scale }]}>
        <MapBase width={width} height={MAP_H * scale} />
        {current && pins[pick] && <Route to={pins[pick]} scale={scale} />}
        <View style={[styles.me, { left: ME.x * scale - 36, top: ME.y * scale - 36 }]} pointerEvents="none">
          <Halo size={72} color="rgba(79,123,156,0.18)" />
          <View style={styles.meDot}>
            <MyLocation />
          </View>
        </View>
        {pins.map((at, i) => (
          <Pin
            key={`${shown[i].name}-${i}`}
            at={{ x: at.x * scale, y: at.y * scale }}
            selected={i === pick}
            onPress={() => setSelected(i)}
            label={`${shown[i].name}, ${formatDistance(shown[i].distance_km) ?? ""}`}
            delay={300 + i * 90}
          />
        ))}
      </View>

      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <View style={[styles.search, shadow.card]}>
          <Icon name="search" size={20} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={(t) => {
              setQuery(t);
              setSelected(0);
            }}
            placeholder="Search pharmacies"
            placeholderTextColor={colors.subtle}
            style={styles.searchInput}
            accessibilityLabel="Search pharmacies"
            returnKeyType="search"
          />
          <Tap onPress={load} accessibilityRole="button" accessibilityLabel="Refresh" style={styles.refresh}>
            <Icon name="refill" size={18} color={colors.white} />
          </Tap>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {FILTERS.map((f) => {
            const on = filters.includes(f.id);
            return (
              <Tap
                key={f.id}
                onPress={() => toggleFilter(f.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={[styles.filter, on && styles.filterOn]}
              >
                <Icon name={f.icon} size={15} color={on ? colors.white : colors.navy} />
                <Text style={[styles.filterText, on && { color: colors.white }]}>{f.label}</Text>
              </Tap>
            );
          })}
        </ScrollView>
        {!loading && fallback && (
          <View style={styles.note}>
            <Icon name="info" size={14} color={colors.butterInk} />
            <Text style={styles.noteText}>{FALLBACK_NOTE[fallback]}</Text>
          </View>
        )}
      </View>

      <Rise delay={200} distance={260} duration={650} style={[styles.sheet, { paddingBottom: tabSpace - 20 }]}>
        <View style={styles.grabber} />
        <View style={styles.sheetHead}>
          <Text style={[type.section, { flex: 1 }]}>
            {loading ? "Nearby" : `${shown.length} ${shown.length === 1 ? "pharmacy" : "pharmacies"} nearby`}
          </Text>
          {shown.length > 1 && (
            <View style={styles.stepper}>
              <Tap
                onPress={() => setSelected((pick - 1 + shown.length) % shown.length)}
                accessibilityRole="button"
                accessibilityLabel="Previous pharmacy"
                hitSlop={8}
                style={styles.step}
              >
                <Icon name="chevronLeft" size={18} color={colors.navy} />
              </Tap>
              <Text style={styles.stepText}>
                {pick + 1}/{shown.length}
              </Text>
              <Tap
                onPress={() => setSelected((pick + 1) % shown.length)}
                accessibilityRole="button"
                accessibilityLabel="Next pharmacy"
                hitSlop={8}
                style={[styles.step, { transform: [{ rotate: "180deg" }] }]}
              >
                <Icon name="chevronLeft" size={18} color={colors.navy} />
              </Tap>
            </View>
          )}
        </View>
        {sheetBody}
      </Rise>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#EEF0E8" },
  map: { position: "absolute", top: 0, left: 0 },
  me: { position: "absolute", width: 72, height: 72, alignItems: "center", justifyContent: "center" },
  meDot: { position: "absolute", left: 19, top: 21 },
  pinWrap: { position: "absolute", alignItems: "center" },
  pin: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: colors.white,
    ...shadow.chip,
  },
  pinOn: { backgroundColor: colors.blue },
  pinTip: {
    alignSelf: "center",
    width: 0,
    height: 0,
    marginTop: -2,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderTopWidth: 9,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: colors.white,
  },
  top: { paddingHorizontal: 20, gap: 12 },
  search: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 16,
    paddingRight: 6,
    borderRadius: 20,
    backgroundColor: colors.white,
  },
  searchInput: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.navy, paddingVertical: 0 },
  refresh: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.blue,
    alignItems: "center",
    justifyContent: "center",
  },
  filters: { gap: 8 },
  filter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.white,
    ...shadow.chip,
  },
  filterOn: { backgroundColor: colors.navy },
  filterText: { fontFamily: fonts.bold, fontSize: 13, color: colors.navy },
  note: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.butterSoft,
  },
  noteText: { fontFamily: fonts.bold, fontSize: 12, color: colors.butterText },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 14,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    backgroundColor: colors.background,
    ...shadow.sheet,
  },
  grabber: { alignSelf: "center", width: 44, height: 5, borderRadius: 3, backgroundColor: colors.line },
  sheetHead: { flexDirection: "row", alignItems: "center" },
  stepper: { flexDirection: "row", alignItems: "center", gap: 8 },
  step: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { fontFamily: fonts.bold, fontSize: 13, color: colors.muted },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  actions: { flexDirection: "row", gap: 10 },
  directions: {
    flex: 1,
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 18,
    backgroundColor: colors.blue,
    ...shadow.blue,
  },
  directionsText: { fontFamily: fonts.display, fontSize: 16, color: colors.white },
  call: {
    width: 52,
    height: 52,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.sky,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  status: { alignItems: "center", gap: 10, paddingVertical: 18 },
  retry: { paddingHorizontal: 22, paddingVertical: 12, borderRadius: 16, backgroundColor: colors.blue },
});
