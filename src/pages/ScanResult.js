// 04 · Scan result. What iCare read from the box and the matching openFDA
// label: what it's for, how to take it and what to watch out for. Long
// label text folds to a few lines with "Read more".

import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionBar, Bullet, IconChip, NavHeader, OutlineButton, PrimaryButton, Tag } from "../ui/components";
import { Rise, Tap } from "../ui/motion";
import { colors, fonts, shadow, type } from "../ui/theme";

// "PANADOL extra" -> "Panadol Extra"
export function titleCase(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .trim();
}

const clean = (s) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim();

// Splits a label section into short points: by line first, then sentences.
export function toPoints(text, max = 3) {
  const lines = String(text || "")
    .split(/\n+|•/)
    .map(clean)
    .filter((l) => l.length > 3);
  const parts = lines.length > 1 ? lines : clean(text).replace(/([.!?])\s+(?=[A-Z])/g, "$1\n").split("\n");
  return parts.map(clean).filter(Boolean).slice(0, max);
}

function Section({ title, icon, chipBg, iconColor, children, bg = colors.white, delay }) {
  return (
    <Rise delay={delay} duration={450} style={[styles.section, { backgroundColor: bg }]}>
      <View style={styles.sectionHead}>
        <IconChip icon={icon} size={30} iconSize={16} bg={chipBg} color={iconColor} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </Rise>
  );
}

function Folding({ text, lines = 5, color = colors.body }) {
  const [open, setOpen] = useState(false);
  const long = clean(text).length > 260;
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.paragraph, { color }]} numberOfLines={open || !long ? undefined : lines}>
        {clean(text)}
      </Text>
      {long && (
        <Tap onPress={() => setOpen((o) => !o)} accessibilityRole="button" hitSlop={8} style={{ alignSelf: "flex-start" }}>
          <Text style={styles.more}>{open ? "Show less" : "Read more"}</Text>
        </Tap>
      )}
    </View>
  );
}

function Fact({ label, value, icon }) {
  return (
    <View style={styles.fact}>
      <IconChip icon={icon} size={18} iconSize={18} bg="transparent" color={colors.blue} />
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export default function ScanResultScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const result = route?.params?.result ?? { readAs: "", sections: {}, found: false };
  const s = result.sections || {};
  const name = titleCase(result.brand || result.readAs) || "Unknown medicine";
  const generic = result.generic ? titleCase(result.generic) : null;
  const purpose = s["Purposes"] ? toPoints(s["Purposes"], 1)[0] : null;
  const active = s["Active ingredients"] ? toPoints(s["Active ingredients"], 1)[0] : null;
  const forText = s["Indications and Usage"] || s["Purposes"];
  const howText = s["Dosage and administration"];
  const warnings = s["Warnings"] ? toPoints(s["Warnings"], 4) : [];

  const facts = [
    active && { label: "Active ingredient", value: active, icon: "pill" },
    purpose && { label: "Used as", value: purpose, icon: "info" },
    result.readAs && { label: "Read from box", value: titleCase(result.readAs), icon: "scan" },
  ].filter(Boolean);

  const medName = titleCase(result.brand || result.readAs);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: 150 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        <NavHeader title="Scan result" onBack={() => navigation.goBack()} />

        <Rise style={[styles.header, shadow.card]}>
          <IconChip icon="pill" size={80} iconSize={38} />
          <View style={{ flex: 1, gap: 4 }}>
            {result.found ? (
              <Tag icon="check" bg={colors.sageSoft} color={colors.sageInk} size={11} style={styles.smallTag}>
                Label found
              </Tag>
            ) : (
              <Tag icon="alert" bg={colors.roseSoft} color={colors.rose} size={11} style={styles.smallTag}>
                No label found
              </Tag>
            )}
            <Text style={styles.name} numberOfLines={2}>
              {name}
            </Text>
            {generic && generic !== name ? <Text style={type.sub}>{generic}</Text> : null}
          </View>
        </Rise>

        {facts.length > 0 && (
          <Rise delay={120} style={styles.facts}>
            {facts.map((f) => (
              <Fact key={f.label} {...f} />
            ))}
          </Rise>
        )}

        {!result.found && (
          <Section title="We couldn't find this one" icon="info" chipBg={colors.sky} iconColor={colors.blue} delay={240}>
            <Text style={styles.paragraph}>
              {result.readAs
                ? `We read "${result.readAs}" but found no matching label. Try a sharper photo of the brand name, in good light.`
                : "We couldn't read a name on that photo. Fill the frame with the brand name and try again."}
            </Text>
            <PrimaryButton title="Scan again" icon="scan" onPress={() => navigation.goBack()} size={16} />
          </Section>
        )}

        {forText ? (
          <Section title="What it's for" icon="info" chipBg={colors.sky} iconColor={colors.blue} delay={240}>
            <Folding text={forText} />
          </Section>
        ) : null}

        {howText ? (
          <Section title="How to take it" icon="clock" chipBg={colors.skyPale} iconColor={colors.blue} delay={360}>
            <Folding text={howText} />
          </Section>
        ) : null}

        {warnings.length > 0 && (
          <Section
            title="Before you take it"
            icon="alert"
            chipBg={colors.white}
            iconColor={colors.rose}
            bg={colors.roseSoft}
            delay={480}
          >
            <View style={{ gap: 8 }}>
              {warnings.map((w, i) => (
                <Bullet key={i} color={colors.rose} textStyle={{ color: colors.roseInk }}>
                  {w}
                </Bullet>
              ))}
            </View>
          </Section>
        )}

        {result.found && (
          <Rise delay={600} style={styles.check}>
            <IconChip icon="shield" size={40} iconSize={20} bg={colors.white} color={colors.sage} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.checkTitle}>Is this your medicine?</Text>
              <Text style={styles.checkSub}>Compare the name above with your box before you take it.</Text>
            </View>
          </Rise>
        )}
      </ScrollView>

      <ActionBar>
        <OutlineButton title="Ask iCare" icon="message" onPress={() => navigation.navigate("Ask")} />
        <PrimaryButton
          title="Add to my meds"
          icon="plus"
          size={16}
          style={{ flex: 1, paddingVertical: 15 }}
          onPress={() => navigation.navigate("Add", { medName })}
        />
      </ActionBar>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 14 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    padding: 18,
    borderRadius: 28,
    backgroundColor: colors.white,
  },
  smallTag: { paddingHorizontal: 9, paddingVertical: 3 },
  name: { fontFamily: fonts.display, fontSize: 26, color: colors.navy },
  facts: { flexDirection: "row", gap: 10 },
  fact: { flex: 1, gap: 4, padding: 12, borderRadius: 20, backgroundColor: colors.white },
  factLabel: { fontFamily: fonts.bold, fontSize: 11, color: colors.muted },
  factValue: { fontFamily: fonts.display, fontSize: 15, color: colors.navy },
  section: { gap: 10, padding: 16, borderRadius: 24 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  sectionTitle: { fontFamily: fonts.heavy, fontSize: 15, color: colors.navy },
  paragraph: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 21, color: colors.body },
  more: { fontFamily: fonts.heavy, fontSize: 13, color: colors.blue },
  check: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 24,
    backgroundColor: colors.sageSoft,
  },
  checkTitle: { fontFamily: fonts.heavy, fontSize: 15, color: colors.sageDeep },
  checkSub: { fontFamily: fonts.semibold, fontSize: 13, color: colors.sageText },
});
