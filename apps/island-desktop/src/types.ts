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

export interface QueuedMessage {
  id: string;
  text: string;
  attachments: CapturedScreenshot[];
  createdAt: number;
}

export interface PromptQueueSnapshot {
  items: QueuedMessage[];
  paused: boolean;
  lastError: string | null;
}

export interface EnqueueOutcome {
  status: "sent" | "queued";
  conversationId: string | null;
  queueLength: number;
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
