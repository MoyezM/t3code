import {
  createHourlyCheck,
  fetchAppStoreUpdate,
  storePageUrl,
} from "@t3tools/client-runtime/app-store";
import * as Atom from "effect/reactivity/Atom";
import { requireNativeModule } from "expo";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { Platform } from "react-native";

import { subscribeAppActive } from "../../lib/appState";
import { whenLaunchSettled } from "../../lib/launchSettled";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { appAtomRegistry } from "../../state/atom-registry";
import { fetchApkUpdate, installedApkBuild } from "./apkUpdate";

const storePlatform = Platform.OS === "ios" ? "ios" : "android";

/** The newer store release this device can install, or null. */
export const storeUpdateAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:store-update"),
);

const apkBuild = Platform.OS === "android" ? installedApkBuild(Constants.expoConfig?.extra) : null;

async function readStoreUpdate(): Promise<string | null> {
  if (apkBuild !== null) return fetchApkUpdate(apkBuild);
  if (Platform.OS === "android") {
    const playStore = requireNativeModule<{ readVersionCode: () => Promise<number | null> }>(
      "T3StoreUpdate",
    );
    const versionCode = await playStore.readVersionCode();
    return versionCode === null ? null : String(versionCode);
  }
  // The binary's own version: an over-the-air update can change the one in the Expo config.
  const { applicationId, nativeApplicationVersion } = Application;
  if (applicationId === null || nativeApplicationVersion === null) return null;
  return fetchAppStoreUpdate({
    bundleId: applicationId,
    appVersion: nativeApplicationVersion,
    osVersion: String(Platform.Version),
  });
}

async function checkStoreUpdate(): Promise<void> {
  appAtomRegistry.set(storeUpdateAtom, await readStoreUpdate());
}

/** For the check a user asks for. False when a newer APK could not be ruled out. */
export async function checkApkUpdateNow(): Promise<boolean> {
  if (apkBuild === null) return true;
  return checkStoreUpdate().then(
    () => true,
    () => false,
  );
}

export function installStoreUpdateChecks(): () => void {
  const check = createHourlyCheck(checkStoreUpdate);
  const checkAfterLaunch = () => void whenLaunchSettled().then(check);
  checkAfterLaunch();
  return subscribeAppActive(checkAfterLaunch);
}

export function openStorePage(): void {
  void tryOpenExternalUrl(storePageUrl(storePlatform));
}
