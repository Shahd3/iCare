// Motion from the Figma file. The design previews its animations as loops;
// in the app, entrances play once when a screen opens and only the ambient
// pieces (twinkles, scan beam, location halo, typing dots) keep looping.
// Everything settles to its final state when "Reduce motion" is on.

import React, { useEffect } from "react";
import { Pressable } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

// The design's one easing: a soft overshoot, cubic-bezier(0.45, 1.45, 0.8, 1).
export const OVERSHOOT = Easing.bezier(0.45, 1.45, 0.8, 1);
const EASE_OUT = Easing.out(Easing.quad);
const EASE_IN_OUT = Easing.inOut(Easing.quad);

export { useReducedMotion };

// Fades in while rising `distance` px, with the overshoot. `distance` may be
// negative to drop in from above (map pins).
export function Rise({ delay = 0, distance = 24, duration = 600, style, children, ...rest }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  const o = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    t.value = withDelay(delay, withTiming(1, { duration, easing: OVERSHOOT }));
    o.value = withDelay(delay, withTiming(1, { duration, easing: EASE_OUT }));
  }, [reduced, delay, duration, t, o]);
  const anim = useAnimatedStyle(() => ({
    opacity: o.value,
    transform: [{ translateY: (1 - t.value) * distance }],
  }));
  return (
    <Animated.View style={[style, anim]} {...rest}>
      {children}
    </Animated.View>
  );
}

// Pops in from nothing (the welcome bell badge).
export function PopIn({ delay = 0, duration = 400, style, children }) {
  const reduced = useReducedMotion();
  const s = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) s.value = withDelay(delay, withTiming(1, { duration, easing: OVERSHOOT }));
  }, [reduced, delay, duration, s]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

