// Shared building blocks from the Figma design. Screens compose these instead
// of styling raw Views, so sizes, colours and states stay the same everywhere.

import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, G, Path } from "react-native-svg";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ICONS } from "./iconData";
import { Tap } from "./motion";
import { colors, fonts, medType, radius, shadow, type } from "./theme";

// ---------------------------------------------------------------- icons

// An icon from the Figma set, drawn at `size` px. `strokeWidth` is in the
// 24-unit grid, like Lucide/Feather (the design mostly uses 2).
export function Icon({ name, size = 22, color = colors.ink, strokeWidth }) {
  const icon = ICONS[name];
  if (!icon) return <View style={{ width: size, height: size }} />;
  const [tx, ty, k] = icon.t;
  const sw = (strokeWidth ?? icon.sw * k) / k;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <G transform={`translate(${tx} ${ty}) scale(${k})`}>
        {icon.shapes.map((s, i) =>
          s.c ? (
            <Circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.c[2]} stroke={color} strokeWidth={sw} />
          ) : (
            <Path
              key={i}
              d={s.d}
              stroke={color}
              strokeWidth={sw}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          )
        )}
      </G>
    </Svg>
  );
}

// A round tinted chip with an icon in the middle.
export function IconChip({ icon, size = 42, iconSize = 20, bg = colors.sky, color = colors.blue, strokeWidth, style, children }) {
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg }, styles.center, style]}>
      {children ?? <Icon name={icon} size={iconSize} color={color} strokeWidth={strokeWidth} />}
    </View>
  );
}

// The medicine's form as a chip: tablet, capsule, liquid or injection.
export function MedChip({ typeId, size = 42, iconSize = 20 }) {
  const t = medType(typeId);
  return <IconChip icon={t.icon} size={size} iconSize={iconSize} bg={t.tint.bg} color={t.tint.ink} />;
}

// A white circular button with a soft shadow (back, bell, info).
export function CircleButton({ icon, size = 44, iconSize = 22, color = colors.ink, onPress, label, style, children }) {
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={[{ width: size, height: size, borderRadius: size / 2 }, styles.white, styles.center, shadow.chip, style]}
    >
      <Icon name={icon} size={iconSize} color={color} />
      {children}
    </Tap>
  );
}

// ---------------------------------------------------------------- text bits

export function Tag({ children, icon, bg = colors.sky, color = colors.blueDeep, size = 12, style }) {
  return (
    <View style={[styles.tag, { backgroundColor: bg }, style]}>
      {icon ? <Icon name={icon} size={size + 2} color={color} /> : null}
      <Text style={{ fontFamily: fonts.bold, fontSize: size, color }}>{children}</Text>
    </View>
  );
}

export function FieldLabel({ children, style }) {
  return <Text style={[type.label, style]}>{children}</Text>;
}

// ---------------------------------------------------------------- controls

// The design's switch: 48 x 28, Care Blue when on, a white knob.
export function Toggle({ value, onValueChange, label, disabled }) {
  const x = useSharedValue(value ? 20 : 0);
  useEffect(() => {
    x.value = withTiming(value ? 20 : 0, { duration: 180 });
  }, [value, x]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const track = useAnimatedStyle(() => ({
    backgroundColor: x.value > 10 ? colors.blue : colors.line,
  }));
  return (
    <Tap
      onPress={() => onValueChange?.(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: !!value, disabled: !!disabled }}
      accessibilityLabel={label}
      hitSlop={8}
      scaleTo={0.94}
    >
      <Animated.View style={[styles.track, track]}>
        <Animated.View style={[styles.knob, knob]} />
      </Animated.View>
    </Tap>
  );
}

// The big Care Blue button (Fredoka 16–17, radius 18).
export function PrimaryButton({ title, icon, onPress, disabled, style, size = 17, label, color = colors.blue }) {
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: !!disabled }}
      style={[styles.primary, { backgroundColor: color, opacity: disabled ? 0.55 : 1 }, style]}
    >
      {icon ? <Icon name={icon} size={18} color={colors.white} strokeWidth={2.6} /> : null}
      <Text style={[type.button, { fontSize: size }]}>{title}</Text>
    </Tap>
  );
}

// The outlined secondary button ("Ask iCare").
export function OutlineButton({ title, icon, onPress, style }) {
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={[styles.outline, style]}>
      {icon ? <Icon name={icon} size={18} color={colors.blue} /> : null}
      <Text style={[type.button, { color: colors.blue }]}>{title}</Text>
    </Tap>
  );
}

// ---------------------------------------------------------------- layout

// Back button, centred title, optional right-hand button.
export function NavHeader({ title, onBack, right }) {
  return (
    <View style={styles.nav}>
      {onBack ? <CircleButton icon="chevronLeft" onPress={onBack} label="Back" /> : <View style={styles.navSpacer} />}
      <Text style={[type.navTitle, { flex: 1 }]} numberOfLines={1}>
        {title}
      </Text>
      {right ?? <View style={styles.navSpacer} />}
    </View>
  );
}

// The white bar pinned to the bottom of a screen, holding its main action.
export function ActionBar({ children, style }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.actionBar, { paddingBottom: Math.max(insets.bottom, 14) + 16 }, style]}>{children}</View>
  );
}

// A white rounded card.
export function Card({ children, style, padding = 16, radius: r = radius.card, shadowStyle = shadow.row }) {
  return <View style={[styles.white, { borderRadius: r, padding }, shadowStyle, style]}>{children}</View>;
}

// A bulleted line (scan result warnings, chat "good to know").
export function Bullet({ children, color = colors.blue, textStyle }) {
  return (
    <View style={styles.bulletRow}>
      <View style={[styles.bulletDot, { backgroundColor: color }]} />
      <Text style={[type.body, { flex: 1 }, textStyle]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  white: { backgroundColor: colors.surface },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  track: { width: 48, height: 28, borderRadius: 14, padding: 3 },
  knob: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.white,
    shadowColor: "#1C3347",
    shadowOpacity: 0.18,
    shadowRadius: 1.5,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 16,
    borderRadius: 18,
  },
  outline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.sky,
  },
  nav: { flexDirection: "row", alignItems: "center" },
  navSpacer: { width: 44, height: 44 },
  actionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 16,
    paddingHorizontal: 20,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    ...shadow.sheet,
  },
  bulletRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  bulletDot: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
});
