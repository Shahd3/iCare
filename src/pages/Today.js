// 01 · Today. Greeting, the week at a glance, today's progress with the next
// dose, a smart-timing tip when iCare has learned a better time, and today's
// schedule grouped into morning, afternoon and evening.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import Animated from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { setTodayAction } from "../RL/bandit";
import { loadReminders, subscribeToReminders } from "../storage/reminders";
import { loadProfile } from "../storage/profile";
import { hasTakenOn, isDueOn, reminderId, takenAt, weekSummary } from "../domain/reminder";
import { dayPart, todaySummary } from "../domain/insights";
import { daysSummary, displayTime, greeting, localDateKey, minutesOfDay, minutesTo12h, parseTime12h } from "../lib/time";
import {
  changeReminderTime,
  declineSuggestedTime,
  deleteReminder,
  toggleTakenToday,
} from "../services/ReminderService";
import { Icon, IconChip, MedChip, PrimaryButton, Tag } from "../ui/components";
import { Nudge, Rise, Tap, useDrawnStroke } from "../ui/motion";
import { useTabBarSpace } from "../ui/TabBar";
import { colors, fonts, gradients, shadow, type } from "../ui/theme";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PARTS = [
  { id: "morning", label: "MORNING", icon: "sun" },
  { id: "afternoon", label: "AFTERNOON", icon: "sun" },
  { id: "evening", label: "EVENING", icon: "moon" },
];

const tap = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
const success = () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

// The first reminder due today whose learned time differs from its current one.
async function findTimeSuggestion(reminders, now = new Date()) {
  for (const r of reminders) {
    if (!isDueOn(r, now)) continue;
    const { suggested } = await setTodayAction(r, r.time, now);
    if (suggested && suggested !== r.time) return { id: reminderId(r), medName: r.medName, from: r.time, to: suggested };
  }
  return null;
}

function splitTime(label) {
  const [hm, ap] = displayTime(label).split(" ");
  return { hm: hm || "--", ap: ap ?? "" };
}

// ---------------------------------------------------------------- pieces

function WeekStrip({ week }) {
  return (
    <Rise distance={16} style={styles.week}>
      {week.map((d, i) => {
        const done = d.due > 0 && d.taken === d.due;
        const dot = done ? colors.sage : d.today ? colors.butter : colors.line;
        return (
          <View key={d.key} style={[styles.day, d.today && { backgroundColor: colors.navy }]}>
            <Text style={[styles.dayName, d.today && { color: "rgba(255,255,255,0.7)" }]}>{WEEKDAY[i]}</Text>
            <Text style={[styles.dayDate, d.today && { color: colors.white }]}>{d.date}</Text>
            <View style={[styles.dayDot, { backgroundColor: dot }]} />
          </View>
        );
      })}
    </Rise>
  );
}

