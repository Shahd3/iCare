// 07 · Add medication. Scan the box or type the name, then strength and
// amount, the form, how often, one or more reminder times and whether to
// take it with food. Saves one reminder per time.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import DateTimePickerModal from "react-native-modal-datetime-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { createReminder } from "../services/ReminderService";
import { loadReminders } from "../storage/reminders";
import { validateReminderInput } from "../domain/reminder";
import { suggestStartTime } from "../domain/insights";
import { DAY_SHORT, displayTime, hourMinuteTo12h } from "../lib/time";
import { ActionBar, FieldLabel, Icon, IconChip, NavHeader, PrimaryButton, Toggle } from "../ui/components";
import { Rise, Tap } from "../ui/motion";
import { MED_TYPES, colors, fonts, shadow, type } from "../ui/theme";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FREQUENCIES = [
  { id: "daily", label: "Daily", days: DAY_SHORT },
  { id: "weekdays", label: "Weekdays", days: ["Mon", "Tue", "Wed", "Thu", "Fri"] },
  { id: "custom", label: "Specific days", days: null },
];
const DEFAULT_TIME = { hour: 8, minute: 0 };

// "500 mg" + "1 tablet" -> "500 mg · 1 tablet"
export function composeDosage(strength, amount) {
  return [strength, amount].map((s) => String(s || "").trim()).filter(Boolean).join(" · ");
}

const key = (t) => t.hour * 60 + t.minute;
const label = (t) => displayTime(hourMinuteTo12h(t.hour, t.minute));

function Field({ value, onChangeText, placeholder, inputRef, a11y, ...rest }) {
  return (
    <TextInput
      ref={inputRef}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.subtle}
      style={styles.input}
      accessibilityLabel={a11y}
      {...rest}
    />
  );
}

