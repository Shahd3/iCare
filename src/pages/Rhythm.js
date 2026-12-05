// 02 · Rhythm (smart timing). When the user actually takes their doses, the
// times iCare suggests from that, and how the week is going.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { suggestionDetails } from "../RL/bandit";
import { loadReminders, subscribeToReminders } from "../storage/reminders";
import { reminderId } from "../domain/reminder";
import { activityByHour, currentStreak, peakWindow, weekAdherence } from "../domain/insights";
import { displayTime } from "../lib/time";
import { changeReminderTime } from "../services/ReminderService";
import { Card, Icon, IconChip, MedChip, Tag, Toggle } from "../ui/components";
import { GrowBar, Rise } from "../ui/motion";
import { useTabBarSpace } from "../ui/TabBar";
import { colors, fonts, shadow, type } from "../ui/theme";

const CHART_HEIGHT = 130;
const AXIS = ["6a", "10a", "2p", "6p", "10p"];

// Suggestions the user switched on this session, so the card stays put (and
// can be switched back) after the reminder has moved to the new time.
const applied = new Map();

function ActivityChart({ reminders }) {
  const bars = useMemo(() => activityByHour(reminders), [reminders]);
  const peak = peakWindow(bars);
  const max = Math.max(...bars.map((b) => b.count));
  const top = new Set(
    [...bars]
      .filter((b) => b.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map((b) => b.hour)
  );
  return (
    <Card padding={20} radius={28} shadowStyle={shadow.card} style={{ gap: 14 }}>
      <View style={styles.chartHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.cardTitle}>Daily activity</Text>
          <Text style={type.small}>Doses you took, last 21 days</Text>
        </View>
        {peak && (
          <Tag icon="sun" bg={colors.butterSoft} color={colors.butterInk}>
            {peak.label}
          </Tag>
        )}
      </View>
      <View style={styles.bars}>
        {bars.map((b, i) => (
          <GrowBar
            key={b.hour}
            delay={200 + i * 40}
            height={max ? 10 + Math.round((b.count / max) * (CHART_HEIGHT - 19)) : 10}
            style={[styles.bar, { backgroundColor: top.has(b.hour) ? colors.blue : colors.sky }]}
          />
        ))}
        {!max && (
          <View style={styles.chartEmpty}>
            <Text style={[type.sub, { textAlign: "center" }]}>
              Mark a few doses as taken and your rhythm will show up here.
            </Text>
          </View>
        )}
      </View>
      <View style={styles.axis}>
        {AXIS.map((a) => (
          <Text key={a} style={styles.axisText}>
            {a}
          </Text>
        ))}
      </View>
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: colors.blue }]} />
          <Text style={type.small}>Most active</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: colors.sky }]} />
          <Text style={type.small}>Less active</Text>
        </View>
      </View>
    </Card>
  );
}

function SuggestionCard({ item, on, busy, onToggle, delay }) {
  const r = item.reminder;
  const reason = item.doses
    ? `Based on your last ${item.doses} ${item.doses === 1 ? "dose" : "doses"} · ${item.match}% match`
    : "Applied. iCare will keep learning from here.";
  return (
    <Rise delay={delay} duration={450} style={styles.suggestion}>
      <MedChip typeId={r.type} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={type.name} numberOfLines={1}>
          {r.medName}
        </Text>
        <View style={styles.change}>
          <Text style={styles.oldTime}>{displayTime(item.from)}</Text>
          <Icon name="arrowRight" size={14} color={colors.muted} />
          <Text style={styles.newTime}>{displayTime(item.to)}</Text>
        </View>
        <Text style={type.small}>{reason}</Text>
      </View>
      <Toggle
        value={on}
        disabled={busy}
        onValueChange={onToggle}
        label={`Move ${r.medName} to ${displayTime(item.to)}`}
      />
    </Rise>
  );
}

function Stat({ bg, icon, iconColor, value, label, delay }) {
  return (
    <Rise delay={delay} style={[styles.stat, { backgroundColor: bg }]}>
      <IconChip icon={icon} size={34} iconSize={18} bg={colors.white} color={iconColor} strokeWidth={2.2} />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={type.sub}>{label}</Text>
    </Rise>
  );
}

