// 05 · Ask iCare. The chat from the design, running iCare's symptom guide:
// type to find symptoms (or browse them with +), send them, and iCare says
// what they most often point to. A medication Q&A assistant can plug into
// the same screen later.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from "react-native-reanimated";
import { api } from "../api/client";
import { loadProfile } from "../storage/profile";
import { displayTime, minutesTo12h } from "../lib/time";
import { CircleButton, Icon } from "../ui/components";
import { Rise, Tap, TypingDots } from "../ui/motion";
import { colors, fonts, gradients, shadow } from "../ui/theme";

import LogoMark46 from "../../assets/figma/logo-mark-46.svg";
import LogoMark30 from "../../assets/figma/logo-mark-30.svg";

export function categorizeToken(token) {
  const t = token.toLowerCase();
  if (/(cough|throat|snee|nose|breath|dyspnea|wheeze|chest)/.test(t)) return "respiratory";
  if (/(nausea|vomit|diarrhea|abdominal|appetite|stomach)/.test(t)) return "digestive";
  if (/(headache|migraine|dizzi|aura|neural|vertigo|confusion)/.test(t)) return "neurological";
  if (/(rash|itch|skin|hive|allerg|urticaria|erythema|eyes)/.test(t)) return "skin";
  return "general";
}

const CATEGORY_LABEL = {
  respiratory: "Respiratory",
  general: "General",
  digestive: "Digestive",
  neurological: "Head & nerves",
  skin: "Skin & allergy",
};

const DISCLAIMER = "Not a substitute for your doctor or pharmacist.";

function Avatar({ size }) {
  return (
    <LinearGradient
      colors={gradients.avatar}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" }}
    >
      {size > 40 ? <LogoMark46 /> : <LogoMark30 />}
    </LinearGradient>
  );
}

function BotMessage({ children, delay = 0 }) {
  return (
    <Rise delay={delay} distance={20} duration={400} style={styles.botRow}>
      <Avatar size={30} />
      <View style={[styles.bubble, styles.botBubble]}>{children}</View>
    </Rise>
  );
}

function Result({ items, low }) {
  return (
    <>
      <Text style={styles.botText}>
        {items.length
          ? low
            ? "I'm not very sure. These symptoms most often go with:"
            : "These symptoms most often go with:"
          : "I couldn't match those symptoms. Try adding a few more."}
      </Text>
      {items.length > 0 && (
        <View style={styles.goodToKnow}>
          <Text style={styles.goodTitle}>Most likely</Text>
          {items.map((it) => (
            <View key={it.label} style={styles.pointRow}>
              <View style={styles.point} />
              <Text style={styles.pointText}>
                {it.label} · {Math.round((it.prob ?? 0) * 100)}%
              </Text>
            </View>
          ))}
        </View>
      )}
      <View style={styles.disclaimer}>
        <Icon name="info" size={13} color={colors.muted} />
        <Text style={styles.disclaimerText}>{DISCLAIMER}</Text>
      </View>
    </>
  );
}

function Chip({ label, on, onPress, a11y }) {
  return (
    <Tap
      onPress={onPress}
      accessibilityRole={on == null ? "button" : "checkbox"}
      accessibilityState={on == null ? undefined : { checked: on }}
      accessibilityLabel={a11y ?? label}
      scaleTo={0.94}
      style={[styles.chip, on && styles.chipOn]}
    >
      {on ? <Icon name="check" size={13} color={colors.white} strokeWidth={2.6} /> : null}
      <Text style={[styles.chipText, on && { color: colors.white }]}>{label}</Text>
    </Tap>
  );
}