export default function AddMedicationScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const nameRef = useRef(null);
  const [medName, setMedName] = useState("");
  const [strength, setStrength] = useState("");
  const [amount, setAmount] = useState("");
  const [form, setForm] = useState(null);
  const [frequency, setFrequency] = useState("daily");
  const [customDays, setCustomDays] = useState([]);
  const [times, setTimes] = useState([DEFAULT_TIME]);
  const [suggested, setSuggested] = useState(null);
  const [withFood, setWithFood] = useState(false);
  const [picker, setPicker] = useState(null); // index being edited, "new", or null
  const [saving, setSaving] = useState(false);

  // Opened from a scan with a medicine name: start from it.
  const prefill = route?.params?.medName;
  useEffect(() => {
    if (prefill) {
      setMedName(prefill);
      navigation.setParams?.({ medName: undefined });
    }
  }, [prefill, navigation]);

  // Start the first time where the user's mornings usually are.
  useEffect(() => {
    loadReminders()
      .then((list) => {
        const s = suggestStartTime(list);
        if (!s) return;
        setSuggested(s);
        setTimes((ts) => (ts.length === 1 && key(ts[0]) === key(DEFAULT_TIME) ? [{ hour: s.hour, minute: s.minute }] : ts));
      })
      .catch(() => {});
  }, []);

  const days = FREQUENCIES.find((f) => f.id === frequency).days ?? customDays;
  const dosage = composeDosage(strength, amount);
  const sortedTimes = useMemo(() => [...times].sort((a, b) => key(a) - key(b)), [times]);

  const setTime = (date) => {
    const t = { hour: date.getHours(), minute: date.getMinutes() };
    setTimes((ts) => {
      const next = picker === "new" ? [...ts, t] : ts.map((x, i) => (i === picker ? t : x));
      return next.filter((x, i) => next.findIndex((y) => key(y) === key(x)) === i);
    });
    setPicker(null);
  };

  const save = async () => {
    const base = { medName, type: form, dosage, days, withFood };
    const errors = validateReminderInput({ ...base, ...sortedTimes[0] });
    if (!sortedTimes.length) errors.push("Add at least one reminder time.");
    if (errors.length) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      Alert.alert("A few details missing", errors.join("\n"));
      return;
    }
    setSaving(true);
    const start = Date.now();
    try {
      // One reminder per time; distinct "now" values keep their ids apart.
      for (let i = 0; i < sortedTimes.length; i++) {
        await createReminder({ ...base, ...sortedTimes[i] }, { now: new Date(start + i) });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      navigation.goBack();
    } catch (e) {
      console.warn("Failed to save reminder:", e);
      Alert.alert("Couldn't save", e?.validation ? e.validation.join("\n") : "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const lift = useAnimatedStyle(() => ({ paddingBottom: keyboard.height.value }));
  const editing = picker === "new" ? null : picker != null ? times[picker] : null;
  const pickerDate = (() => {
    const t = editing ?? sortedTimes[sortedTimes.length - 1] ?? DEFAULT_TIME;
    return new Date(2000, 0, 1, t.hour, t.minute);
  })();

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Animated.View style={[{ flex: 1 }, lift]}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: 140 + insets.bottom }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <NavHeader title="Add medication" onBack={() => navigation.goBack()} />

          <Rise style={styles.quick}>
            <Tap onPress={() => navigation.navigate("Scan")} accessibilityRole="button" style={[styles.scanCard, shadow.blue]}>
              <IconChip icon="scan" size={44} iconSize={22} bg="rgba(255,255,255,0.18)" color={colors.white} />
              <View>
                <Text style={styles.scanTitle}>Scan the box</Text>
                <Text style={styles.scanSub}>Fills in the name</Text>
              </View>
            </Tap>
            <Tap onPress={() => nameRef.current?.focus()} accessibilityRole="button" style={[styles.typeCard, shadow.row]}>
              <IconChip icon="search" size={44} iconSize={22} />
              <View>
                <Text style={styles.typeTitle}>Type it</Text>
                <Text style={type.small}>Enter by hand</Text>
              </View>
            </Tap>
          </Rise>

          <Rise delay={100} style={styles.group}>
            <FieldLabel>MEDICATION NAME</FieldLabel>
            <Field
              inputRef={nameRef}
              value={medName}
              onChangeText={setMedName}
              placeholder="e.g. Metformin"
              a11y="Medication name"
              autoCapitalize="words"
              maxLength={60}
            />
            <View style={styles.pair}>
              <View style={{ flex: 1, gap: 8 }}>
                <FieldLabel>STRENGTH</FieldLabel>
                <Field value={strength} onChangeText={setStrength} placeholder="500 mg" a11y="Strength" maxLength={20} />
              </View>
              <View style={{ flex: 1, gap: 8 }}>
                <FieldLabel>AMOUNT</FieldLabel>
                <Field value={amount} onChangeText={setAmount} placeholder="1 tablet" a11y="Amount per dose" maxLength={20} />
              </View>
            </View>
          </Rise>

          <Rise delay={200} style={styles.group}>
            <FieldLabel>FORM</FieldLabel>
            <View style={styles.forms}>
              {MED_TYPES.map((t) => {
                const on = form === t.id;
                return (
                  <Tap
                    key={t.id}
                    onPress={() => setForm(t.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={t.label}
                    style={[styles.form, on && styles.formOn]}
                  >
                    <IconChip icon={t.icon} size={40} iconSize={20} bg={t.tint.bg} color={t.tint.ink} />
                    <Text style={[styles.formText, on && { color: colors.blue }]}>{t.label}</Text>
                  </Tap>
                );
              })}
            </View>
          </Rise>

          <Rise delay={300} style={styles.group}>
            <FieldLabel>HOW OFTEN</FieldLabel>
            <View style={styles.segments}>
              {FREQUENCIES.map((f) => {
                const on = frequency === f.id;
                return (
                  <Tap
                    key={f.id}
                    onPress={() => setFrequency(f.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    style={[styles.segment, on && styles.segmentOn]}
                  >
                    <Text style={[styles.segmentText, on && { color: colors.white }]}>{f.label}</Text>
                  </Tap>
                );
              })}
            </View>
            {frequency === "custom" && (
              <View style={styles.days}>
                {WEEK.map((d) => {
                  const on = customDays.includes(d);
                  return (
                    <Tap
                      key={d}
                      onPress={() => setCustomDays((ds) => (on ? ds.filter((x) => x !== d) : [...ds, d]))}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={d}
                      scaleTo={0.9}
                      style={[styles.day, on && styles.dayOn]}
                    >
                      <Text style={[styles.dayText, on && { color: colors.white }]}>{d[0]}</Text>
                    </Tap>
                  );
                })}
              </View>
            )}
          </Rise>

          <Rise delay={400} style={styles.group}>
            <FieldLabel>REMINDER TIMES</FieldLabel>
            <View style={styles.times}>
              {sortedTimes.map((t) => {
                const index = times.findIndex((x) => key(x) === key(t));
                return (
                  <View key={key(t)} style={styles.time}>
                    <Tap
                      onPress={() => setPicker(index)}
                      accessibilityRole="button"
                      accessibilityLabel={`Change ${label(t)}`}
                      style={styles.timeMain}
                    >
                      <Icon name="clock" size={16} color={colors.blue} />
                      <Text style={styles.timeText}>{label(t)}</Text>
                    </Tap>
                    {times.length > 1 && (
                      <Tap
                        onPress={() => setTimes((ts) => ts.filter((_, i) => i !== index))}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${label(t)}`}
                        hitSlop={8}
                      >
                        <Icon name="x" size={14} color={colors.muted} strokeWidth={2.4} />
                      </Tap>
                    )}
                  </View>
                );
              })}
              <Tap onPress={() => setPicker("new")} accessibilityRole="button" style={styles.addTime}>
                <Icon name="plus" size={16} color={colors.blue} strokeWidth={2.4} />
                <Text style={styles.addTimeText}>Add time</Text>
              </Tap>
            </View>
            <View style={styles.smart}>
              <Icon name="sparkles" size={18} color={colors.sparkle} />
              <Text style={styles.smartText}>
                {suggested
                  ? `You usually take morning doses around ${displayTime(suggested.time)}, so iCare started there. It keeps adjusting as you go.`
                  : "iCare learns when you actually take it and will suggest a better time if one fits you."}
              </Text>
            </View>
          </Rise>

          <Rise delay={500} style={[styles.foodRow, shadow.row]}>
            <IconChip icon="utensils" size={40} iconSize={20} bg={colors.butterSoft} color={colors.butterInk} />
            <View style={{ flex: 1 }}>
              <Text style={type.name}>Take with food</Text>
              <Text style={type.sub}>We'll mention it in the reminder</Text>
            </View>
            <Toggle value={withFood} onValueChange={setWithFood} label="Take with food" />
          </Rise>
        </ScrollView>
      </Animated.View>

      <ActionBar>
        <PrimaryButton
          title={saving ? "Saving…" : "Add to my reminders"}
          icon="check"
          onPress={save}
          disabled={saving}
          style={{ flex: 1 }}
        />
      </ActionBar>

      <DateTimePickerModal
        isVisible={picker != null}
        mode="time"
        date={pickerDate}
        onConfirm={setTime}
        onCancel={() => setPicker(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 22 },
  quick: { flexDirection: "row", gap: 12 },
  scanCard: {
    flex: 1,
    gap: 12,
    padding: 16,
    borderRadius: 24,
    backgroundColor: colors.blue,
  },
  scanTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.white },
  scanSub: { fontFamily: fonts.semibold, fontSize: 12, color: "rgba(255,255,255,0.8)" },
  typeCard: { flex: 1, gap: 12, padding: 16, borderRadius: 24, backgroundColor: colors.white },
  typeTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.navy },
  group: { gap: 10 },
  input: {
    height: 54,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.line,
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.navy,
  },
  pair: { flexDirection: "row", gap: 12, marginTop: 4 },
  forms: { flexDirection: "row", gap: 10 },
  form: {
    flex: 1,
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: "transparent",
  },
  formOn: { borderColor: colors.blue },
  formText: { fontFamily: fonts.bold, fontSize: 12, color: colors.navy },
  segments: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 18, backgroundColor: colors.sky },
  segment: { flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: 14 },
  segmentOn: { backgroundColor: colors.blue },
  segmentText: { fontFamily: fonts.heavy, fontSize: 13, color: colors.blueDeep },
  days: { flexDirection: "row", justifyContent: "space-between" },
  day: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  dayOn: { backgroundColor: colors.blue },
  dayText: { fontFamily: fonts.heavy, fontSize: 14, color: colors.navy },
  times: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  time: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingRight: 12,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.sky,
  },
  timeMain: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 12, paddingVertical: 10 },
  timeText: { fontFamily: fonts.display, fontSize: 16, color: colors.navy },
  addTime: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.blueSoft,
  },
  addTimeText: { fontFamily: fonts.heavy, fontSize: 14, color: colors.blue },
  smart: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.butterSoft,
  },
  smartText: { flex: 1, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: colors.butterText },
  foodRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 22,
    backgroundColor: colors.white,
  },
});
