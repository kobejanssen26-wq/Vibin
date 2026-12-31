import { api } from "./api";
import { inApp, saveFileInApp } from "./native";

/** Downloads everything VIBIN holds on the signed-in person, also a guest (GDPR access and portability). */
export async function downloadMyData(): Promise<void> {
  const data = await api("/me/export");
  const json = JSON.stringify(data, null, 2);
  if (inApp()) return saveFileInApp("vibin-data-export.json", "application/json", json);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "vibin-data-export.json";
  a.click();
  URL.revokeObjectURL(url);
}
