// 05 · Ask iCare. The chat from the design, running iCare's medication
// assistant: the user types any question about a medicine (how to take it,
// food, alcohol, other medicines...) and the server answers from official
// drug labels, listing the label sections each answer came from.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from "react-native-reanimated";
import { api } from "../api/client";
import { loadProfile } from "../storage/profile";
import { loadReminders } from "../storage/reminders";
import { displayTime, minutesTo12h } from "../lib/time";
import { CircleButton, Icon } from "../ui/components";
import { Rise, Tap, TypingDots } from "../ui/motion";
import { colors, fonts, gradients, shadow } from "../ui/theme";

import LogoMark46 from "../../assets/figma/logo-mark-46.svg";
import LogoMark30 from "../../assets/figma/logo-mark-30.svg";

const MAX_QUESTION_CHARS = 500; // same limit as the server
// Shown only if the server's reply has no disclaimer of its own.
const DISCLAIMER = "General information from drug labels, not medical advice.";
const DEFAULT_QUESTIONS = [
  "Can I drink alcohol with Panadol?",
  "Should levothyroxine be taken on an empty stomach?",
  "Can I take ibuprofen with aspirin?",
];

// True when a text is mostly Arabic, so it can be laid out right-to-left.
export function isArabic(text = "") {
  const arabic = (text.match(/[؀-ۿ]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  return arabic > latin;
}

// Starter questions: about the user's own medicines first, then general ones.
// The server keeps no chat state, so each question carries the recent
// conversation. A few messages are enough to know what "it" means; errors are
// left out (they aren't part of what was said).
const HISTORY_MESSAGES = 6;
const HISTORY_CHARS = 1500; // the server accepts up to 4000 per message

export function chatHistory(messages) {
  return messages
    .filter((m) => m.from === "user" || m.kind === "answer")
    .slice(-HISTORY_MESSAGES)
    .map((m) => ({ role: m.from === "user" ? "user" : "assistant", content: (m.text || "").slice(0, HISTORY_CHARS) }));
}

export function suggestedQuestions(medNames = []) {
  const meds = [...new Set(medNames.map((n) => (n || "").trim()).filter(Boolean))].slice(0, 2);
  const mine = meds.flatMap((m) => [`Can I take ${m} with food?`, `Can I take ${m} at night?`]);
  return [...new Set([...mine, ...DEFAULT_QUESTIONS])].slice(0, 4);
}

const titleCase = (s = "") => s.replace(/\b\w/g, (c) => c.toUpperCase());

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

// One label section an answer came from; tap to read the label's own words.
function SourceRow({ source }) {
  const [open, setOpen] = useState(false);
  const title = `${titleCase(source.drug)} · ${source.section}`;
  return (
    <Tap
      onPress={() => setOpen((o) => !o)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${title}. ${open ? "Hide" : "Show"} the label text`}
      scaleTo={0.98}
      style={{ gap: 6 }}
    >
      <View style={styles.pointRow}>
        <View style={styles.point} />
        <Text style={[styles.pointText, styles.sourceTitle]}>{title}</Text>
        <Text style={styles.sourceToggle}>{open ? "Hide" : "Read"}</Text>
      </View>
      {open && <Text style={styles.excerpt}>{source.text}</Text>}
    </Tap>
  );
}

function AnswerMessage({ message }) {
  const { text, sources, disclaimer, emergency } = message;
  return (
    <>
      {!!emergency && (
        // Fixed text from the server (rag/safety.py), shown first and announced.
        <View style={styles.emergency} accessible accessibilityRole="alert">
          <Icon name="info" size={15} color={colors.roseInk} />
          <Text style={[styles.emergencyText, isArabic(emergency) && styles.rtl]}>{emergency}</Text>
        </View>
      )}
      {text !== emergency && <Text style={[styles.botText, isArabic(text) && styles.rtl]}>{text}</Text>}
      {sources.length > 0 && (
        <View style={styles.goodToKnow}>
          <Text style={styles.goodTitle}>From the label</Text>
          {sources.map((s) => (
            <SourceRow key={s.id} source={s} />
          ))}
        </View>
      )}
      <View style={styles.disclaimer}>
        <Icon name="info" size={13} color={colors.muted} />
        <Text style={styles.disclaimerText}>{disclaimer || DISCLAIMER}</Text>
      </View>
    </>
  );
}

function Chip({ label, onPress }) {
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={`Ask: ${label}`} scaleTo={0.94} style={styles.chip}>
      <Text style={styles.chipText}>{label}</Text>
    </Tap>
  );
}

export default function AskScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const listRef = useRef(null);
  const [name, setName] = useState("");
  const [medNames, setMedNames] = useState([]);
  const [opened] = useState(() => new Date());
  const [messages, setMessages] = useState([]);
  const [query, setQuery] = useState("");
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    loadProfile().then((p) => setName(p.name));
    loadReminders()
      .then((list) => setMedNames(list.map((r) => r.medName)))
      .catch(() => {});
  }, []);

  const suggestions = useMemo(() => suggestedQuestions(medNames), [medNames]);
  const asked = messages.some((m) => m.from === "user");

  const send = async (text = query) => {
    const question = text.trim();
    if (!question || thinking) return;
    const t = Date.now();
    const history = chatHistory(messages); // before this question is added
    setMessages((m) => [...m, { id: `u-${t}`, from: "user", text: question }]);
    setQuery("");
    setThinking(true);
    try {
      const data = await api.chat(question, history);
      setMessages((m) => [
        ...m,
        {
          id: `b-${t}`,
          from: "bot",
          kind: "answer",
          text: data?.answer || "Sorry, I couldn't answer that.",
          answerable: !!data?.answerable,
          sources: Array.isArray(data?.sources) ? data.sources : [],
          disclaimer: data?.disclaimer,
          emergency: data?.emergency || null,
        },
      ]);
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

  const canSend = query.trim().length > 0 && !thinking;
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
            <Text style={styles.onlineText}>Medication assistant · online</Text>
          </View>
        </View>
        <Tap
          onPress={() =>
            Alert.alert(
              "About the assistant",
              "iCare answers from official US drug labels (openFDA) and shows which label sections it used. It doesn't know your health history and isn't medical advice. If you feel very unwell, contact a doctor or emergency services."
            )
          }
          accessibilityRole="button"
          accessibilityLabel="About the assistant"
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
            Hi{name ? ` ${name}` : ""}! Ask me how to take your medicines: with food, at night, with other medicines,
            and more. I answer from official drug labels and show where each answer comes from.
          </Text>
        </BotMessage>
        {messages.map((m) =>
          m.from === "user" ? (
            <Rise key={m.id} distance={20} duration={400} style={styles.userRow}>
              <View style={[styles.bubble, styles.userBubble]}>
                <Text style={[styles.botText, { color: colors.white }, isArabic(m.text) && styles.rtl]}>{m.text}</Text>
              </View>
            </Rise>
          ) : (
            <BotMessage key={m.id}>
              {m.kind === "answer" ? (
                <AnswerMessage message={m} />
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

      {!asked && (
        <Rise delay={600} distance={16} duration={400}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.quick}
          >
            {suggestions.map((q) => (
              <Chip key={q} label={q} onPress={() => send(q)} />
            ))}
          </ScrollView>
        </Rise>
      )}

      <View style={[styles.composer, shadow.card]}>
        <Icon name="pill" size={22} color={colors.muted} strokeWidth={2} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Ask about a medicine…"
          placeholderTextColor={colors.subtle}
          style={[styles.input, isArabic(query) && styles.rtl]}
          accessibilityLabel="Ask a question"
          maxLength={MAX_QUESTION_CHARS}
          returnKeyType="send"
          submitBehavior="submit"
          onSubmitEditing={() => send()}
        />
        <Tap
          onPress={() => send()}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel="Send question"
          accessibilityState={{ disabled: !canSend }}
          scaleTo={0.9}
          style={[styles.send, !canSend && { opacity: 0.45 }]}
        >
          <Icon name="send" size={20} color={colors.white} />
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
  rtl: { writingDirection: "rtl", textAlign: "right" },
  goodToKnow: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: colors.skyPale },
  goodTitle: { fontFamily: fonts.heavy, fontSize: 13, color: colors.blueDeep },
  pointRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  point: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors.blue, marginTop: 7 },
  pointText: { flex: 1, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: colors.bodySoft },
  sourceTitle: { color: colors.navy },
  sourceToggle: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 19, color: colors.blue },
  excerpt: { marginLeft: 13, fontFamily: fonts.semibold, fontSize: 12, lineHeight: 18, color: colors.muted },
  emergency: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: colors.rose,
  },
  emergencyText: { flex: 1, fontFamily: fonts.bold, fontSize: 13, lineHeight: 19, color: colors.roseInk },
  disclaimer: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  disclaimerText: { flex: 1, fontFamily: fonts.semibold, fontSize: 11, lineHeight: 15, color: colors.muted },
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
  chipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.blue },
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
});