export default function AskScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const listRef = useRef(null);
  const [name, setName] = useState("");
  const [opened] = useState(() => new Date());
  const [catalog, setCatalog] = useState([]);
  const [messages, setMessages] = useState([]);
  const [selected, setSelected] = useState([]);
  const [query, setQuery] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    loadProfile().then((p) => setName(p.name));
    api
      .listSymptoms()
      .then((data) => setCatalog((data?.symptoms || []).slice().sort((a, b) => a.label.localeCompare(b.label))))
      .catch((e) =>
        setMessages((m) => [...m, { id: `err-${Date.now()}`, from: "bot", kind: "error", text: e?.message || "Couldn't load symptoms." }])
      );
  }, []);

  const labelOf = useMemo(() => new Map(catalog.map((s) => [s.token, s.label])), [catalog]);

  // Chips under the chat: matches for what's typed, else a few to start with.
  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pool = catalog.filter((s) => !selected.includes(s.token));
    if (!q) return pool.slice(0, 10);
    return pool.filter((s) => s.label.toLowerCase().includes(q)).slice(0, 12);
  }, [catalog, query, selected]);

  const groups = useMemo(() => {
    const out = {};
    for (const s of catalog) (out[categorizeToken(s.token)] ??= []).push(s);
    return Object.entries(out).sort(([a], [b]) => CATEGORY_LABEL[a].localeCompare(CATEGORY_LABEL[b]));
  }, [catalog]);

  const toggle = (token) => {
    setSelected((list) => (list.includes(token) ? list.filter((t) => t !== token) : [...list, token]));
    setQuery("");
  };

  const send = async () => {
    if (!selected.length || thinking) return;
    const tokens = selected;
    const t = Date.now();
    setMessages((m) => [...m, { id: `u-${t}`, from: "user", text: tokens.map((x) => labelOf.get(x) || x).join(", ") }]);
    setSelected([]);
    setBrowsing(false);
    setThinking(true);
    try {
      const data = await api.predict(tokens);
      const items = Array.isArray(data?.top) ? data.top : [];
      setMessages((m) => [...m, { id: `b-${t}`, from: "bot", kind: "result", items, low: !!data?.low_confidence }]);
    } catch (e) {
      setMessages((m) => [
        ...m,
        { id: `e-${t}`, from: "bot", kind: "error", text: e?.message || "Something went wrong. Please try again." },
      ]);
    } finally {
      setThinking(false);
    }
  };

  const lift = useAnimatedStyle(() => ({
    paddingBottom: Math.max(keyboard.height.value, insets.bottom) + 12,
  }));

  const count = selected.length;
  const openedAt = displayTime(minutesTo12h(opened.getHours() * 60 + opened.getMinutes()));

  return (
    <Animated.View style={[styles.root, lift]}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <CircleButton icon="chevronLeft" size={42} onPress={() => navigation.goBack()} label="Back" />
        <Avatar size={46} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={styles.title}>Ask iCare</Text>
          <View style={styles.online}>
            <View style={styles.onlineDot} />
            <Text style={styles.onlineText}>Symptom guide · online</Text>
          </View>
        </View>
        <Tap
          onPress={() =>
            Alert.alert(
              "About the symptom guide",
              "iCare compares your symptoms with common conditions. It can't examine you or diagnose anything. If you feel very unwell, contact a doctor or emergency services."
            )
          }
          accessibilityRole="button"
          accessibilityLabel="About the symptom guide"
          style={styles.info}
        >
          <Icon name="info" size={20} color={colors.blue} />
        </Tap>
      </View>
      <View style={styles.divider} />

      <ScrollView
        ref={listRef}
        style={{ flex: 1 }}
        contentContainerStyle={styles.messages}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.date}>
          <Text style={styles.dateText}>Today · {openedAt}</Text>
        </View>
        <BotMessage delay={200}>
          <Text style={styles.botText}>
            Hi{name ? ` ${name}` : ""}! Tell me how you're feeling. Type a symptom below, or tap + to browse them, and I'll
            tell you what it most often points to.
          </Text>
        </BotMessage>
        {messages.map((m) =>
          m.from === "user" ? (
            <Rise key={m.id} distance={20} duration={400} style={styles.userRow}>
              <View style={[styles.bubble, styles.userBubble]}>
                <Text style={[styles.botText, { color: colors.white }]}>{m.text}</Text>
              </View>
            </Rise>
          ) : (
            <BotMessage key={m.id}>
              {m.kind === "result" ? (
                <Result items={m.items} low={m.low} />
              ) : (
                <Text style={[styles.botText, { color: colors.roseInk }]}>{m.text}</Text>
              )}
            </BotMessage>
          )
        )}
        {thinking && (
          <Rise distance={20} duration={400} style={styles.botRow}>
            <Avatar size={30} />
            <View style={[styles.bubble, styles.typing]}>
              <TypingDots color={colors.blueSoft} />
            </View>
          </Rise>
        )}
      </ScrollView>

      {browsing && (
        <Rise distance={16} duration={350} style={styles.browser}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {groups.map(([id, items]) => (
              <View key={id} style={{ gap: 8, marginBottom: 12 }}>
                <Text style={styles.groupLabel}>{CATEGORY_LABEL[id].toUpperCase()}</Text>
                <View style={styles.wrap}>
                  {items.map((s) => (
                    <Chip key={s.token} label={s.label} on={selected.includes(s.token)} onPress={() => toggle(s.token)} />
                  ))}
                </View>
              </View>
            ))}
          </ScrollView>
        </Rise>
      )}

      <Rise delay={600} distance={16} duration={400}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.quick}
        >
          {selected.map((token) => (
            <Chip key={token} label={labelOf.get(token) || token} on onPress={() => toggle(token)} />
          ))}
          {!browsing &&
            suggestions.map((s) => (
              <Chip key={s.token} label={s.label} on={false} onPress={() => toggle(s.token)} />
            ))}
          {!browsing && query.trim() && suggestions.length === 0 && (
            <Text style={styles.noMatch}>No symptom matches "{query.trim()}"</Text>
          )}
        </ScrollView>
      </Rise>

      <View style={[styles.composer, shadow.card]}>
        <Tap
          onPress={() => setBrowsing((b) => !b)}
          accessibilityRole="button"
          accessibilityLabel={browsing ? "Hide symptom list" : "Browse symptoms"}
          hitSlop={8}
        >
          <View style={{ transform: [{ rotate: browsing ? "45deg" : "0deg" }] }}>
            <Icon name="plus" size={22} color={colors.muted} strokeWidth={2} />
          </View>
        </Tap>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={count ? "Add another symptom…" : "Type a symptom, like cough…"}
          placeholderTextColor={colors.subtle}
          style={styles.input}
          accessibilityLabel="Search symptoms"
          returnKeyType="search"
          onSubmitEditing={() => suggestions[0] && query.trim() && toggle(suggestions[0].token)}
        />
        <Tap
          onPress={send}
          disabled={!count || thinking}
          accessibilityRole="button"
          accessibilityLabel={count ? `Send ${count} ${count === 1 ? "symptom" : "symptoms"}` : "Pick a symptom first"}
          scaleTo={0.9}
          style={[styles.send, (!count || thinking) && { opacity: 0.45 }]}
        >
          <Icon name="send" size={20} color={colors.white} />
          {count > 0 && (
            <View style={styles.sendBadge}>
              <Text style={styles.sendBadgeText}>{count}</Text>
            </View>
          )}
        </Tap>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingBottom: 14 },
  title: { fontFamily: fonts.display, fontSize: 19, color: colors.navy },
  online: { flexDirection: "row", alignItems: "center", gap: 6 },
  onlineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.sage },
  onlineText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.muted },
  info: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: { height: 1, backgroundColor: colors.line },
  messages: { paddingHorizontal: 20, paddingVertical: 14, gap: 12 },
  date: {
    alignSelf: "center",
    backgroundColor: colors.white,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  dateText: { fontFamily: fonts.bold, fontSize: 11, color: colors.muted },
  botRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  userRow: { flexDirection: "row", justifyContent: "flex-end" },
  bubble: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 20 },
  botBubble: {
    maxWidth: 278,
    gap: 10,
    backgroundColor: colors.white,
    borderBottomLeftRadius: 6,
    shadowColor: "#1C3347",
    shadowOpacity: 0.05,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  userBubble: { maxWidth: 260, backgroundColor: colors.blue, borderBottomRightRadius: 6 },
  typing: { backgroundColor: colors.white, borderRadius: 16, borderBottomLeftRadius: 6, paddingVertical: 8 },
  botText: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.navy },
  goodToKnow: { gap: 6, padding: 12, borderRadius: 14, backgroundColor: colors.skyPale },
  goodTitle: { fontFamily: fonts.heavy, fontSize: 13, color: colors.blueDeep },
  pointRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  point: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors.blue, marginTop: 7 },
  pointText: { flex: 1, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: colors.bodySoft },
  disclaimer: { flexDirection: "row", alignItems: "center", gap: 6 },
  disclaimerText: { fontFamily: fonts.semibold, fontSize: 11, color: colors.muted },
  browser: {
    maxHeight: 260,
    marginHorizontal: 20,
    marginBottom: 10,
    padding: 14,
    borderRadius: 24,
    backgroundColor: colors.white,
    ...shadow.card,
  },
  groupLabel: { fontFamily: fonts.heavy, fontSize: 11, letterSpacing: 0.88, color: colors.muted },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  quick: { paddingHorizontal: 20, gap: 8, paddingBottom: 12, alignItems: "center" },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.sky,
    backgroundColor: colors.white,
  },
  chipOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.blue },
  noMatch: { fontFamily: fonts.semibold, fontSize: 13, color: colors.muted },
  composer: {
    marginHorizontal: 20,
    height: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 16,
    paddingRight: 6,
    borderRadius: 29,
    backgroundColor: colors.white,
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
  },
  input: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.navy, paddingVertical: 0 },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.blue,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.butter,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBadgeText: { fontFamily: fonts.heavy, fontSize: 11, color: colors.navy },
});
