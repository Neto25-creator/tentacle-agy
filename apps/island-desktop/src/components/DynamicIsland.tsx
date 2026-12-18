import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowUp, ArrowUpRight, Check, MessageSquare, ShieldCheck } from "lucide-react";
import { useIslandState } from "../hooks/useIslandState";
import { useElapsedTimer } from "../hooks/useElapsedTimer";
import { StatusIndicator } from "./StatusIndicator";
import { FileAttachmentChip } from "./FileAttachmentChip";
import { AntigravityMascot } from "./AntigravityMascot";
import type { ConversationOption } from "../types";

const COLLAPSED_WIDTH = 180;
const COLLAPSED_HEIGHT = 36;
const EXPANDED_WIDTH = 336;
const EXPANDED_BASE_HEIGHT = 232;
const EXPANDED_WITH_FILES_HEIGHT = 278;
const MASCOT_EXTRA_WIDTH = 54;

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN_OUT: [number, number, number, number] = [0.4, 0, 0.2, 1];

export function DynamicIsland() {
  const island = useIslandState();
  const elapsed = useElapsedTimer(island.startedAt, island.status === "running");

  const [expanded, setExpanded] = useState(false);
  const [promptText, setPromptText] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [inputFocused, setInputFocused] = useState(false);
  const [pluginInstalled, setPluginInstalled] = useState(true);
  const [dismissedSetup, setDismissedSetup] = useState(false);
  const [installingPlugin, setInstallingPlugin] = useState(false);
  const [chatPickerOpen, setChatPickerOpen] = useState(false);
  const [conversations, setConversations] = useState<ConversationOption[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const hoverOpenTimer = useRef<number | null>(null);
  const hoverCloseTimer = useRef<number | null>(null);

  // Verifica se o plugin de integração já está configurado no Antigravity do usuário
  useEffect(() => {
    invoke<boolean>("check_plugin_installed")
      .then((installed) => {
        setPluginInstalled(installed);
        if (!installed) {
          setExpanded(true);
        }
      })
      .catch(() => {});

    const unlistenPlugin = listen<boolean>("plugin-installed", () => {
      setPluginInstalled(true);
      setFeedback("Integração configurada com sucesso!");
      window.setTimeout(() => setFeedback(null), 3000);
    });

    return () => {
      unlistenPlugin.then((fn) => fn()).catch(() => {});
    };
  }, []);

  const clearTimers = () => {
    if (hoverOpenTimer.current) {
      window.clearTimeout(hoverOpenTimer.current);
      hoverOpenTimer.current = null;
    }
    if (hoverCloseTimer.current) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  };

  const hasFiles = (island.generatedFiles?.length ?? 0) > 0;
  const expandedHeight = hasFiles ? EXPANDED_WITH_FILES_HEIGHT : EXPANDED_BASE_HEIGHT;

  // Sincroniza hitbox (pílula + mascote ao lado direito) com a camada Win32
  useEffect(() => {
    invoke("set_ui_hitbox", {
      expanded,
      width: (expanded ? EXPANDED_WIDTH : COLLAPSED_WIDTH) + MASCOT_EXTRA_WIDTH,
      height: expanded ? expandedHeight : 44,
    }).catch(() => {});
  }, [expanded, expandedHeight]);

  const openAndFocus = useCallback(() => {
    clearTimers();
    setExpanded(true);
    invoke("focus_island").catch(() => {});
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 90);
  }, []);

  const collapse = useCallback(() => {
    clearTimers();
    setExpanded(false);
    setInputFocused(false);
    setChatPickerOpen(false);
    setFeedback(null);
  }, []);

  // Atalho global Ctrl+Shift+Space e auto-collapse quando Antigravity ganha foco
  useEffect(() => {
    const unlistenToggle = listen("toggle-expand", () => {
      setExpanded((prev) => {
        const next = !prev;
        if (next) {
          window.setTimeout(() => inputRef.current?.focus(), 100);
        } else {
          setInputFocused(false);
        }
        return next;
      });
    });

    const unlistenCollapse = listen("force-collapse", () => {
      collapse();
    });

    return () => {
      unlistenToggle.then((fn) => fn()).catch(() => {});
      unlistenCollapse.then((fn) => fn()).catch(() => {});
    };
  }, [collapse]);

  // Fechar com Esc ou perda de foco da janela
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && expanded) {
        collapse();
      }
    };
    const onBlur = () => {
      if (expanded) {
        collapse();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [expanded, collapse]);

  const handleMouseEnter = () => {
    clearTimers();
    if (!expanded) {
      hoverOpenTimer.current = window.setTimeout(() => {
        setExpanded(true);
      }, 180);
    }
  };

  const handleMouseLeave = () => {
    clearTimers();
    if (expanded && !inputFocused) {
      hoverCloseTimer.current = window.setTimeout(() => {
        setExpanded(false);
        setFeedback(null);
      }, 300);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 2) {
      e.preventDefault();
      clearTimers();
      invoke("start_right_drag").catch(() => {});
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = promptText.trim();
    if (!text || sending) return;

    setSending(true);
    setFeedback(null);
    try {
      await invoke("send_quick_prompt", { text });
      setPromptText("");
      setFeedback("Tarefa enviada ao Antigravity");
      window.setTimeout(() => setFeedback(null), 2500);
    } catch (err) {
      setFeedback(typeof err === "string" ? err : "Não foi possível enviar.");
    } finally {
      setSending(false);
    }
  };

  const handleOpenAntigravity = async () => {
    try {
      const focused = await invoke<boolean>("open_antigravity");
      if (!focused) {
        setFeedback("Janela do Antigravity não encontrada.");
      } else {
        collapse();
      }
    } catch {
      setFeedback("Erro ao focar o Antigravity.");
    }
  };

  const handleToggleChatPicker = async () => {
    const next = !chatPickerOpen;
    setChatPickerOpen(next);
    if (next) {
      try {
        const list = await invoke<ConversationOption[]>("list_conversations");
        setConversations(list);
      } catch {
        setConversations([]);
      }
    }
  };

  const handleSelectChat = async (id: string | null) => {
    setSelectedChatId(id);
    setChatPickerOpen(false);
    try {
      await invoke("select_conversation", { conversationId: id });
    } catch {
      setFeedback("Não foi possível trocar de conversa.");
    }
  };

  const handleOpenFile = async (path: string) => {
    try {
      await invoke("open_file", { path });
    } catch (err) {
      setFeedback(typeof err === "string" ? err : "Não foi possível abrir o arquivo.");
    }
  };

  const handleInstallPlugin = async () => {
    setInstallingPlugin(true);
    setFeedback(null);
    try {
      await invoke("install_antigravity_plugin");
      setPluginInstalled(true);
      setFeedback("Integrado ao Antigravity com sucesso!");
      window.setTimeout(() => setFeedback(null), 3000);
    } catch (err) {
      setFeedback(typeof err === "string" ? err : "Erro ao configurar integração.");
    } finally {
      setInstallingPlugin(false);
    }
  };

  const pillLabel =
    island.status === "running"
      ? island.activityLabel || "Pensando"
      : island.status === "waiting_user"
        ? "Aguardando você"
        : "Pronto";

  const canSend = !sending && promptText.trim().length > 0;

  return (
    <div
      className="w-full h-full flex items-start justify-center pt-[6px] pointer-events-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex items-start gap-3 pointer-events-none">
        <motion.div
        initial={false}
        animate={{
          width: expanded ? EXPANDED_WIDTH : COLLAPSED_WIDTH,
          height: expanded ? expandedHeight : COLLAPSED_HEIGHT,
          borderRadius: expanded ? 22 : 18,
        }}
        transition={
          expanded
            ? {
                width: { duration: 0.24, delay: 0, ease: EASE_OUT },
                height: { duration: 0.26, delay: 0.16, ease: EASE_OUT },
                borderRadius: { duration: 0.24, delay: 0.12, ease: EASE_OUT },
              }
            : {
                height: { duration: 0.22, delay: 0, ease: EASE_IN_OUT },
                width: { duration: 0.22, delay: 0.15, ease: EASE_IN_OUT },
                borderRadius: { duration: 0.2, delay: 0.1, ease: EASE_IN_OUT },
              }
        }
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onMouseDown={handleMouseDown}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (e.button === 0 && !expanded) openAndFocus();
        }}
        className={`island-surface ${expanded ? "is-expanded" : ""} pointer-events-auto overflow-hidden cursor-pointer select-none`}
      >
        <AnimatePresence mode="wait" initial={false}>
          {!expanded ? (
            <motion.div
              key="pill"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.16, delay: 0.2 } }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              className="h-[36px] px-4 flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <StatusIndicator status={island.status} />
                <span className="text-[12.5px] font-medium tracking-tight agy-text truncate">
                  {pillLabel}
                </span>
              </div>

              {island.status === "running" ? (
                <span className="text-[11.5px] font-medium agy-text-muted tabular-nums shrink-0">
                  {elapsed}
                </span>
              ) : (
                <span className="text-[10.5px] agy-text-subtle font-medium tracking-wide shrink-0">
                  AGY
                </span>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="card"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.18, delay: 0.22 } }}
              exit={{ opacity: 0, transition: { duration: 0.09 } }}
              className="p-3.5 h-full flex flex-col justify-between gap-2.5 cursor-default"
            >
              {/* Cabeçalho estilo Antigravity */}
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <StatusIndicator status={island.status} />
                  <h1 className="text-[13px] font-medium agy-text truncate">
                    {island.title}
                  </h1>
                  {island.status === "running" && (
                    <span className="text-[11px] font-medium agy-badge px-2 py-0.5 rounded-full tabular-nums shrink-0">
                      {pillLabel} · {elapsed}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleChatPicker}
                    title="Selecionar conversa do Antigravity"
                    className={`h-6 w-6 rounded-lg flex items-center justify-center transition-colors ${
                      chatPickerOpen
                        ? "bg-[#2F71E3] text-white"
                        : "agy-btn agy-text-muted hover:agy-text"
                    }`}
                  >
                    <MessageSquare className="w-3 h-3" />
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenAntigravity}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11.5px] font-medium agy-btn"
                  >
                    <span>Abrir</span>
                    <ArrowUpRight className="w-3.5 h-3.5 agy-text-muted" />
                  </button>
                </div>
              </div>

              {chatPickerOpen ? (
                <div className="agy-panel rounded-2xl p-2 flex flex-col gap-1 max-h-[146px] overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => handleSelectChat(null)}
                    className="w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left hover:bg-white/5 transition-colors"
                  >
                    <span className="text-[12px] font-medium agy-text truncate">
                      Automático (mais recente)
                    </span>
                    {selectedChatId === null && (
                      <Check className="w-3.5 h-3.5 text-[#2F71E3] shrink-0" />
                    )}
                  </button>

                  {conversations.map((conv) => {
                    const isSelected = selectedChatId === conv.id;
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => handleSelectChat(conv.id)}
                        className="w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left hover:bg-white/5 transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-2 w-2 rounded-full shrink-0 ${
                              conv.isRunning ? "bg-sky-400 animate-pulse" : "bg-emerald-400/70"
                            }`}
                          />
                          <span className="text-[12px] agy-text-secondary truncate">
                            {conv.title}
                          </span>
                        </div>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[#2F71E3] shrink-0" />
                        )}
                      </button>
                    );
                  })}

                  {conversations.length === 0 && (
                    <span className="text-[11.5px] agy-text-subtle px-2.5 py-2">
                      Nenhuma conversa encontrada.
                    </span>
                  )}
                </div>
              ) : !pluginInstalled && !dismissedSetup ? (
                <div className="agy-panel rounded-2xl p-3.5 flex flex-col gap-2.5">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-[#2F71E3] shrink-0 mt-0.5" />
                    <div className="flex flex-col gap-1">
                      <span className="text-[12.5px] font-medium agy-text">
                        Conectar ao seu Antigravity?
                      </span>
                      <p className="text-[11.5px] leading-relaxed agy-text-muted">
                        Permita instalar o plugin local de integração para acompanhar suas tarefas em tempo real. Nenhum dado sai do seu PC.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setDismissedSetup(true)}
                      className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium agy-btn"
                    >
                      Agora não
                    </button>
                    <button
                      type="button"
                      disabled={installingPlugin}
                      onClick={handleInstallPlugin}
                      className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-[#2F71E3] hover:bg-[#2560c7] text-white transition-colors disabled:opacity-50"
                    >
                      {installingPlugin ? "Configurando..." : "Permitir e configurar"}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Resumo curto (2-3 linhas) + arquivos gerados clicáveis */}
                  <div className="agy-panel rounded-2xl px-3.5 py-2.5 flex flex-col gap-2">
                    <p className="text-[12.5px] leading-relaxed agy-text-secondary line-clamp-3">
                      {island.summary || "Nenhuma atualização recente."}
                    </p>
                    {hasFiles && (
                      <div className="flex flex-col gap-1.5 pt-0.5">
                        {island.generatedFiles.slice(0, 2).map((file) => (
                          <FileAttachmentChip
                            key={file.path}
                            file={file}
                            onOpen={handleOpenFile}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Composer estilo Antigravity com botão azul #2F71E3 */}
                  <form
                    onSubmit={handleSend}
                    className="agy-composer rounded-2xl pl-3.5 pr-1.5 py-1.5 flex items-center gap-2"
                  >
                    <input
                      ref={inputRef}
                      type="text"
                      value={promptText}
                      onChange={(e) => setPromptText(e.target.value)}
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => setInputFocused(false)}
                      placeholder="Peça algo ao Antigravity..."
                      className="flex-1 bg-transparent text-[12.5px] agy-text placeholder:text-zinc-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!canSend}
                      className={`h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-white transition-all ${
                        canSend
                          ? "bg-[#2F71E3] hover:bg-[#2560c7] cursor-pointer"
                          : "bg-[#2F71E3]/40 opacity-65 cursor-not-allowed"
                      }`}
                      title="Enviar (Enter)"
                    >
                      <ArrowUp className="w-4 h-4 stroke-[2.25]" />
                    </button>
                  </form>
                </>
              )}

              {/* Rodapé limpo */}
              <div className="flex items-center justify-between text-[10.5px] agy-text-subtle px-0.5">
                <span className="truncate">
                  {feedback
                    ? feedback
                    : island.connected
                      ? "Conectado · Botão direito para mover"
                      : "Botão direito para mover · Ctrl+Shift+Space"}
                </span>
                <span className="shrink-0 opacity-75">Ctrl+Shift+Space</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        </motion.div>

        {/* Mascote animado do Antigravity alinhado ao lado direito da pílula */}
        <div className="pt-[0px] pointer-events-none">
          <AntigravityMascot onRightMouseDown={handleMouseDown} />
        </div>
      </div>
    </div>
  );
}
