import { api } from "./api";

/** Downloads everything VIBIN holds on the signed-in person, also a guest (GDPR access and portability). */
export async function downloadMyData(): Promise<void> {
  const data = await api("/me/export");
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "vibin-data-export.json";
  a.click();
  URL.revokeObjectURL(url);
}