// A gentle wiggle, once, after `delay` (the welcome bell).
export function Wiggle({ delay = 0, style, children }) {
  const reduced = useReducedMotion();
  const r = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    const step = (to) => withTiming(to, { duration: 150, easing: EASE_IN_OUT });
    r.value = withDelay(delay, withSequence(step(16), step(-14), step(10), step(-6), step(0)));
  }, [reduced, delay, r]);
  const anim = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.value}deg` }] }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

// Endless soft blink (welcome twinkles).
export function Twinkle({ delay = 0, style, children }) {
  const reduced = useReducedMotion();
  const o = useSharedValue(reduced ? 1 : 0.2);
  useEffect(() => {
    if (reduced) return;
    const to = (v) => withTiming(v, { duration: 1000, easing: EASE_IN_OUT });
    o.value = withDelay(delay + 200, withRepeat(withSequence(to(1), to(0.3), to(1), to(0.2)), -1));
    return () => cancelAnimation(o);
  }, [reduced, delay, o]);
  const anim = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

// Two quick nudges (1 → 1.1 → 1, twice), repeating every few seconds, to
// draw the eye to the dose that's due.
export function Nudge({ active = true, style, children }) {
  const reduced = useReducedMotion();
  const s = useSharedValue(1);
  useEffect(() => {
    if (reduced || !active) {
      s.value = 1;
      return;
    }
    const to = (v) => withTiming(v, { duration: 250, easing: EASE_IN_OUT });
    s.value = withDelay(
      1600,
      withRepeat(withSequence(to(1.1), to(1), to(1.1), to(1), withTiming(1, { duration: 2400 })), -1)
    );
    return () => cancelAnimation(s);
  }, [reduced, active, s]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

// Endless ease-in-out back-and-forth of one shared value from 0 to 1.
export function useLoop(periodMs, { enabled = true } = {}) {
  const reduced = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (reduced || !enabled) {
      cancelAnimation(v);
      v.value = 0;
      return;
    }
    v.value = withRepeat(withTiming(1, { duration: periodMs / 2, easing: EASE_IN_OUT }), -1, true);
    return () => cancelAnimation(v);
  }, [reduced, enabled, periodMs, v]);
  return v;
}

// The location halo: grows and fades out, then waits, forever.
export function Halo({ size = 72, color, style }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 0.6 : 0);
  useEffect(() => {
    if (reduced) return;
    t.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1400, easing: EASE_OUT }),
        withTiming(1, { duration: 600 }),
        withTiming(0, { duration: 0 })
      ),
      -1
    );
    return () => cancelAnimation(t);
  }, [reduced, t]);
  const anim = useAnimatedStyle(() => ({
    opacity: reduced ? 1 : 1 - t.value,
    transform: [{ scale: 0.4 + 1.1 * t.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style, anim]}
    />
  );
}

// Three dots that hop in turn, like someone typing.
export function TypingDots({ color, size = 8, gap = 5 }) {
  return (
    <Animated.View style={{ flexDirection: "row", alignItems: "center", gap, height: size + 6, paddingTop: 6 }}>
      {[0, 1, 2].map((i) => (
        <HopDot key={i} index={i} color={color} size={size} />
      ))}
    </Animated.View>
  );
}

function HopDot({ index, color, size }) {
  const reduced = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    const up = withTiming(-6, { duration: 200, easing: EASE_OUT });
    const down = withTiming(0, { duration: 200, easing: EASE_IN_OUT });
    y.value = withDelay(index * 120, withRepeat(withSequence(up, down, withTiming(0, { duration: 500 })), -1));
    return () => cancelAnimation(y);
  }, [reduced, index, y]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }, anim]} />;
}

// A bar that grows up from 4 px to its height (Rhythm chart).
export function GrowBar({ height, delay = 0, style }) {
  const reduced = useReducedMotion();
  const h = useSharedValue(reduced ? height : 4);
  useEffect(() => {
    if (reduced) h.value = height;
    else h.value = withDelay(delay, withTiming(height, { duration: 600, easing: OVERSHOOT }));
  }, [reduced, height, delay, h]);
  const anim = useAnimatedStyle(() => ({ height: Math.max(4, h.value) }));
  return <Animated.View style={[style, anim]} />;
}

// Animated props for an SVG circle that draws itself to `fraction` of its
// circumference (the progress ring).
export function useDrawnStroke(fraction, circumference, delay = 300) {
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? fraction : 0);
  useEffect(() => {
    if (reduced) p.value = fraction;
    else p.value = withDelay(delay, withTiming(fraction, { duration: 1200, easing: EASE_IN_OUT }));
  }, [reduced, fraction, delay, p]);
  return useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - p.value),
    strokeOpacity: p.value > 0.001 ? 1 : 0,
  }));
}

// Layout styles go on the outer Pressable so `flex: 1` etc. still work;
// everything else on the inner, animated view.
const LAYOUT_KEYS = new Set([
  "flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf", "width", "minWidth", "maxWidth",
  "margin", "marginTop", "marginBottom", "marginLeft", "marginRight", "marginHorizontal", "marginVertical",
  "position", "top", "left", "right", "bottom", "zIndex",
]);

export function splitStyle(style) {
  const list = Array.isArray(style) ? style.flat(Infinity) : [style];
  const flat = Object.assign({}, ...list.filter(Boolean));
  const outer = {};
  const inner = {};
  for (const [k, v] of Object.entries(flat)) (LAYOUT_KEYS.has(k) ? outer : inner)[k] = v;
  if (outer.flex != null || outer.width != null || outer.alignSelf === "stretch") inner.flexGrow = 1;
  return { outer, inner };
}

// A Pressable that dips slightly while held.
export function Tap({ style, children, scaleTo = 0.97, disabled, ...rest }) {
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const { outer, inner } = splitStyle(style);
  return (
    <Pressable
      {...rest}
      disabled={disabled}
      style={outer}
      onPressIn={(e) => {
        s.value = withSpring(scaleTo, { damping: 18, stiffness: 400 });
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.value = withSpring(1, { damping: 14, stiffness: 300 });
        rest.onPressOut?.(e);
      }}
    >
      <Animated.View style={[inner, anim]}>{children}</Animated.View>
    </Pressable>
  );
}
