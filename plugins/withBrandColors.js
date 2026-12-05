// Gives Android's own dialogs (time picker, alerts) iCare's navy instead
// of the default teal. Applied when the native project is generated, so it
// needs a rebuild: `npx expo run:android`.
const { withAndroidColors, withAndroidStyles, AndroidConfig } = require("expo/config-plugins");

const NAVY = "#0D315B";

function withBrandColors(config) {
  config = withAndroidColors(config, (c) => {
    c.modResults = AndroidConfig.Colors.assignColorValue(c.modResults, { name: "colorAccent", value: NAVY });
    c.modResults = AndroidConfig.Colors.assignColorValue(c.modResults, { name: "colorPrimary", value: NAVY });
    return c;
  });
  return withAndroidStyles(config, (c) => {
    const theme = { name: "AppTheme", parent: "Theme.AppCompat.DayNight.NoActionBar" };
    c.modResults = AndroidConfig.Styles.assignStylesValue(c.modResults, {
      add: true,
      parent: theme,
      name: "colorAccent",
      value: "@color/colorAccent",
    });
    c.modResults = AndroidConfig.Styles.assignStylesValue(c.modResults, {
      add: true,
      parent: theme,
      name: "colorPrimary",
      value: "@color/colorPrimary",
    });
    return c;
  });
}

module.exports = withBrandColors;
