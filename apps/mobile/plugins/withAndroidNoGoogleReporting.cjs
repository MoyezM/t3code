const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

// M3 Code: Google's ML Kit, which on-device dictation uses, reports usage through this library
// (com.google.android.datatransport). It finds its uploader only through these manifest entries.
// Without them it drops each report as it is made: nothing is stored or sent.
const REPORTING = [
  ["service", "com.google.android.datatransport.runtime.backends.TransportBackendDiscovery"],
  [
    "service",
    "com.google.android.datatransport.runtime.scheduling.jobscheduling.JobInfoSchedulerService",
  ],
  [
    "receiver",
    "com.google.android.datatransport.runtime.scheduling.jobscheduling.AlarmManagerSchedulerBroadcastReceiver",
  ],
];

module.exports = function withAndroidNoGoogleReporting(config) {
  return withAndroidManifest(config, (nextConfig) => {
    AndroidConfig.Manifest.ensureToolsAvailable(nextConfig.modResults);
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(nextConfig.modResults);
    for (const [tag, name] of REPORTING) {
      (application[tag] ??= []).push({ $: { "android:name": name, "tools:node": "remove" } });
    }
    return nextConfig;
  });
};
