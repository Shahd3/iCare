// Smoke tests: each screen renders with real data and its main interaction
// works end to end (storage, services, UI).

import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import AsyncStorage from "@react-native-async-storage/async-storage";

import Today from "../src/pages/Today";
import Rhythm from "../src/pages/Rhythm";
import Nearby, { formatDistance, placePins, walkMinutes } from "../src/pages/Nearby";
import Ask from "../src/pages/Ask";
import AddMedication, { composeDosage } from "../src/pages/AddMedication";
import ScanResult, { titleCase, toPoints } from "../src/pages/ScanResult";
import Scanner, { toScanResult } from "../src/pages/Scanner";
import Welcome from "../src/pages/Welcome";
import { loadReminders } from "../src/storage/reminders";
import { loadProfile } from "../src/storage/profile";

jest.mock("expo-notifications", () => require("./__helpers__/mockNotifications").factory());
jest.mock("expo-location", () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: "denied" })),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(async () => null),
  Accuracy: { Balanced: 3 },
}));
// Each CameraView mount gets its own id, so tests can tell a fresh preview
// from one that stayed mounted.
const mockCamera = { granted: false, mounts: 0 };
jest.mock("expo-camera", () => {
  const React = require("react");
  const { View } = require("react-native");
  const CameraView = React.forwardRef((props, ref) => {
    const [id] = React.useState(() => ++mockCamera.mounts);
    return React.createElement(View, { testID: props.testID, style: props.style, accessibilityHint: `mount-${id}` });
  });
  return { CameraView, useCameraPermissions: () => [{ granted: mockCamera.granted }, jest.fn()] };
});
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: "jpeg" } }));
jest.mock("react-native-modal-datetime-picker", () => () => null);

const EVERY_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const json = (body, status = 200) =>
  Promise.resolve({ ok: status < 400, status, text: () => Promise.resolve(JSON.stringify(body)) });

// Renders a screen inside a real navigator, so focus effects run. `navigation`
// overrides individual navigation methods so the test can watch them.
const Stack = createNativeStackNavigator();
function inNavigator(Component, { navigation } = {}) {
  const Screen = (props) => (
    <Component {...props} navigation={navigation ? { ...props.navigation, ...navigation } : props.navigation} />
  );
  return render(
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Screen" component={Screen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

beforeEach(async () => {
  await AsyncStorage.clear();
  global.fetch = jest.fn();
});

describe("Today", () => {
  it("greets by name, lists today's doses and ticks one off", async () => {
    await AsyncStorage.setItem("profile", JSON.stringify({ name: "Shahd", onboarded: true }));
    await AsyncStorage.setItem(
      "reminders",
      JSON.stringify([
        { id: "a", medName: "Panadol", dosage: "1 pill", days: EVERY_DAY, hour: 23, minute: 59, time: "11:59 PM", scheduleVersion: 2 },
      ])
    );
    inNavigator(Today);

    expect(await screen.findByText("Shahd")).toBeTruthy();
    expect(await screen.findAllByText("Panadol")).toHaveLength(2); // next-dose card and schedule row
    expect(screen.getByText("0/1")).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Panadol taken today"));
    });

    await waitFor(() => expect(screen.getByText("All done for today")).toBeTruthy());
    expect(screen.getByText("1/1")).toBeTruthy();
    expect((await loadReminders())[0].history).toHaveLength(1);
  });

  it("invites the first medication when there are none", async () => {
    inNavigator(Today);
    expect(await screen.findByText("No medications yet")).toBeTruthy();
    expect(screen.getByText("Nothing due today")).toBeTruthy();
  });
});

describe("Rhythm", () => {
  it("shows an honest empty state before there's history", async () => {
    inNavigator(Rhythm);
    expect(await screen.findByText(/No new suggestions yet/)).toBeTruthy();
    expect(screen.getByText("nothing due yet")).toBeTruthy();
    expect(screen.getByText("0 days")).toBeTruthy();
  });
});

