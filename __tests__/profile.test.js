import AsyncStorage from "@react-native-async-storage/async-storage";
import { loadProfile, saveProfile } from "../src/storage/profile";

beforeEach(() => AsyncStorage.clear());

it("starts empty and not onboarded", async () => {
  expect(await loadProfile()).toEqual({ name: "", onboarded: false });
});

it("saves a trimmed name and keeps earlier fields", async () => {
  await saveProfile({ name: "  Shahd  " });
  await saveProfile({ onboarded: true });
  expect(await loadProfile()).toEqual({ name: "Shahd", onboarded: true });
});

it("survives a corrupt stored value", async () => {
  await AsyncStorage.setItem("profile", "{not json");
  expect(await loadProfile()).toEqual({ name: "", onboarded: false });
});
