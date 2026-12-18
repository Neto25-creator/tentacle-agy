import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { IslandState } from "../types";

const INITIAL_STATE: IslandState = {
  status: "idle",
  activityLabel: "Pronto",
  conversationId: null,
  title: "Antigravity",
  summary: "Pronto para receber tarefas. Clique ou pressione Ctrl+Shift+Space.",
  generatedFiles: [],
  startedAt: null,
  activeTool: null,
  updatedAt: Date.now(),
  connected: false,
};

export function useIslandState() {
  const [state, setState] = useState<IslandState>(INITIAL_STATE);

  useEffect(() => {
    let active = true;

    invoke<IslandState>("get_island_state")
      .then((initial) => {
        if (active && initial) setState(initial);
      })
      .catch(() => {});

    const unlistenPromise = listen<IslandState>("island-state-changed", (event) => {
      if (active && event.payload) {
        setState(event.payload);
      }
    });

    return () => {
      active = false;
      unlistenPromise.then((fn) => fn()).catch(() => {});
    };
  }, []);

  return state;
}