describe("Nearby", () => {
  it("says when location is off and never invents details", async () => {
    fetch.mockReturnValueOnce(
      json({
        pharmacies: [
          { name: "Aster Pharmacy", address: null, opening_hours: null, phone: null, distance_km: 1.2, maps_url: "https://maps" },
        ],
      })
    );
    render(<Nearby />);
    expect(await screen.findByText("Aster Pharmacy")).toBeTruthy();
    expect(screen.getByText("Address not listed")).toBeTruthy();
    expect(screen.getByText("Hours not listed")).toBeTruthy();
    expect(screen.getByText(/Location is off/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Call /)).toBeNull();
  });

  it("lists the nearest first and filters by name", async () => {
    fetch.mockReturnValueOnce(
      json({
        pharmacies: [
          { name: "Aster Pharmacy", distance_km: 1.2, latitude: 24.35, longitude: 54.54 },
          { name: "Life Pharmacy", distance_km: 0.4, latitude: 24.346, longitude: 54.54 },
        ],
      })
    );
    render(<Nearby />);
    expect(await screen.findByText("2 pharmacies nearby")).toBeTruthy();
    expect(screen.getByText("Life Pharmacy")).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText("Search pharmacies"), "aster");
    expect(screen.getByText("1 pharmacy nearby")).toBeTruthy();
    expect(screen.getByText("Aster Pharmacy")).toBeTruthy();
  });

  it("offers a retry when the server fails", async () => {
    fetch.mockReturnValueOnce(json({ detail: "The map service is unavailable right now." }, 502));
    render(<Nearby />);
    expect(await screen.findByText("The map service is unavailable right now.")).toBeTruthy();

    fetch.mockReturnValueOnce(json({ pharmacies: [{ name: "Life Pharmacy", distance_km: 0.4 }] }));
    await act(async () => {
      fireEvent.press(screen.getByText("Try again"));
    });
    expect(await screen.findByText("Life Pharmacy")).toBeTruthy();
  });

  it("works out walking time, distance and pin positions", () => {
    expect(walkMinutes(0.4)).toBe(5);
    expect(walkMinutes(undefined)).toBe(Infinity);
    expect(formatDistance(0.42)).toBe("420 m");
    expect(formatDistance(1.25)).toBe("1.3 km");
    const [north, east] = placePins(
      [
        { latitude: 24.01, longitude: 54 },
        { latitude: 24, longitude: 54.01 },
      ],
      { lat: 24, lon: 54 }
    );
    expect(north.x).toBeCloseTo(175);
    expect(north.y).toBeLessThan(300);
    expect(east.x).toBeGreaterThan(175);
    expect(east.y).toBeCloseTo(300);
  });
});

describe("Ask iCare", () => {
  const ANSWER = {
    answer: "The label says to take metformin with meals.",
    answerable: true,
    sources: [
      {
        id: "metformin/dosage_and_administration/0",
        drug: "metformin",
        brand_names: ["Glucophage"],
        section: "Dosage and administration",
        text: "Starting dose: 500 mg orally twice a day, with meals.",
      },
    ],
    disclaimer: "General information, not medical advice.",
    model: "openai/gpt-oss-120b",
  };

  it("suggests questions about the user's own medicines and answers with the label source", async () => {
    await AsyncStorage.setItem(
      "reminders",
      JSON.stringify([{ id: "1", medName: "Glucophage", type: "Pill", dosage: "500 mg", days: EVERY_DAY, hour: 8, minute: 0 }])
    );
    fetch.mockReturnValueOnce(json(ANSWER));
    render(<Ask navigation={{ goBack: jest.fn() }} />);

    const chip = await screen.findByLabelText("Ask: Can I take Glucophage with food?");
    await act(async () => {
      fireEvent.press(chip);
    });

    expect(await screen.findByText(ANSWER.answer)).toBeTruthy();
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ question: "Can I take Glucophage with food?", history: [] });
    expect(screen.getByText(ANSWER.disclaimer)).toBeTruthy();
    expect(screen.queryByLabelText("Ask: Can I take Glucophage with food?")).toBeNull(); // starters hide once asked

    // The source opens to show the label's own words.
    expect(screen.queryByText(ANSWER.sources[0].text)).toBeNull();
    fireEvent.press(screen.getByLabelText("Metformin · Dosage and administration. Show the label text"));
    expect(screen.getByText(ANSWER.sources[0].text)).toBeTruthy();
  });

  it("sends a typed question and shows a server error as a message", async () => {
    fetch.mockReturnValueOnce(json({ detail: "iCare's assistant is busy right now. Please try again in a minute." }, 503));
    render(<Ask navigation={{ goBack: jest.fn() }} />);

    expect(screen.getByLabelText("Send question")).toBeDisabled();
    fireEvent.changeText(screen.getByLabelText("Ask a question"), "  Can I take Panadol at night?  ");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Send question"));
    });

    expect(await screen.findByText("iCare's assistant is busy right now. Please try again in a minute.")).toBeTruthy();
    expect(screen.getByText("Can I take Panadol at night?")).toBeTruthy();
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ question: "Can I take Panadol at night?", history: [] });
  });

  it("shows the emergency notice first, without repeating it", async () => {
    const notice = "If you or someone else has taken too much of a medicine, call your local emergency number now.";
    fetch.mockReturnValueOnce(json({ ...ANSWER, answer: notice, answerable: false, sources: [], emergency: notice }));
    render(<Ask navigation={{ goBack: jest.fn() }} />);

    fireEvent.changeText(screen.getByLabelText("Ask a question"), "I took too many pills");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Send question"));
    });

    expect(await screen.findAllByText(notice)).toHaveLength(1);
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("sends the conversation so far with a follow-up question", async () => {
    fetch.mockReturnValueOnce(json(ANSWER)).mockReturnValueOnce(json({ ...ANSWER, answer: "Twice a day, with meals." }));
    render(<Ask navigation={{ goBack: jest.fn() }} />);

    for (const q of ["Can I take Glucophage with food?", "How often do I take it?"]) {
      fireEvent.changeText(screen.getByLabelText("Ask a question"), q);
      await act(async () => {
        fireEvent.press(screen.getByLabelText("Send question"));
      });
    }

    expect(await screen.findByText("Twice a day, with meals.")).toBeTruthy();
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      question: "How often do I take it?",
      history: [
        { role: "user", content: "Can I take Glucophage with food?" },
        { role: "assistant", content: ANSWER.answer },
      ],
    });
  });
});

