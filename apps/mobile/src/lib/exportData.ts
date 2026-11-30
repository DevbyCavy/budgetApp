import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { api } from "./api";

/**
 * "Export my data": fetches everything the API stores about the user, saves it as a JSON file
 * in the app's cache, and opens the share sheet so they can save it to Files, AirDrop or email it.
 * The cache copy is overwritten on the next export; iOS may also clear it.
 */
export async function exportMyData(): Promise<void> {
  const data = await api<unknown>("/me/export");
  const file = new File(Paths.cache, `budget-export-${new Date().toISOString().slice(0, 10)}.json`);
  file.create({ overwrite: true });
  await file.write(JSON.stringify(data, null, 2));

  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device");
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: "Export my data" });
}
