import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * Where the session keeps its sign-in: the iOS Keychain / Android Keystore via SecureStore on a
 * phone. SecureStore doesn't exist in a browser, so the web build (used only for development
 * previews, `expo start --web`) falls back to localStorage. Never ship a web build with real
 * accounts on this.
 */
const web = Platform.OS === "web";

export function getItem(key: string): Promise<string | null> {
  if (web) return Promise.resolve(globalThis.localStorage?.getItem(key) ?? null);
  return SecureStore.getItemAsync(key);
}

export function setItem(key: string, value: string, options?: SecureStore.SecureStoreOptions): Promise<void> {
  if (web) {
    globalThis.localStorage?.setItem(key, value);
    return Promise.resolve();
  }
  return SecureStore.setItemAsync(key, value, options);
}

export function deleteItem(key: string): Promise<void> {
  if (web) {
    globalThis.localStorage?.removeItem(key);
    return Promise.resolve();
  }
  return SecureStore.deleteItemAsync(key);
}

export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY;