function ProgressRing({ taken, total }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const fraction = total ? taken / total : 0;
  const animatedProps = useDrawnStroke(fraction, c);
  return (
    <View style={styles.ring}>
      <Svg width={88} height={88} viewBox="0 0 88 88" style={{ transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={44} cy={44} r={r} stroke="rgba(255,255,255,0.22)" strokeWidth={10} fill="none" />
        <AnimatedCircle
          cx={44}
          cy={44}
          r={r}
          stroke={colors.butter}
          strokeWidth={10}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${c} ${c}`}
          animatedProps={animatedProps}
        />
      </Svg>
      <Text style={styles.ringText}>
        {taken}/{total}
      </Text>
    </View>
  );
}

function ProgressCard({ summary, onTake }) {
  const next = summary.next?.reminder;
  return (
    <Rise delay={150} distance={30} style={styles.progressShadow}>
      <LinearGradient colors={gradients.card} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.progress}>
        <View style={styles.summaryRow}>
          <ProgressRing taken={summary.taken} total={summary.total} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.overlineLight}>TODAY'S DOSES</Text>
            <Text style={styles.progressTitle}>{summary.title}</Text>
            <Text style={styles.progressMsg}>{summary.message}</Text>
          </View>
        </View>
        {next && (
          <View style={styles.nextRow}>
            <IconChip icon="pill" size={44} iconSize={22} bg={colors.cream} color={colors.blueDeep} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={styles.nextLabel}>NEXT · {displayTime(next.time)}</Text>
              <Text style={styles.nextName} numberOfLines={1}>
                {next.medName}
              </Text>
            </View>
            <Tap
              onPress={() => onTake(next)}
              accessibilityRole="button"
              accessibilityLabel={`Take ${next.medName} now`}
              style={styles.creamTake}
            >
              <Icon name="check" size={16} color={colors.navy} strokeWidth={2.6} />
              <Text style={styles.creamTakeText}>Take</Text>
            </Tap>
          </View>
        )}
      </LinearGradient>
    </Rise>
  );
}

function SmartTip({ tip, onAccept, onDecline }) {
  return (
    <Rise delay={450} distance={30} style={styles.tip}>
      <IconChip icon="sparkles" size={52} iconSize={26} bg={colors.white} color={colors.sparkle} />
      <View style={{ flex: 1, gap: 8 }}>
        <Tag icon="sparkles" bg={colors.white} color={colors.blueDeep} size={11} style={styles.tipTag}>
          Smart timing
        </Tag>
        <Text style={type.body}>
          You usually take {tip.medName} closer to {displayTime(tip.to)}. Move it from {displayTime(tip.from)} to{" "}
          {displayTime(tip.to)}?
        </Text>
        <View style={styles.tipActions}>
          <Tap onPress={onAccept} accessibilityRole="button" style={styles.tipAccept}>
            <Text style={styles.tipAcceptText}>Move to {splitTime(tip.to).hm}</Text>
          </Tap>
          <Tap onPress={onDecline} accessibilityRole="button" hitSlop={10}>
            <Text style={styles.tipDecline}>Not now</Text>
          </Tap>
        </View>
      </View>
    </Rise>
  );
}

function MedRow({ reminder, state, takenTime, onToggle, onDelete, delay, showDays }) {
  const { hm, ap } = splitTime(reminder.time);
  const isNext = state === "next";
  const subtitle =
    state === "taken" && takenTime
      ? `Taken at ${displayTime(minutesTo12h(takenTime.getHours() * 60 + takenTime.getMinutes()))}`
      : [reminder.dosage, reminder.withFood ? "with food" : null, showDays ? daysSummary(reminder.days) : null]
          .filter(Boolean)
          .join(" · ");
  const label = `${reminder.medName} taken today`;

  let right = null;
  if (state === "taken") {
    right = (
      <Tap onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: true }} accessibilityLabel={label} hitSlop={8}>
        <IconChip icon="check" size={34} iconSize={18} bg={colors.sageSoft} color={colors.sage} strokeWidth={2.2} />
      </Tap>
    );
  } else if (state === "next" || state === "due") {
    right = (
      <Nudge active={isNext}>
        <Tap onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: false }} accessibilityLabel={label} style={styles.take}>
          <Text style={styles.takeText}>Take</Text>
        </Tap>
      </Nudge>
    );
  } else if (state === "later") {
    right = (
      <Tap onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: false }} accessibilityLabel={label} hitSlop={8}>
        <IconChip icon="clock" size={34} iconSize={18} bg={colors.skyPale} color={colors.muted} />
      </Tap>
    );
  }

  return (
    <Rise delay={delay} duration={450}>
      <Tap
        onLongPress={onDelete}
        delayLongPress={400}
        scaleTo={0.985}
        style={[styles.row, isNext && styles.rowNext]}
        accessibilityHint="Press and hold to delete"
      >
        <View style={styles.timeCol}>
          <Text style={styles.timeHm}>{hm}</Text>
          <Text style={styles.timeAp}>{ap}</Text>
        </View>
        <MedChip typeId={reminder.type} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={type.name} numberOfLines={1}>
            {reminder.medName}
          </Text>
          <Text style={type.sub} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        {right}
      </Tap>
    </Rise>
  );
}

function EmptySchedule({ onAdd }) {
  return (
    <Rise delay={600} style={styles.empty}>
      <IconChip icon="pill" size={52} iconSize={26} />
      <Text style={[type.section, { textAlign: "center" }]}>No medications yet</Text>
      <Text style={[type.sub, { textAlign: "center", fontSize: 14, lineHeight: 20 }]}>
        Add your first one and iCare will remind you when it's time.
      </Text>
      <PrimaryButton title="Add medication" icon="plus" onPress={onAdd} style={{ alignSelf: "stretch" }} />
    </Rise>
  );
}

// ---------------------------------------------------------------- screen

export default function TodayScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const [reminders, setReminders] = useState([]);
  const [name, setName] = useState("");
  const [now, setNow] = useState(new Date());
  const [tip, setTip] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const busy = useRef(false);

  useEffect(() => subscribeToReminders(setReminders), []);

  const refresh = useCallback(async () => {
    const current = new Date();
    const [list, profile] = await Promise.all([loadReminders(), loadProfile()]);
    setReminders(list);
    setName(profile.name);
    setNow(current);
    if (busy.current) return;
    try {
      setTip(await findTimeSuggestion(list, current));
    } catch (e) {
      console.warn("Time suggestion failed:", e);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const appState = useRef(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (appState.current !== "active" && next === "active") refresh();
      appState.current = next;
    });
    return () => sub.remove();
  }, [refresh]);

  const todayKey = localDateKey(now);
  const week = useMemo(() => weekSummary(reminders, now), [reminders, now]);
  const summary = useMemo(() => todaySummary(reminders, now), [reminders, now]);
  const nextId = summary.next ? reminderId(summary.next.reminder) : null;

  const listed = useMemo(() => {
    const shown = showAll ? reminders : reminders.filter((r) => isDueOn(r, now));
    return [...shown].sort((a, b) => (parseTime12h(a.time) ?? 0) - (parseTime12h(b.time) ?? 0));
  }, [reminders, now, showAll]);

  const stateOf = (r) => {
    if (!isDueOn(r, now)) return "other";
    if (hasTakenOn(r, todayKey)) return "taken";
    if (reminderId(r) === nextId) return "next";
    return (parseTime12h(r.time) ?? 0) <= minutesOfDay(now) ? "due" : "later";
  };

  const onToggle = async (r) => {
    const wasTaken = hasTakenOn(r, todayKey);
    wasTaken ? tap() : success();
    try {
      await toggleTakenToday(reminderId(r));
    } catch (e) {
      console.warn("Failed to update dose:", e);
      Alert.alert("Couldn't save", "Please try again.");
    }
  };

  const onDelete = (r) => {
    tap();
    Alert.alert(`Delete ${r.medName}?`, "Its reminders will stop.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          deleteReminder(reminderId(r)).catch((e) => {
            console.warn("Failed to delete reminder:", e);
            Alert.alert("Couldn't delete", "Please try again.");
          }),
      },
    ]);
  };

  const acceptTip = async () => {
    const t = tip;
    setTip(null);
    busy.current = true;
    try {
      await changeReminderTime(t.id, t.to);
      success();
    } catch (e) {
      console.warn("Failed to change reminder time:", e);
      Alert.alert("Couldn't change the time", "Please try again.");
    } finally {
      busy.current = false;
    }
  };

  const declineTip = () => {
    const t = tip;
    setTip(null);
    declineSuggestedTime(t.id).catch(() => {});
  };

  let rowIndex = 0;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: tabSpace }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={styles.avatar}>
          {name ? (
            <Text style={styles.avatarText}>{name[0].toUpperCase()}</Text>
          ) : (
            <Icon name="smile" size={24} color={colors.blueDeep} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.greeting}>{greeting(now)}</Text>
          <Text style={styles.name} numberOfLines={1}>
            {name || "there"}
          </Text>
        </View>
        <View style={[styles.bell, shadow.chip]} accessibilityLabel={summary.overdue ? "A dose is past due" : "No doses past due"}>
          <Icon name="bell" size={22} color={colors.navy} />
          {summary.overdue > 0 && <View style={styles.badge} />}
        </View>
      </View>

      <WeekStrip week={week} />

      <ProgressCard summary={summary} onTake={onToggle} />

      {tip && <SmartTip tip={tip} onAccept={acceptTip} onDecline={declineTip} />}

      <View style={styles.scheduleHead}>
        <Text style={[type.section, { flex: 1 }]}>{showAll ? "All medications" : "Today's schedule"}</Text>
        {reminders.length > 0 && (
          <Tap onPress={() => setShowAll((v) => !v)} accessibilityRole="button" hitSlop={10}>
            <Text style={styles.seeAll}>{showAll ? "Today" : "See all"}</Text>
          </Tap>
        )}
        <Tap
          onPress={() => navigation.navigate("Add")}
          accessibilityRole="button"
          accessibilityLabel="Add medication"
          style={styles.addBtn}
          scaleTo={0.9}
        >
          <Icon name="plus" size={18} color={colors.white} strokeWidth={2.6} />
        </Tap>
      </View>

      {reminders.length === 0 ? (
        <EmptySchedule onAdd={() => navigation.navigate("Add")} />
      ) : listed.length === 0 ? (
        <Rise delay={600} style={styles.restDay}>
          <Icon name="smile" size={20} color={colors.sageInk} />
          <Text style={[type.body, { color: colors.sageDeep, flex: 1 }]}>Nothing scheduled today. Enjoy the day off.</Text>
        </Rise>
      ) : (
        PARTS.map((part) => {
          const items = listed.filter((r) => dayPart(parseTime12h(r.time) ?? 0) === part.id);
          if (!items.length) return null;
          return (
            <View key={part.id} style={{ gap: 18 }}>
              <View style={styles.partHead}>
                <Icon name={part.icon} size={16} color={colors.muted} />
                <Text style={type.overline}>{part.label}</Text>
              </View>
              {items.map((r) => (
                <MedRow
                  key={reminderId(r)}
                  reminder={r}
                  state={stateOf(r)}
                  takenTime={takenAt(r, todayKey)}
                  onToggle={() => onToggle(r)}
                  onDelete={() => onDelete(r)}
                  delay={700 + 120 * rowIndex++}
                  showDays={showAll}
                />
              ))}
            </View>
          );
        })
      )}
      {reminders.length > 0 && <Text style={styles.hint}>Press and hold a medication to delete it.</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 18 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.sky,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontFamily: fonts.display, fontSize: 22, color: colors.blueDeep },
  greeting: { fontFamily: fonts.semibold, fontSize: 14, color: colors.muted },
  name: { fontFamily: fonts.display, fontSize: 26, color: colors.navy, marginTop: -2 },
  bell: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    left: 26,
    top: 10,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.rose,
    borderWidth: 2,
    borderColor: colors.white,
  },
  week: { flexDirection: "row", justifyContent: "space-between" },
  day: {
    width: 44,
    alignItems: "center",
    gap: 4,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: colors.white,
  },
  dayName: { fontFamily: fonts.bold, fontSize: 11, color: colors.muted },
  dayDate: { fontFamily: fonts.display, fontSize: 17, color: colors.navy },
  dayDot: { width: 5, height: 5, borderRadius: 2.5 },
  progressShadow: {
    borderRadius: 28,
    shadowColor: "#335C80",
    shadowOpacity: 0.25,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 14 },
    elevation: 10,
    backgroundColor: colors.blue,
  },
  progress: { borderRadius: 28, padding: 20, gap: 16 },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  ring: { width: 88, height: 88, alignItems: "center", justifyContent: "center" },
  ringText: { position: "absolute", fontFamily: fonts.display, fontSize: 24, color: colors.white },
  overlineLight: { fontFamily: fonts.heavy, fontSize: 11, letterSpacing: 1.1, color: "rgba(255,255,255,0.75)" },
  progressTitle: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: colors.white },
  progressMsg: { fontFamily: fonts.semibold, fontSize: 14, color: "rgba(255,255,255,0.85)" },
  nextRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  nextLabel: { fontFamily: fonts.heavy, fontSize: 11, letterSpacing: 0.66, color: "rgba(255,255,255,0.75)" },
  nextName: { fontFamily: fonts.heavy, fontSize: 15, color: colors.white },
  creamTake: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: colors.cream,
  },
  creamTakeText: { fontFamily: fonts.display, fontSize: 15, color: colors.navy },
  tip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    padding: 16,
    borderRadius: 24,
    backgroundColor: colors.butterSoft,
  },
  tipTag: { paddingHorizontal: 10, paddingVertical: 4 },
  tipActions: { flexDirection: "row", alignItems: "center", gap: 14 },
  tipAccept: { backgroundColor: colors.navy, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  tipAcceptText: { fontFamily: fonts.heavy, fontSize: 13, color: colors.cream },
  tipDecline: { fontFamily: fonts.bold, fontSize: 13, color: colors.muted },
  scheduleHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  seeAll: { fontFamily: fonts.heavy, fontSize: 14, color: colors.blue },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.blue,
    alignItems: "center",
    justifyContent: "center",
  },
  partHead: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: -4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: "transparent",
    ...shadow.row,
  },
  rowNext: { borderColor: colors.blue },
  timeCol: { width: 40, alignItems: "center" },
  timeHm: { fontFamily: fonts.display, fontSize: 16, color: colors.navy },
  timeAp: { fontFamily: fonts.bold, fontSize: 11, color: colors.muted },
  take: { backgroundColor: colors.blue, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  takeText: { fontFamily: fonts.display, fontSize: 14, color: colors.white },
  empty: {
    alignItems: "center",
    gap: 10,
    padding: 22,
    borderRadius: 24,
    backgroundColor: colors.white,
    ...shadow.row,
  },
  restDay: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 16,
    borderRadius: 22,
    backgroundColor: colors.sageSoft,
  },
  hint: { fontFamily: fonts.semibold, fontSize: 12, color: colors.subtle, textAlign: "center" },
});
