// The floating tab bar from the design: a white pill with Today, Rhythm, a
// raised Care Blue scan button in the middle, Ask and Nearby. Scan and Ask
// open full-screen (they have their own close/back buttons); the rest are
// tabs. A cream fade behind the bar lets content scroll softly under it.

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "./components";
import { Tap } from "./motion";
import { colors, fonts, shadow } from "./theme";

const BAR_HEIGHT = 72;

const ITEMS = [
  { key: "Today", label: "Today", icon: "home", tab: true },
  { key: "Rhythm", label: "Rhythm", icon: "trending", tab: true },
  { key: "Scan", label: "Scan", icon: "scan", center: true },
  { key: "Ask", label: "Ask", icon: "message" },
  { key: "Nearby", label: "Nearby", icon: "pin", tab: true },
];

function barBottom(insets) {
  return Math.max(insets.bottom, 16) + 8;
}

// Space to leave under scrolling content so the last item clears the bar.
export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  return BAR_HEIGHT + barBottom(insets) + 44;
}

export default function TabBar({ state, navigation }) {
  const insets = useSafeAreaInsets();
  const active = state.routes[state.index]?.name;
  const bottom = barBottom(insets);

  const go = (item) => {
    if (!item.tab) {
      // Not a tab: the root stack handles it (navigate bubbles up).
      navigation.navigate(item.key);
      return;
    }
    const route = state.routes.find((r) => r.name === item.key);
    const event = navigation.emit({ type: "tabPress", target: route?.key, canPreventDefault: true });
    if (active !== item.key && !event.defaultPrevented) navigation.navigate(item.key);
  };

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(247,244,236,0)", colors.background, colors.background]}
        locations={[0, 0.55, 1]}
        style={[styles.fade, { height: BAR_HEIGHT + bottom + 54 }]}
      />
      <View style={[styles.bar, { bottom }]}>
        {ITEMS.map((item) => {
          if (item.center) {
            return (
              <Tap
                key={item.key}
                onPress={() => go(item)}
                accessibilityRole="button"
                accessibilityLabel="Scan a medication"
                style={styles.scan}
                scaleTo={0.92}
              >
                <Icon name="scan" size={24} color={colors.white} strokeWidth={2.2} />
              </Tap>
            );
          }
          const focused = item.key === active;
          const color = focused ? colors.blue : colors.subtle;
          return (
            <Tap
              key={item.key}
              onPress={() => go(item)}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={item.label}
              style={styles.tab}
              scaleTo={0.9}
            >
              <Icon name={item.icon} size={22} color={color} strokeWidth={focused ? 2.3 : 1.8} />
              <Text style={[styles.label, { color, fontFamily: focused ? fonts.heavy : fonts.semibold }]}>
                {item.label}
              </Text>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  bar: {
    position: "absolute",
    left: 20,
    right: 20,
    height: BAR_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 30,
    backgroundColor: colors.surface,
    ...shadow.tabBar,
  },
  tab: { width: 52, alignItems: "center", gap: 4 },
  label: { fontSize: 11 },
  scan: {
    width: 56,
    height: 56,
    borderRadius: 22,
    backgroundColor: colors.blue,
    alignItems: "center",
    justifyContent: "center",
    ...shadow.blue,
  },
});
