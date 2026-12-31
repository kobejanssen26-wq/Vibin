import { useCallback, useRef, useState } from "react";
import { AdminApiError, cc } from "../api";
import type { TreeNode, TreeResp } from "./types";

import { t } from "../i18n";
/**
 * The folder tree on the left (and in the "Verplaatsen" picker). The server sends only what is needed to show the tree unfolded
 * along the way to one folder (`/storage/tree?open=ID`); folders unfolded later are fetched when they are opened, and merged in.
 */
export function useFolderTree() {
  const [nodes, setNodes] = useState<Map<string, TreeNode>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [rootId, setRootId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const known = useRef(nodes);
  known.current = nodes;

  const load = useCallback(async (open: string | null, opts: { replace?: boolean } = {}) => {
    try {
      const r = await cc<TreeResp>(`/storage/tree${open ? `?open=${encodeURIComponent(open)}` : ""}`);
      setRootId(r.rootId);
      setNodes((prev) => {
        const m = opts.replace ? new Map<string, TreeNode>() : new Map(prev);
        for (const n of r.nodes) m.set(n.id, n);
        return m;
      });
      // unfold the chain from the top down to the opened folder
      const chain = new Set<string>();
      const byId = new Map(r.nodes.map((n) => [n.id, n]));
      for (let cur = byId.get(r.open); cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) chain.add(cur.id);
      setExpanded((prev) => (opts.replace ? chain : new Set([...prev, ...chain])));
      setError(null);
    } catch (e) {
      setError(e instanceof AdminApiError || e instanceof Error ? e.message : t("The folders could not be loaded."));
    }
  }, []);

  const toggle = useCallback(
    async (id: string) => {
      if (expanded.has(id)) {
        setExpanded((prev) => {
          const n = new Set(prev);
          n.delete(id);
          return n;
        });
        return;
      }
      const hasKidsLoaded = [...known.current.values()].some((n) => n.parentId === id);
      if (!hasKidsLoaded) await load(id);
      setExpanded((prev) => new Set(prev).add(id));
    },
    [expanded, load],
  );

  const childrenOf = useCallback(
    (id: string) => [...nodes.values()].filter((n) => n.parentId === id).sort((a, b) => a.name.localeCompare(b.name, "nl", { sensitivity: "base", numeric: true })),
    [nodes],
  );

  return { nodes, expanded, rootId, error, load, toggle, childrenOf };
}
