import type { AgentVisualState } from "../types";

interface StatusIndicatorProps {
  status: AgentVisualState;
}

export function StatusIndicator({ status }: StatusIndicatorProps) {
  if (status === "running") {
    return (
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-sky-500 shadow-[0_0_8px_rgba(56,189,248,0.85)]" />
      </span>
    );
  }

  if (status === "waiting_user") {
    return (
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-80" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.9)]" />
      </span>
    );
  }

  if (status === "idle") {
    return (
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]" />
      </span>
    );
  }

  return (
    <span className="relative flex h-2.5 w-2.5 shrink-0">
      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-zinc-500" />
    </span>
  );
}