export default function RhythmScreen() {
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const [reminders, setReminders] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => subscribeToReminders(setReminders), []);

  const refresh = useCallback(async () => {
    const list = await loadReminders();
    setReminders(list);
    const found = [];
    for (const r of list) {
      const id = reminderId(r);
      if (applied.has(id)) {
        found.push({ ...applied.get(id), reminder: r });
        continue;
      }
      try {
        const s = await suggestionDetails(r);
        if (s) found.push({ id, reminder: r, from: r.time, to: s.suggested, doses: s.doses, match: s.match });
      } catch (e) {
        console.warn("Suggestion failed:", e);
      }
    }
    setSuggestions(found);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const toggle = async (item, next) => {
    setBusyId(item.id);
    try {
      await changeReminderTime(item.id, next ? item.to : item.from);
      if (next) applied.set(item.id, { id: item.id, from: item.from, to: item.to, doses: item.doses, match: item.match });
      else applied.delete(item.id);
      setSuggestions((list) => list.map((s) => (s.id === item.id ? { ...s } : s)));
    } catch (e) {
      console.warn("Failed to change reminder time:", e);
      Alert.alert("Couldn't change the time", "Please try again.");
    } finally {
      setBusyId(null);
    }
  };

  const adherence = weekAdherence(reminders);
  const streak = currentStreak(reminders);
  const isOn = (item) => item.reminder.time === item.to;
  const fresh = suggestions.filter((s) => !isOn(s)).length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: tabSpace }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ gap: 6 }}>
        <Text style={type.screenTitle}>Your rhythm</Text>
        <Text style={styles.lead}>iCare learns when you take your doses, then times reminders to match.</Text>
      </View>

      <ActivityChart reminders={reminders} />

      <View style={styles.sectionHead}>
        <Text style={[type.section, { flex: 1 }]}>Suggested times</Text>
        {fresh > 0 && <Tag>{`${fresh} new`}</Tag>}
      </View>

      {suggestions.length === 0 ? (
        <Rise delay={500} style={styles.noSuggestions}>
          <IconChip icon="sparkles" size={40} iconSize={20} bg={colors.white} color={colors.sparkle} />
          <Text style={[type.body, { flex: 1, color: colors.butterText }]}>
            No new suggestions yet. After about a week of doses, iCare will suggest times that fit your day.
          </Text>
        </Rise>
      ) : (
        suggestions.map((item, i) => (
          <SuggestionCard
            key={item.id}
            item={item}
            on={isOn(item)}
            busy={busyId === item.id}
            onToggle={(v) => toggle(item, v)}
            delay={600 + i * 150}
          />
        ))
      )}

      <View style={styles.stats}>
        <Stat
          bg={colors.sageSoft}
          icon="check"
          iconColor={colors.sage}
          value={adherence == null ? "–" : `${adherence}%`}
          label={adherence == null ? "nothing due yet" : "taken this week"}
          delay={800}
        />
        <Stat
          bg={colors.roseSoft}
          icon="flame"
          iconColor={colors.rose}
          value={`${streak} ${streak === 1 ? "day" : "days"}`}
          label="current streak"
          delay={900}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 18 },
  lead: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 22, color: colors.muted },
  chartHead: { flexDirection: "row", alignItems: "center" },
  cardTitle: { fontFamily: fonts.heavy, fontSize: 16, color: colors.navy },
  bars: { height: CHART_HEIGHT, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  bar: { width: 12, borderRadius: 6 },
  chartEmpty: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  axis: { flexDirection: "row", justifyContent: "space-between" },
  axisText: { fontFamily: fonts.bold, fontSize: 11, color: colors.muted },
  legend: { flexDirection: "row", gap: 16 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  sectionHead: { flexDirection: "row", alignItems: "center" },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 22,
    backgroundColor: colors.white,
    ...shadow.row,
  },
  change: { flexDirection: "row", alignItems: "center", gap: 6 },
  oldTime: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.muted,
    textDecorationLine: "line-through",
  },
  newTime: { fontFamily: fonts.display, fontSize: 15, color: colors.blue },
  noSuggestions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 22,
    backgroundColor: colors.butterSoft,
  },
  stats: { flexDirection: "row", gap: 12 },
  stat: { flex: 1, gap: 6, padding: 16, borderRadius: 24 },
  statValue: { fontFamily: fonts.display, fontSize: 30, color: colors.navy },
});
