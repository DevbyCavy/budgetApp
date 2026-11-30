import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { api } from "./api";

/**
 * "Export my data": fetches everything the API stores about the user, saves it as a JSON file
 * in the app's cache, and opens the share sheet so they can save it to Files, AirDrop or email it.
 * The file holds all their financial data, so it's deleted as soon as the share sheet closes.
 */
export async function exportMyData(): Promise<void> {
  const data = await api<unknown>("/me/export");
  const file = new File(Paths.cache, `budget-export-${new Date().toISOString().slice(0, 10)}.json`);
  file.create({ overwrite: true });
  await file.write(JSON.stringify(data, null, 2));

  try {
    if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device");
    // Resolves once the share sheet is dismissed, after the chosen app has copied the file.
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: "Export my data" });
  } finally {
    try {
      if (file.exists) file.delete();
    } catch {
      // Best effort: iOS clears the cache folder eventually anyway.
    }
  }
}
