// 03 · Scan a medication. Full-screen camera with the cream viewfinder, a
// butter scan beam, and controls for photos, the shutter and the last scan.

import React, { useEffect, useRef, useState } from "react";
import { Alert, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { useIsFocused } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { api } from "../api/client";
import { Icon, IconChip } from "../ui/components";
import { Tap, useLoop } from "../ui/motion";
import { colors, fonts, gradients } from "../ui/theme";

import AmbientLight from "../../assets/figma/ambient-light.svg";
import ScanFrame from "../../assets/figma/scan-frame.svg";
import Shutter from "../../assets/figma/shutter.svg";

const IOS_DEFAULT_ZOOM = 0.1;
const MODES = [
  { id: "box", label: "Box", hint: "Point at the brand name on a box or blister pack" },
  { id: "prescription", label: "Prescription", hint: "Point at the medicine name on your prescription" },
];

// How long to wait for the return transition to report that it ended before
// starting the camera anyway.
export const CAMERA_START_FALLBACK_MS = 450;

// Decides when the camera preview may be on screen. The preview is turned off
// whenever the scanner loses focus and is only turned back on once the screen
// has settled after returning (its transition ended), as a brand-new native
// view (`session` changes). Starting it mid-transition on Android leaves the
// preview at the size it measured while sliding in: half the screen.
export function useCameraSession(navigation) {
  const [live, setLive] = useState(false);
  const [session, setSession] = useState(0);
  const liveRef = useRef(false);

  useEffect(() => {
    let timer = null;
    const start = () => {
      clearTimeout(timer);
      timer = null;
      if (liveRef.current) return;
      liveRef.current = true;
      setSession((n) => n + 1);
      setLive(true);
    };
    const stop = () => {
      clearTimeout(timer);
      timer = null;
      liveRef.current = false;
      setLive(false);
    };
    const onFocus = () => {
      clearTimeout(timer);
      timer = setTimeout(start, CAMERA_START_FALLBACK_MS);
    };
    const subs = [
      navigation.addListener("focus", onFocus),
      navigation.addListener("blur", stop),
      navigation.addListener("transitionEnd", (e) => {
        if (!e?.data?.closing && navigation.isFocused?.() !== false) start();
      }),
    ];
    if (navigation.isFocused?.()) onFocus();
    return () => {
      clearTimeout(timer);
      subs.forEach((unsubscribe) => unsubscribe?.());
    };
  }, [navigation]);

  return { live, session };
}

// The result of the last scan, so the clock button can bring it back.
let lastScan = null;

// Turns the backend's answer into what the result screen shows.
export function toScanResult(data) {
  return {
    readAs: data?.brand_token || data?.brand_raw || "",
    brand: data?.label?.brand_name || null,
    generic: data?.label?.generic_name || null,
    sections: data?.label?.sections || {},
    found: !!data?.label,
  };
}

function Viewfinder({ scanning }) {
  const breath = useLoop(2400);
  const beam = useLoop(2400);
  const blink = useLoop(1200, { enabled: scanning });
  const frameStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.03 * breath.value }] }));
  const beamStyle = useAnimatedStyle(() => ({ transform: [{ translateY: 226 * beam.value }] }));
  const pillStyle = useAnimatedStyle(() => ({ opacity: scanning ? 0.55 + 0.45 * blink.value : 1 }));
  return (
    <View style={styles.finder} pointerEvents="none">
      <Animated.View style={[styles.frame, frameStyle]}>
        <ScanFrame />
      </Animated.View>
      <Animated.View style={[styles.beam, beamStyle]}>
        <LinearGradient colors={["rgba(242,206,120,0)", "rgba(242,206,120,0.28)"]} style={styles.trail} />
        <View style={styles.line} />
      </Animated.View>
      <Animated.View style={[styles.detecting, pillStyle]}>
        <Icon name="sparkles" size={18} color={colors.butter} />
        <Text style={styles.detectingText}>{scanning ? "Label found, reading details…" : "Hold steady over the name"}</Text>
      </Animated.View>
    </View>
  );
}

