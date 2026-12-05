// In-memory AsyncStorage for every test.
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);

// Gesture handler's own test setup (Swipeable on the dashboard).
require("react-native-gesture-handler/jestSetup");

// Icons load fonts through expo-asset, which tests don't need: draw each
// icon as a tiny Text with its name instead.
jest.mock("@expo/vector-icons", () => {
  const React = require("react");
  const { Text } = require("react-native");
  const icon = (set) => (props) => React.createElement(Text, null, `${set}:${props.name}`);
  return new Proxy({}, { get: (_, set) => icon(String(set)) });
});

// Fixed safe-area insets, as on a phone with a notch.
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
