// iCare's design tokens, taken from the Figma file "Medication Reminder App —
// UI Design" (brand page). Every screen takes its colours, type, spacing and
// shadows from here, so the app looks like one product.
//
// Brand: Care Blue for trust, warm Cream for friendliness, Butter for
// highlights, Sage for success and Rose for alerts.

export const colors = {
  // brand
  blue: "#4F7B9C", // Care Blue, primary
  blueDeep: "#355B7A",
  blueSoft: "#7FA3BF",
  sky: "#DCE7F0", // surface tint
  skyPale: "#EDF3F8",
  cream: "#F4EEDD",
  navy: "#1D3348", // text and dark buttons
  butter: "#F2CE78",
  butterSoft: "#FBF1D5",
  butterInk: "#A67C1B",
  butterText: "#6B5420",
  sparkle: "#C99A2E",
  sage: "#7DB096",
  sageSoft: "#E2F0E7",
  sageInk: "#4E8A6A",
  sageDeep: "#2F5E45",
  sageText: "#4E7A62",
  rose: "#EC9784",
  roseSoft: "#FBE8E2",
  roseInk: "#5B3B33",
  lavender: "#ECEEF8",
  lavenderInk: "#5A67A6",
  lavenderIcon: "#6E7BB8",

  // surfaces
  background: "#F7F4EC",
  surface: "#FFFFFF",
  line: "#E3E8EC",

  // text
  ink: "#1D3348",
  body: "#3C5064",
  bodySoft: "#33495E",
  muted: "#6E8193",
  subtle: "#9AA9B6",
  white: "#FFFFFF",
};

export const gradients = {
  welcome: ["#5C88A9", "#41698A"], // top to bottom
  card: ["#5F8BAC", "#3E6687"], // left to right
  avatar: ["#6690B0", "#3E6788"], // left to right
  scanner: ["#34506A", "#132029"], // top to bottom
};

export const fonts = {
  wordmark: "LeckerliOne_400Regular", // logo and splash only
  display: "Fredoka_600SemiBold", // headings, numbers, buttons
  displayBold: "Fredoka_700Bold",
  regular: "Nunito_400Regular",
  semibold: "Nunito_600SemiBold",
  bold: "Nunito_700Bold",
  heavy: "Nunito_800ExtraBold",
};

// Text styles. With a custom font Android takes the weight from the font
// family, not from fontWeight, so always use these.
export const type = {
  screenTitle: { fontFamily: fonts.display, fontSize: 30, color: colors.ink },
  navTitle: { fontFamily: fonts.display, fontSize: 18, color: colors.ink, textAlign: "center" },
  section: { fontFamily: fonts.display, fontSize: 20, color: colors.ink },
  name: { fontFamily: fonts.heavy, fontSize: 15, color: colors.ink },
  sub: { fontFamily: fonts.semibold, fontSize: 13, color: colors.muted },
  small: { fontFamily: fonts.semibold, fontSize: 12, color: colors.muted },
  body: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.ink },
  label: { fontFamily: fonts.heavy, fontSize: 11, letterSpacing: 0.88, color: colors.muted },
  overline: { fontFamily: fonts.heavy, fontSize: 12, letterSpacing: 0.96, color: colors.muted },
  button: { fontFamily: fonts.display, fontSize: 16, color: colors.white },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 };

export const radius = { sm: 12, md: 14, lg: 18, xl: 22, card: 24, hero: 28, pill: 999 };

const shadowOf = (y, blur, opacity) => ({
  shadowColor: "#1C3347",
  shadowOpacity: opacity,
  shadowRadius: blur / 2,
  shadowOffset: { width: 0, height: y },
  elevation: Math.max(1, Math.round(y / 2)),
});

export const shadow = {
  row: shadowOf(4, 14, 0.05),
  chip: shadowOf(4, 12, 0.06),
  card: shadowOf(6, 18, 0.06),
  raised: shadowOf(14, 30, 0.2),
  tabBar: shadowOf(10, 30, 0.12),
  sheet: { ...shadowOf(-6, 24, 0.1), elevation: 12 },
  blue: {
    shadowColor: "#335C80",
    shadowOpacity: 0.35,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
};

// Soft chip colours, used to tell medicines apart at a glance.
export const TINTS = {
  lavender: { bg: colors.lavender, ink: colors.lavenderIcon },
  rose: { bg: colors.roseSoft, ink: colors.rose },
  sky: { bg: colors.sky, ink: colors.blue },
  butter: { bg: colors.butterSoft, ink: colors.sparkle },
};

// The four medication forms: icon, name and chip colours.
export const MED_TYPES = [
  { id: "pill", label: "Tablet", icon: "tablet", tint: TINTS.lavender },
  { id: "capsule", label: "Capsule", icon: "pill", tint: TINTS.sky },
  { id: "solution", label: "Liquid", icon: "droplet", tint: TINTS.butter },
  { id: "needle", label: "Injection", icon: "syringe", tint: TINTS.rose },
];

export function medType(id) {
  return MED_TYPES.find((t) => t.id === id) ?? MED_TYPES[1];
}
