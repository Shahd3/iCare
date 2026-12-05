import "react-native-gesture-handler";
import React, { useEffect, useState } from "react";
import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { Fredoka_600SemiBold, Fredoka_700Bold } from "@expo-google-fonts/fredoka";
import {
  Nunito_400Regular,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
} from "@expo-google-fonts/nunito";
import { LeckerliOne_400Regular } from "@expo-google-fonts/leckerli-one";
import {
  initNotifications,
  registerNotificationResponseHandler,
} from "./src/services/NotificationService";
import { markTaken, syncNotificationSchedules } from "./src/services/ReminderService";
import { loadProfile } from "./src/storage/profile";
import { colors } from "./src/ui/theme";
import TabBar from "./src/ui/TabBar";

import Welcome from "./src/pages/Welcome";
import Today from "./src/pages/Today";
import Rhythm from "./src/pages/Rhythm";
import Nearby from "./src/pages/Nearby";
import Scanner from "./src/pages/Scanner";
import ScanResult from "./src/pages/ScanResult";
import Ask from "./src/pages/Ask";
import AddMedication from "./src/pages/AddMedication";

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.background, primary: colors.blue },
};

function Tabs() {
  return (
    <Tab.Navigator tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: "shift" }}>
      <Tab.Screen name="Today" component={Today} />
      <Tab.Screen name="Rhythm" component={Rhythm} />
      <Tab.Screen name="Nearby" component={Nearby} />
    </Tab.Navigator>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Fredoka_600SemiBold,
    Fredoka_700Bold,
    Nunito_400Regular,
    Nunito_600SemiBold,
    Nunito_700Bold,
    Nunito_800ExtraBold,
    LeckerliOne_400Regular,
  });
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    loadProfile().then(setProfile);
  }, []);

  useEffect(() => {
    if (!profile?.onboarded) return;
    (async () => {
      try {
        const allowed = await initNotifications();
        if (allowed) await syncNotificationSchedules();
      } catch (e) {
        console.warn("Notification setup failed:", e);
      }
    })();
  }, [profile?.onboarded]);

  useEffect(() => {
    const sub = registerNotificationResponseHandler(markTaken);
    return () => sub?.remove();
  }, []);

  // Hold the splash screen until the typefaces and profile are ready.
  if ((!fontsLoaded && !fontError) || !profile) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <NavigationContainer theme={navTheme}>
          <Stack.Navigator
            initialRouteName={profile.onboarded ? "Tabs" : "Welcome"}
            screenOptions={{
              headerShown: false,
              animation: "slide_from_right",
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="Welcome" component={Welcome} options={{ animation: "fade" }} />
            <Stack.Screen name="Tabs" component={Tabs} options={{ animation: "fade" }} />
            <Stack.Screen name="Scan" component={Scanner} options={{ animation: "slide_from_bottom" }} />
            <Stack.Screen name="ScanResult" component={ScanResult} />
            <Stack.Screen name="Ask" component={Ask} />
            <Stack.Screen name="Add" component={AddMedication} />
          </Stack.Navigator>
        </NavigationContainer>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
