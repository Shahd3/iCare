// 00 · Welcome. Shown on first launch: the brand on Care Blue, a taken dose
// and the next reminder floating over the cream wave, then three short
// steps (what iCare does, your name, turning on reminders).

import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from "react-native-reanimated";
import { useIsFocused } from "@react-navigation/native";
import { initNotifications } from "../services/NotificationService";
import { saveProfile } from "../storage/profile";
import { Icon, IconChip } from "../ui/components";
import { PopIn, Rise, Tap, Twinkle, Wiggle } from "../ui/motion";
import { colors, fonts, gradients, shadow } from "../ui/theme";

import Bubble1 from "../../assets/figma/bubble-1.svg";
import Bubble2 from "../../assets/figma/bubble-2.svg";
import Bubble3 from "../../assets/figma/bubble-3.svg";
import Bubble4 from "../../assets/figma/bubble-4.svg";
import Twinkle1 from "../../assets/figma/twinkle-1.svg";
import Twinkle2 from "../../assets/figma/twinkle-2.svg";
import Twinkle3 from "../../assets/figma/twinkle-3.svg";
import AppIcon from "../../assets/figma/app-icon.svg";
import CreamWave from "../../assets/figma/cream-wave.svg";

const STEPS = [
  {
    title: "Never miss a dose again",
    body: "Reminders that learn your routine, a pill scanner, and friendly answers whenever you need them.",
    button: "Let's get started",
  },
  {
    title: "What should we call you?",
    body: "iCare uses your first name to greet you. It stays on this phone.",
    button: "Continue",
  },
  {
    title: "Turn on reminders",
    body: "iCare sends a gentle nudge when it's time for a dose, even when the app is closed.",
    button: "Allow reminders",
  },
];

// A twinkle: the Figma group sits inside a square frame at a fixed inset.
function Sparkle({ x, y, frame, Svg, w, h, delay }) {
  const gx = frame * 0.2083 + (frame * (1 - 0.2083 - 0.125) - w) / 2;
  const gy = frame * 0.125 + (frame * (1 - 0.125 - 0.2917) - h) / 2;
  return (
    <Twinkle delay={delay} style={{ position: "absolute", left: x, top: y, width: frame, height: frame }}>
      <View style={{ position: "absolute", left: gx, top: gy }}>
        <Svg />
      </View>
    </Twinkle>
  );
}

