/**
 * Extends app.json. Google Sign-In's config plugin needs the iOS URL scheme (the reversed iOS OAuth client id),
 * so it is only added when EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set (in .env.local). Without it the app still
 * builds and the Google button reports "not configured".
 */
module.exports = ({ config }) => {
  const iosClientId = (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '').trim();
  if (!iosClientId) return config;
  const iosUrlScheme = `com.googleusercontent.apps.${iosClientId.replace(/\.apps\.googleusercontent\.com$/, '')}`;
  return { ...config, plugins: [...(config.plugins ?? []), ['@react-native-google-signin/google-signin', { iosUrlScheme }]] };
};