describe("Ask iCare helpers", () => {
  const { chatHistory, isArabic, suggestedQuestions } = require("../src/pages/Ask");

  it("keeps the last few said messages as chat history, without errors", () => {
    const said = Array.from({ length: 8 }, (_, i) =>
      i % 2 ? { from: "bot", kind: "answer", text: `a${i}` } : { from: "user", text: `q${i}` }
    );
    const history = chatHistory([...said, { from: "bot", kind: "error", text: "busy" }]);
    expect(history).toHaveLength(6);
    expect(history[0]).toEqual({ role: "user", content: "q2" });
    expect(history[5]).toEqual({ role: "assistant", content: "a7" });
    expect(chatHistory([{ from: "user", text: "x".repeat(2000) }])[0].content).toHaveLength(1500);
  });

  it("detects Arabic text for right-to-left layout", () => {
    expect(isArabic("هل يمكنني تناول Panadol مع الطعام؟")).toBe(true);
    expect(isArabic("Can I take Panadol?")).toBe(false);
  });

  it("puts the user's medicines first, without repeats, and caps the list", () => {
    const q = suggestedQuestions(["Glucophage", "Glucophage ", "", "Lipitor", "Panadol"]);
    expect(q).toEqual([
      "Can I take Glucophage with food?",
      "Can I take Glucophage at night?",
      "Can I take Lipitor with food?",
      "Can I take Lipitor at night?",
    ]);
    expect(suggestedQuestions([])).toHaveLength(3);
  });
});

describe("Add medication", () => {
  it("starts from a scanned name and says what is missing", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const navigation = { navigate: jest.fn(), setParams: jest.fn(), goBack: jest.fn() };
    render(<AddMedication navigation={navigation} route={{ params: { medName: "Panadol" } }} />);

    expect(await screen.findByDisplayValue("Panadol")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText("Add to my reminders"));
    });
    expect(alert).toHaveBeenCalledWith("A few details missing", "Medication type is required.\nDosage is required.");
    expect(await loadReminders()).toHaveLength(0);
    alert.mockRestore();
  });

  it("saves the reminder with its dose, days and food note", async () => {
    const navigation = { navigate: jest.fn(), setParams: jest.fn(), goBack: jest.fn() };
    render(<AddMedication navigation={navigation} route={{}} />);

    fireEvent.changeText(screen.getByLabelText("Medication name"), "Metformin");
    fireEvent.changeText(screen.getByLabelText("Strength"), "500 mg");
    fireEvent.changeText(screen.getByLabelText("Amount per dose"), "1 tablet");
    fireEvent.press(screen.getByLabelText("Tablet"));
    fireEvent.press(screen.getByText("Weekdays"));
    fireEvent.press(screen.getByLabelText("Take with food"));

    await act(async () => {
      fireEvent.press(screen.getByText("Add to my reminders"));
    });
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    const [saved] = await loadReminders();
    expect(saved).toMatchObject({
      medName: "Metformin",
      type: "pill",
      dosage: "500 mg · 1 tablet",
      days: ["Mon", "Tue", "Wed", "Thu", "Fri"],
      time: "08:00 AM",
      withFood: true,
    });
  });

  it("joins strength and amount", () => {
    expect(composeDosage(" 500 mg ", "")).toBe("500 mg");
    expect(composeDosage("", "2 tablets")).toBe("2 tablets");
  });
});

