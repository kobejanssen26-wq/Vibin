import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, adminUpload } from "../api";
import { formatBytes, type StorageConfig } from "./types";

import { t } from "../i18n";
export interface UploadItem {
  key: number;
  file: File;
  folderId: string;
  folderName: string;
  /** wait = in the queue, up = being sent, done, error, exists = the name is taken (the person decides) */
  status: "wait" | "up" | "done" | "error" | "exists";
  progress: number;
  message?: string;
  savedAs?: string;
  conflict: "fail" | "rename";
}

/**
 * The upload queue: files are sent one at a time (a Worker has little memory), each with its own progress and its own
 * plain-language result. Problems we can see before sending (type, size, empty) are reported without a round trip; the server
 * checks everything again. A name that is taken is not an error: the person chooses to keep both or skip.
 */
export function useUploads(config: StorageConfig | null, onSettled: () => void) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const seq = useRef(1);
  const busy = useRef(false);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const allowed = useRef<Set<string>>(new Set());
  allowed.current = new Set((config?.allowedExtensions ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  const max = config?.maxFileBytes ?? 10 * 1024 * 1024;

  const patch = useCallback((key: number, p: Partial<UploadItem>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...p } : i))), []);

  const add = useCallback(
    (files: File[], folderId: string, folderName: string) => {
      const next: UploadItem[] = files.map((file) => {
        const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
        let message: string | undefined;
        if (file.size === 0) message = t("This file is empty.");
        else if (file.size > max) message = t("Too large ({file}). Maximum {max} per file.", { file: formatBytes(file.size), max: formatBytes(max) });
        else if (!ext) message = t("This file has no extension (like .pdf), so VIBIN does not know what it is.");
        else if (allowed.current.size && !allowed.current.has(ext)) message = t("The file type .{ext} is not supported.", { ext });
        return { key: seq.current++, file, folderId, folderName, status: message ? "error" : "wait", progress: 0, message, conflict: "fail" } as UploadItem;
      });
      setItems((all) => [...all, ...next]);
    },
    [max],
  );

  useEffect(() => {
    if (busy.current) return;
    const item = items.find((i) => i.status === "wait");
    if (!item) return;
    busy.current = true;
    patch(item.key, { status: "up", progress: 0 });
    adminUpload(
      `/cc/storage/upload?folder=${encodeURIComponent(item.folderId)}&name=${encodeURIComponent(item.file.name)}&conflict=${item.conflict}`,
      item.file,
      (f) => patch(item.key, { progress: f }),
    )
      .then((r) => {
        const saved = (r as { file?: { name?: string; renamed?: boolean } } | null)?.file;
        patch(item.key, { status: "done", progress: 1, savedAs: saved?.renamed ? saved.name : undefined });
      })
      .catch((e: unknown) => {
        if (e instanceof AdminApiError && e.status === 409 && (e.details as { code?: string } | undefined)?.code === "name_taken") {
          patch(item.key, { status: "exists", message: t("A file with this name already exists.") });
        } else {
          patch(item.key, { status: "error", message: e instanceof Error ? e.message : t("The upload failed.") });
        }
      })
      .finally(() => {
        busy.current = false;
        setItems((all) => [...all]); // wake the effect for the next file
      });
  }, [items, patch]);

  // when the queue has nothing left to send, the folder listing is refreshed once
  const wasWorking = useRef(false);
  useEffect(() => {
    const working = items.some((i) => i.status === "wait" || i.status === "up");
    if (wasWorking.current && !working) settled.current();
    wasWorking.current = working;
  }, [items]);

  return {
    items,
    add,
    keepBoth: (key: number) => patch(key, { status: "wait", conflict: "rename", message: undefined }),
    dismiss: (key: number) => setItems((all) => all.filter((i) => i.key !== key)),
    clearFinished: () => setItems((all) => all.filter((i) => i.status === "wait" || i.status === "up" || i.status === "exists")),
    working: items.some((i) => i.status === "wait" || i.status === "up"),
  };
}