export default function Welcome({ navigation }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const keyboard = useAnimatedKeyboard();

  // The frame is 390 wide; x scales with the screen, y follows the status bar.
  const sx = width / 390;
  const dy = insets.top - 47;
  const X = (v) => v * sx;
  const Y = (v) => v + dy;

  const lift = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, keyboard.height.value - 150) }],
  }));

  const finish = async (withName = name) => {
    await saveProfile({ name: withName, onboarded: true });
    navigation.reset({ index: 0, routes: [{ name: "Tabs" }] });
  };

  const next = async () => {
    if (step < 2) {
      setStep(step + 1);
      return;
    }
    try {
      await initNotifications();
    } catch (e) {
      console.warn("Notification setup failed:", e);
    }
    finish();
  };

  const s = STEPS[step];

  return (
    <LinearGradient colors={gradients.welcome} style={styles.root}>
      {focused && <StatusBar style="light" />}

      <View style={[styles.abs, { left: X(-80), top: Y(-60) }]}><Bubble1 /></View>
      <View style={[styles.abs, { left: X(260), top: Y(120) }]}><Bubble2 /></View>
      <View style={[styles.abs, { left: X(300), top: Y(330) }]}><Bubble3 /></View>
      <View style={[styles.abs, { left: X(30), top: Y(300) }]}><Bubble4 /></View>
      <Sparkle x={X(60)} y={Y(190)} frame={18} Svg={Twinkle1} w={13.5} h={12} delay={200} />
      <Sparkle x={X(320)} y={Y(90)} frame={14} Svg={Twinkle2} w={10.5} h={9.33} delay={900} />
      <Sparkle x={X(330)} y={Y(250)} frame={20} Svg={Twinkle3} w={15} h={13.33} delay={1500} />

      <Rise delay={100} distance={20} style={[styles.brand, { top: Y(82) }]}>
        <View style={styles.appIcon}>
          <View style={styles.appIconArt}>
            <AppIcon />
          </View>
        </View>
        <Text style={styles.wordmark}>iCare</Text>
        <Text style={styles.tagline}>your gentle medication companion</Text>
      </Rise>

      <View style={[styles.wave, { top: Y(372) }]}>
        <CreamWave width={width} height={480 * sx} preserveAspectRatio="none" />
        <View style={styles.cream} />
      </View>

      <Rise delay={500} distance={40} style={[styles.abs, { left: X(94), top: Y(282) }]}>
        <View style={[styles.takenCard, { transform: [{ rotate: "-5deg" }] }]}>
          <IconChip icon="check" size={38} iconSize={18} bg={colors.sageSoft} color={colors.sage} strokeWidth={2.2} />
          <View style={{ flex: 1 }}>
            <Text style={styles.takenName}>Lisinopril 10 mg</Text>
            <Text style={styles.takenSub}>Taken at 8:02 AM</Text>
          </View>
        </View>
      </Rise>

      <Rise delay={750} distance={50} style={[styles.reminderCard, { left: X(40), top: Y(372), width: X(310) }]}>
        <IconChip icon="pill" size={46} iconSize={22} bg={colors.sky} color={colors.blue} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.timeFor}>TIME FOR</Text>
          <Text style={styles.reminderName}>Metformin 500 mg</Text>
          <Text style={styles.takenSub}>With lunch · 1:30 PM</Text>
        </View>
        <View style={styles.takePill}>
          <Text style={styles.takeText}>Take</Text>
        </View>
      </Rise>

      <PopIn delay={1100} style={[styles.bell, { left: X(312), top: Y(346) }]}>
        <Wiggle delay={1600}>
          <Icon name="bell" size={22} color={colors.navy} />
        </Wiggle>
      </PopIn>

      <Animated.View style={[styles.intro, { top: Y(500) }, lift]}>
        <Rise key={step} delay={step === 0 ? 1000 : 0} distance={20} style={styles.introInner}>
          <Text style={styles.title}>{s.title}</Text>
          <Text style={styles.body}>{s.body}</Text>
          {step === 1 && (
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Your first name"
              placeholderTextColor={colors.subtle}
              style={styles.input}
              autoFocus
              autoCapitalize="words"
              returnKeyType="next"
              onSubmitEditing={next}
              maxLength={40}
              accessibilityLabel="Your first name"
            />
          )}
          <View style={styles.pager}>
            {STEPS.map((_, i) => (
              <View key={i} style={[styles.dot, i === step && styles.dotOn]} />
            ))}
          </View>
          <Tap onPress={next} accessibilityRole="button" accessibilityLabel={s.button} style={styles.cta}>
            <Text style={styles.ctaText}>{s.button}</Text>
            <Icon name="arrowRight" size={20} color={colors.cream} strokeWidth={2.4} />
          </Tap>
          <Tap onPress={() => finish()} accessibilityRole="button" hitSlop={10}>
            <Text style={styles.link}>Skip for now</Text>
          </Tap>
        </Rise>
      </Animated.View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  abs: { position: "absolute" },
  brand: { position: "absolute", left: 0, right: 0, alignItems: "center", gap: 8 },
  appIcon: { width: 72, height: 72 },
  appIconArt: { position: "absolute", left: -24, top: -14 },
  wordmark: { fontFamily: fonts.wordmark, fontSize: 62, color: colors.cream, lineHeight: 84, marginTop: -6 },
  tagline: { fontFamily: fonts.bold, fontSize: 16, color: "rgba(244,238,221,0.85)", marginTop: -8 },
  wave: { position: "absolute", left: 0, right: 0, bottom: 0 },
  cream: { flex: 1, backgroundColor: colors.cream, marginTop: -2 },
  takenCard: {
    width: 250,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.85)",
    shadowColor: "#1C3347",
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  takenName: { fontFamily: fonts.heavy, fontSize: 14, color: colors.navy },
  takenSub: { fontFamily: fonts.semibold, fontSize: 12, color: colors.muted },
  reminderCard: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 24,
    backgroundColor: colors.surface,
    ...shadow.raised,
  },
  timeFor: { fontFamily: fonts.heavy, fontSize: 10, color: colors.blue },
  reminderName: { fontFamily: fonts.heavy, fontSize: 16, color: colors.navy },
  takePill: { backgroundColor: colors.blue, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14 },
  takeText: { fontFamily: fonts.display, fontSize: 15, color: colors.white },
  bell: {
    position: "absolute",
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.butter,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#1C3347",
    shadowOpacity: 0.2,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  intro: { position: "absolute", left: 0, right: 0, paddingHorizontal: 30 },
  introInner: { alignItems: "center", gap: 14 },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.navy, textAlign: "center" },
  body: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    textAlign: "center",
    maxWidth: 310,
  },
  input: {
    alignSelf: "stretch",
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.blue,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.navy,
  },
  pager: { flexDirection: "row", gap: 6, alignItems: "center" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "rgba(127,163,191,0.5)" },
  dotOn: { width: 22, backgroundColor: colors.blue },
  cta: {
    alignSelf: "stretch",
    height: 60,
    borderRadius: 22,
    backgroundColor: colors.navy,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  ctaText: { fontFamily: fonts.display, fontSize: 18, color: colors.cream },
  link: { fontFamily: fonts.bold, fontSize: 14, color: colors.blue },
});