export default function ScannerScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const camera = useCameraSession(navigation);
  const [size, setSize] = useState(null);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef(null);
  const [scanning, setScanning] = useState(false);
  const [torch, setTorch] = useState(false);
  const [mode, setMode] = useState("box");

  async function toJpeg(uri) {
    const out = await ImageManipulator.manipulateAsync(uri, [], { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG });
    return out.uri;
  }

  async function scan(uri) {
    setScanning(true);
    try {
      const data = await api.scanLabel(uri);
      lastScan = { result: toScanResult(data), photoUri: uri };
      navigation.navigate("ScanResult", lastScan);
    } catch (e) {
      Alert.alert("Scan failed", e?.message || "Try a clearer photo in good light.");
    } finally {
      setScanning(false);
    }
  }

  async function capture() {
    if (scanning || !cameraRef.current) return;
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 1, skipProcessing: false });
      await scan(await toJpeg(photo.uri));
    } catch (e) {
      Alert.alert("Camera error", e?.message || "Couldn't take the photo.");
    }
  }

  async function pickFromGallery() {
    if (scanning) return;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
      if (!res.canceled && res.assets?.[0]?.uri) await scan(await toJpeg(res.assets[0].uri));
    } catch (e) {
      Alert.alert("Couldn't open photos", e?.message || "Please try again.");
    }
  }

  const granted = !!permission?.granted;
  const hint = MODES.find((m) => m.id === mode).hint;

  return (
    <LinearGradient
      colors={gradients.scanner}
      style={styles.root}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSize((old) => (old && old.width === w && old.height === h ? old : { width: w, height: h }));
      }}
    >
      {focused && <StatusBar style="light" />}
      {focused && granted && camera.live && size ? (
        <CameraView
          key={camera.session}
          ref={cameraRef}
          testID="scanner-camera"
          style={[styles.camera, size]}
          facing="back"
          enableTorch={torch}
          enableZoomGesture={false}
          autofocus="on"
          zoom={Platform.OS === "ios" ? IOS_DEFAULT_ZOOM : 0}
        />
      ) : (
        <View style={[styles.ambient, { left: (width - 660) / 2 }]} pointerEvents="none">
          <AmbientLight />
        </View>
      )}
      {granted && (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(52,80,106,0.9)", "rgba(52,80,106,0)"]}
            style={[styles.scrim, { top: 0, height: insets.top + 190 }]}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(19,32,41,0)", "rgba(19,32,41,0.92)"]}
            style={[styles.scrim, { bottom: 0, height: 330 }]}
          />
        </>
      )}

      <View style={[styles.topBar, { marginTop: insets.top + 11 }]}>
        <Tap onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Close" style={styles.glass}>
          <Icon name="x" size={20} color={colors.white} />
        </Tap>
        <Text style={styles.title}>Scan medication</Text>
        {granted ? (
          <Tap
            onPress={() => setTorch((t) => !t)}
            accessibilityRole="switch"
            accessibilityState={{ checked: torch }}
            accessibilityLabel="Flashlight"
            style={[styles.glass, torch && { backgroundColor: "rgba(242,206,120,0.28)" }]}
          >
            <Icon name="zap" size={20} color={torch ? colors.butter : colors.white} />
          </Tap>
        ) : (
          <View style={{ width: 44 }} />
        )}
      </View>

      {granted ? (
        <>
          <Text style={styles.hint}>{hint}</Text>
          <Viewfinder scanning={scanning} />
          <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) + 24 }]}>
            <View style={styles.modes}>
              {MODES.map((m) => (
                <Tap
                  key={m.id}
                  onPress={() => setMode(m.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === m.id }}
                  style={[styles.mode, mode === m.id && styles.modeOn]}
                >
                  <Text style={mode === m.id ? styles.modeTextOn : styles.modeText}>{m.label}</Text>
                </Tap>
              ))}
            </View>
            <View style={styles.controls}>
              <Tap onPress={pickFromGallery} accessibilityRole="button" accessibilityLabel="Choose a photo" style={styles.round}>
                <Icon name="image" size={22} color={colors.white} />
              </Tap>
              <Tap
                onPress={capture}
                disabled={scanning}
                accessibilityRole="button"
                accessibilityLabel="Take photo"
                scaleTo={0.92}
                style={{ opacity: scanning ? 0.6 : 1 }}
              >
                <Shutter />
              </Tap>
              <Tap
                onPress={() => lastScan && navigation.navigate("ScanResult", lastScan)}
                disabled={!lastScan}
                accessibilityRole="button"
                accessibilityLabel="Last scan"
                style={[styles.round, !lastScan && { opacity: 0.45 }]}
              >
                <Icon name="clock" size={22} color={colors.white} />
              </Tap>
            </View>
          </View>
        </>
      ) : (
        <View style={styles.permission}>
          <IconChip icon="scan" size={72} iconSize={34} bg="rgba(255,255,255,0.14)" color={colors.cream} />
          <Text style={styles.permTitle}>Scan your medicine</Text>
          <Text style={styles.permBody}>
            Point the camera at a medicine box and iCare will find its leaflet: what it's for, how to take it and the
            warnings.
          </Text>
          <Tap onPress={requestPermission} accessibilityRole="button" style={styles.permButton}>
            <Text style={styles.permButtonText}>Allow camera</Text>
          </Tap>
          <Tap onPress={pickFromGallery} accessibilityRole="button" hitSlop={10}>
            <Text style={styles.permLink}>Choose a photo instead</Text>
          </Tap>
        </View>
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  camera: { position: "absolute", top: 0, left: 0 },
  ambient: { position: "absolute", top: 154 },
  scrim: { position: "absolute", left: 0, right: 0 },
  topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20 },
  glass: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { flex: 1, textAlign: "center", fontFamily: fonts.display, fontSize: 18, color: colors.white },
  hint: {
    marginTop: 26,
    alignSelf: "center",
    width: 320,
    textAlign: "center",
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: "rgba(255,255,255,0.7)",
  },
  finder: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: { width: 270, height: 270 },
  beam: { position: "absolute", width: 234, height: 46, top: "50%", marginTop: -147 },
  trail: { height: 42, width: 234 },
  line: {
    height: 3,
    width: 234,
    borderRadius: 2,
    backgroundColor: colors.butter,
    shadowColor: colors.butter,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  detecting: {
    position: "absolute",
    top: "50%",
    marginTop: 160,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  detectingText: { fontFamily: fonts.bold, fontSize: 14, color: colors.white },
  bottom: { alignItems: "center", gap: 26, paddingTop: 30 },
  modes: {
    flexDirection: "row",
    gap: 4,
    padding: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  mode: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999 },
  modeOn: { backgroundColor: colors.cream },
  modeText: { fontFamily: fonts.bold, fontSize: 13, color: "rgba(255,255,255,0.75)" },
  modeTextOn: { fontFamily: fonts.heavy, fontSize: 13, color: colors.navy },
  controls: { width: 300, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  round: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  permission: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 14 },
  permTitle: { fontFamily: fonts.display, fontSize: 26, color: colors.white, marginTop: 8 },
  permBody: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 22,
    color: "rgba(255,255,255,0.75)",
    textAlign: "center",
  },
  permButton: {
    alignSelf: "stretch",
    height: 58,
    borderRadius: 20,
    backgroundColor: colors.cream,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
  },
  permButtonText: { fontFamily: fonts.display, fontSize: 17, color: colors.navy },
  permLink: { fontFamily: fonts.bold, fontSize: 14, color: colors.cream },
});