describe("Scan result", () => {
  const data = {
    brand_token: "PANADOL",
    label: {
      brand_name: "PANADOL extra",
      generic_name: "PARACETAMOL",
      sections: {
        Purposes: "Pain reliever. Fever reducer.",
        Warnings: "Liver warning: this product contains acetaminophen. Do not use with other drugs containing acetaminophen.",
      },
    },
  };
  const nav = () => ({ navigate: jest.fn(), goBack: jest.fn() });

  it("shows the label in plain sections", () => {
    render(<ScanResult navigation={nav()} route={{ params: { result: toScanResult(data) } }} />);
    expect(screen.getByText("Panadol Extra")).toBeTruthy();
    expect(screen.getByText("Paracetamol")).toBeTruthy();
    expect(screen.getByText("Label found")).toBeTruthy();
    expect(screen.getByText("Liver warning: this product contains acetaminophen.")).toBeTruthy();
  });

  it("sends the name on to Add", () => {
    const navigation = nav();
    render(<ScanResult navigation={navigation} route={{ params: { result: toScanResult(data) } }} />);
    fireEvent.press(screen.getByText("Add to my meds"));
    expect(navigation.navigate).toHaveBeenCalledWith("Add", { medName: "Panadol Extra" });
  });

  it("says when no label matched", () => {
    render(<ScanResult navigation={nav()} route={{ params: { result: toScanResult({ brand_raw: "XYZ" }) } }} />);
    expect(screen.getByText("No label found")).toBeTruthy();
    expect(screen.getByText(/We read "XYZ" but found no matching label/)).toBeTruthy();
  });

  it("splits label text into short points", () => {
    expect(titleCase("PANADOL extra")).toBe("Panadol Extra");
    expect(toPoints("One thing. Two things. Three. Four.", 2)).toEqual(["One thing.", "Two things."]);
    expect(toPoints("• first line\n• second line")).toEqual(["first line", "second line"]);
  });
});

describe("Welcome", () => {
  it("saves the name and finishes onboarding", async () => {
    const reset = jest.fn();
    inNavigator(Welcome, { navigation: { reset } });
    fireEvent.press(await screen.findByLabelText("Let's get started"));
    fireEvent.changeText(await screen.findByLabelText("Your first name"), "Shahd");
    fireEvent.press(screen.getByLabelText("Continue"));
    await act(async () => {
      fireEvent.press(await screen.findByText("Skip for now"));
    });
    await waitFor(() => expect(reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: "Tabs" }] }));
    expect(await loadProfile()).toEqual({ name: "Shahd", onboarded: true });
  });
});

describe("Scanner camera", () => {
  const Result = ({ navigation }) => {
    const { Text } = require("react-native");
    return (
      <>
        <Text onPress={() => navigation.goBack()}>Scan again</Text>
        <Text onPress={() => navigation.goBack()}>Back arrow</Text>
      </>
    );
  };
  const Start = ({ navigation }) => {
    const { Text } = require("react-native");
    return <Text onPress={() => navigation.navigate("Scan")}>Open scanner</Text>;
  };

  function renderStack() {
    return render(
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Start" component={Start} />
          <Stack.Screen name="Scan" component={Scanner} />
          <Stack.Screen name="ScanResult" component={Result} />
        </Stack.Navigator>
      </NavigationContainer>
    );
  }

  // The scanner's root reports its size, as on a 390 x 844 phone.
  function layOut() {
    const camera = screen.UNSAFE_root.findAll((n) => typeof n.props.onLayout === "function" && n.props.colors);
    act(() => camera[0].props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } } }));
  }

  const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

  beforeEach(() => {
    mockCamera.granted = true;
    mockCamera.mounts = 0;
  });
  afterEach(() => {
    mockCamera.granted = false;
  });

  it.each(["Scan again", "Back arrow"])("fills the screen with a fresh preview after %s", async (button) => {
    renderStack();
    fireEvent.press(screen.getByText("Open scanner"));
    layOut();
    const first = await screen.findByTestId("scanner-camera", {}, { timeout: 2000 });
    expect(flat(first.props.style)).toMatchObject({ position: "absolute", top: 0, left: 0, width: 390, height: 844 });
    const firstMount = first.props.accessibilityHint;

    // Off to the result screen: the preview is switched off underneath it.
    act(() => screen.UNSAFE_root.findByType(Scanner).props.navigation.navigate("ScanResult"));
    await waitFor(() => expect(screen.queryByTestId("scanner-camera")).toBeNull());

    fireEvent.press(screen.getByText(button));
    const again = await screen.findByTestId("scanner-camera", {}, { timeout: 2000 });
    expect(again.props.accessibilityHint).not.toBe(firstMount);
    expect(flat(again.props.style)).toMatchObject({ position: "absolute", top: 0, left: 0, width: 390, height: 844 });
  });
});
