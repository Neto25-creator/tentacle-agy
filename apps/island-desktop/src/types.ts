export type AgentVisualState = "idle" | "running" | "waiting_user" | "offline";

export interface GeneratedFile {
  name: string;
  path: string;
  extension: string;
}

export interface CapturedScreenshot {
  id?: string;
  path: string;
  name: string;
  dataUrl: string;
}

export interface ConversationOption {
  id: string;
  title: string;
  isRunning: boolean;
  updatedAt: number;
}

export interface IslandState {
  status: AgentVisualState;
  activityLabel: string;
  conversationId: string | null;
  title: string;
  summary: string;
  generatedFiles: GeneratedFile[];
  startedAt: number | null;
  activeTool?: string | null;
  updatedAt: number;
  connected: boolean;
}
