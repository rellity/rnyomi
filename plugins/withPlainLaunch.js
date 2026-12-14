// Launch without a splash image: the window shows the app's background colour until the
// first frame. Prebuild's template otherwise draws the Expo logo on white, and Android 12+
// draws its own splash with the app icon, which can't be turned off, only blanked.
const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('expo/config-plugins');

// The theme backgrounds of src/ui/theme/tokens.ts (light and dark).
const LIGHT = '#F7F6FB';
const DARK = '#14121C';
const COLOR = 'splashscreen_background';

const color = (value) => (config) =>
  (config.modResults = AndroidConfig.Colors.assignColorValue(config.modResults, { name: COLOR, value }));

function withPlainLaunch(config) {
  config = withAndroidColors(config, (c) => (color(LIGHT)(c), c));
  config = withAndroidColorsNight(config, (c) => (color(DARK)(c), c));
  return withAndroidStyles(config, (c) => {
    let xml = c.modResults;
    const set = (style, parent, name, value, targetApi) => {
      xml = AndroidConfig.Styles.assignStylesValue(xml, { add: true, parent: { name: style, parent }, name, value, targetApi });
    };
    for (const [style, parent] of [
      ['AppTheme', 'Theme.AppCompat.DayNight.NoActionBar'],
      ['Theme.App.SplashScreen', 'AppTheme'],
    ]) {
      set(style, parent, 'android:windowBackground', `@color/${COLOR}`);
    }
    // Android 12+ system splash: same colour, no icon.
    set('Theme.App.SplashScreen', 'AppTheme', 'android:windowSplashScreenBackground', `@color/${COLOR}`, '31');
    set('Theme.App.SplashScreen', 'AppTheme', 'android:windowSplashScreenAnimatedIcon', '@android:color/transparent', '31');
    c.modResults = xml;
    return c;
  });
}

module.exports = withPlainLaunch;
