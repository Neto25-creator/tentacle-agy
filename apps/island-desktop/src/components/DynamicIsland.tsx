import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  ArrowUp,
  ArrowUpRight,
  Check,
  Image as ImageIcon,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useIslandState } from "../hooks/useIslandState";
import { useElapsedTimer } from "../hooks/useElapsedTimer";
import { StatusIndicator } from "./StatusIndicator";
import { FileAttachmentChip } from "./FileAttachmentChip";
import { AntigravityMascot, type PillLevitationFrame } from "./AntigravityMascot";
import { PillGripTentacles, PillLevitationAura } from "./MascotParticles";
import {
  ScreenshotCaptureOverlay,
  createBrowserPreviewScreenshot,
  type FlyingScreenshot,
} from "./ScreenshotCaptureOverlay";
import {
  StartupIntroOverlay,
  type IntroPillTransform,
} from "./StartupIntroOverlay";
import type { CapturedScreenshot, ConversationOption } from "../types";

const COLLAPSED_WIDTH = 180;
const COLLAPSED_HEIGHT = 36;
const EXPANDED_WIDTH = 336;
const EXPANDED_BASE_HEIGHT = 232;
const EXPANDED_WITH_FILES_HEIGHT = 278;
const MASCOT_EXTRA_WIDTH = 62;

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN_OUT: [number, number, number, number] = [0.4, 0, 0.2, 1];
const IS_MAC =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
const DRAG_THRESHOLD_PX = 5;

export function DynamicIsland() {
  const island = useIslandState();
  const elapsed = useElapsedTimer(island.startedAt, island.status === "running");

  const [expanded, setExpanded] = useState(false);
  const [promptText, setPromptText] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [inputFocused, setInputFocused] = useState(false);
  const [antigravityInstalled, setAntigravityInstalled] = useState(true);
  const [checkingAntigravity, setCheckingAntigravity] = useState(false);
  const [pluginInstalled, setPluginInstalled] = useState(true);
  const [dismissedSetup, setDismissedSetup] = useState(false);
  const [installingPlugin, setInstallingPlugin] = useState(false);
  const [chatPickerOpen, setChatPickerOpen] = useState(false);
  const [conversations, setConversations] = useState<ConversationOption[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [mascotFocusTarget, setMascotFocusTarget] = useState<{ x: number; y: number } | null>(null);
  const [typingPulse, setTypingPulse] = useState(0);
  const [grippingPill, setGrippingPill] = useState<{ active: boolean; x: number }>({
    active: false,
    x: 0,
  });
  const [pillLevitating, setPillLevitating] = useState(false);
  const [attachedScreenshots, setAttachedScreenshots] = useState<CapturedScreenshot[]>([]);
  const [capturingScreen, setCapturingScreen] = useState(false);
  const [needsScreenPermission, setNeedsScreenPermission] = useState(false);
  const [checkingScreenPermission, setCheckingScreenPermission] = useState(false);
  const [hidingForCapture, setHidingForCapture] = useState(false);
  const [cameraBtnHovered, setCameraBtnHovered] = useState(false);
  const [cameraSnapKey, setCameraSnapKey] = useState(0);
  const [flashKey, setFlashKey] = useState(0);
  const [flyingShot, setFlyingShot] = useState<FlyingScreenshot | null>(null);
  const [introStage, setIntroStage] = useState<"measuring" | "running" | "done">("measuring");
  const [mascotVisible, setMascotVisible] = useState(false);
  const [pillHomeRect, setPillHomeRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const pillLevitateControls = useAnimationControls();
  const pillLevitatingRef = useRef(false);
  const introRunningRef = useRef(true);
  const pillSlotRef = useRef<HTMLDivElement | null>(null);
  const pendingShotRef = useRef<CapturedScreenshot | null>(null);
  const composerRef = useRef<HTMLFormElement | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const hoverOpenTimer = useRef<number | null>(null);
  const hoverCloseTimer = useRef<number | null>(null);
  const didDragRef = useRef(false);
  const pointerDownRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  // Mede a posição original da pílula na abertura e inicia a animação de entrada com o tentáculo
  useLayoutEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      introRunningRef.current = false;
      setMascotVisible(true);
      setIntroStage("done");
      return;
    }

    const slot = pillSlotRef.current;
    if (!slot) {
      introRunningRef.current = false;
      setMascotVisible(true);
      setIntroStage("done");
      return;
    }

    const rect = slot.getBoundingClientRect();
    pillLevitateControls.set({
      x: -(rect.left + rect.width + 46),
      y: 0,
      rotate: -7,
      scaleX: 1,
      scaleY: 1,
    });
    setPillHomeRect({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    });
    introRunningRef.current = true;
    setIntroStage("running");
  }, [pillLevitateControls]);

  const handleIntroPillTransform = useCallback(
    (t: IntroPillTransform) => {
      pillLevitateControls.set({
        x: t.x,
        y: t.y,
        rotate: t.rotate,
        scaleX: t.scaleX,
        scaleY: t.scaleY,
      });
    },
    [pillLevitateControls],
  );

  const handleIntroRevealMascot = useCallback(() => {
    setMascotVisible(true);
  }, []);

  // Verifica se o Antigravity e o plugin de integração estão instalados no computador do usuário
  const verifyAntigravityInstalled = useCallback(async (expandIfMissing: boolean) => {
    setCheckingAntigravity(true);
    try {
      const agyFound = await invoke<boolean>("check_antigravity_installed");
      setAntigravityInstalled(agyFound);
      if (!agyFound) {
        if (expandIfMissing && !introRunningRef.current) {
          setExpanded(true);
        }
        return false;
      }
      const installed = await invoke<boolean>("check_plugin_installed");
      setPluginInstalled(installed);
      if (!installed && expandIfMissing && !introRunningRef.current) {
        setExpanded(true);
      }
      return true;
    } catch {
      return true;
    } finally {
      setCheckingAntigravity(false);
    }
  }, []);

  const handleIntroComplete = useCallback(() => {
    introRunningRef.current = false;
    pillLevitateControls.set({ x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 });
    setIntroStage("done");
    setMascotVisible(true);
    void verifyAntigravityInstalled(true);
  }, [pillLevitateControls, verifyAntigravityInstalled]);

  useEffect(() => {
    void verifyAntigravityInstalled(false);

    const unlistenPlugin = listen<boolean>("plugin-installed", () => {
      setPluginInstalled(true);
      setFeedback("Integração configurada com sucesso!");
      window.setTimeout(() => setFeedback(null), 3000);
    });

    return () => {
      unlistenPlugin.then((fn) => fn()).catch(() => {});
    };
  }, [verifyAntigravityInstalled]);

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
  const hasAttachments = attachedScreenshots.length > 0;
  const expandedHeight =
    (hasFiles && !needsScreenPermission
      ? EXPANDED_WITH_FILES_HEIGHT
      : EXPANDED_BASE_HEIGHT) + (hasAttachments ? 46 : 0);

  // Sincroniza hitbox (mascote ao lado esquerdo + pílula) com a camada Win32
  useEffect(() => {
    invoke("set_ui_hitbox", {
      expanded,
      width: (expanded ? EXPANDED_WIDTH : COLLAPSED_WIDTH) + (expanded ? MASCOT_EXTRA_WIDTH + 22 : MASCOT_EXTRA_WIDTH),
      height: expanded ? expandedHeight + 36 : 78,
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

  const handleGrippingChange = useCallback((active: boolean, x: number) => {
    setGrippingPill({ active, x });
  }, []);

  const handlePillLevitate = useCallback(
    (frame: PillLevitationFrame) => {
      if (frame.phase === "levitating") {
        if (!pillLevitatingRef.current) {
          pillLevitatingRef.current = true;
          setPillLevitating(true);
        }
        pillLevitateControls.set({
          x: frame.x,
          y: frame.y,
          rotate: frame.rotate,
          scaleX: 1,
          scaleY: 1,
        });
      } else if (frame.phase === "dropping") {
        pillLevitatingRef.current = false;
        setPillLevitating(false);
        void pillLevitateControls.start({
          x: [frame.x, frame.x * 0.32, 0, 0, 0],
          y: [frame.y, 0, -5.5, 0, 0],
          rotate: [frame.rotate, -frame.rotate * 0.22, 0.8, 0, 0],
          scaleX: [1, 1.045, 0.985, 1.01, 1],
          scaleY: [1, 0.92, 1.03, 0.99, 1],
          transition: {
            duration: 0.56,
            times: [0, 0.42, 0.68, 0.86, 1],
            ease: [[0.55, 0.055, 0.675, 0.19], "easeOut", "easeIn", "easeOut"],
          },
        });
      } else {
        if (pillLevitatingRef.current) {
          pillLevitatingRef.current = false;
          setPillLevitating(false);
        }
      }
    },
    [pillLevitateControls],
  );

  const collapse = useCallback(() => {
    clearTimers();
    setExpanded(false);
    setInputFocused(false);
    setChatPickerOpen(false);
    setCameraBtnHovered(false);
    setMascotFocusTarget(null);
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

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const handleMouseEnter = () => {
    clearTimers();
    if (!expanded && !pillLevitatingRef.current && !introRunningRef.current) {
      hoverOpenTimer.current = window.setTimeout(() => {
        if (!pointerDownRef.current) {
          setExpanded(true);
        }
      }, 180);
    }
  };

  const handleMouseLeave = () => {
    clearTimers();
    if (expanded && !inputFocused && !capturingScreen) {
      hoverCloseTimer.current = window.setTimeout(() => {
        setExpanded(false);
        setCameraBtnHovered(false);
        setMascotFocusTarget(null);
        setFeedback(null);
      }, 300);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!IS_MAC && e.button === 2 && !e.defaultPrevented) {
      e.preventDefault();
      clearTimers();
      invoke("start_right_drag").catch(() => {});
    }
  };

  const handlePointerDragStart = (e: React.MouseEvent) => {
    if (!IS_MAC) {
      if (e.button === 2) {
        e.preventDefault();
        clearTimers();
        invoke("start_right_drag").catch(() => {});
      }
      return;
    }

    if (e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, textarea, select, a, [role='button']")) {
      return;
    }

    dragCleanupRef.current?.();
    didDragRef.current = false;
    pointerDownRef.current = true;

    const startX = e.clientX;
    const startY = e.clientY;

    const cleanup = () => {
      pointerDownRef.current = false;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("blur", onBlurCleanup);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };

    const onMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        didDragRef.current = true;
        cleanup();
        clearTimers();
        invoke("start_window_drag").catch(() => {});
      }
    };

    const onMouseUp = () => {
      cleanup();
    };

    const onBlurCleanup = () => {
      cleanup();
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("blur", onBlurCleanup);
  };

  const handleFlyingComplete = useCallback((id: string) => {
    const shot = pendingShotRef.current;
    if (shot && (shot.id === id || !shot.id)) {
      setAttachedScreenshots((prev) => [...prev.slice(-2), { ...shot, id }]);
      pendingShotRef.current = null;
      setFeedback("Captura de tela anexada ao chat");
      window.setTimeout(() => setFeedback(null), 2600);
    }
    setFlyingShot(null);
    setCapturingScreen(false);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
  }, []);

  const handleCaptureScreenshot = async (skipPermissionCheck = false) => {
    if (capturingScreen) return;

    clearTimers();
    setCapturingScreen(true);
    setFeedback(null);
    setExpanded(true);

    const isTauriEnv =
      typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

    if (isTauriEnv && IS_MAC && !skipPermissionCheck) {
      try {
        const hasPermission = await invoke<boolean>("check_screen_recording_permission");
        if (!hasPermission) {
          invoke("request_screen_recording_permission").catch(() => {});
          setNeedsScreenPermission(true);
          setCapturingScreen(false);
          return;
        }
        setNeedsScreenPermission(false);
      } catch {
        // Segue a captura normalmente caso o comando não esteja disponível
      }
    }

    // 1. Mascote aperta o obturador e dispara o flash saindo da câmera fotográfica
    setCameraSnapKey((k) => k + 1);
    await new Promise((r) => window.setTimeout(r, 95));

    let shot: CapturedScreenshot;
    if (isTauriEnv) {
      // No app nativo, o Rust oculta e restaura a janela instantaneamente sem zerar a opacidade do React
      try {
        const nativeShot = await invoke<CapturedScreenshot>("capture_screen");
        shot = { ...nativeShot, id: `shot-${Date.now()}` };
      } catch {
        shot = createBrowserPreviewScreenshot();
      }
    } else {
      // No preview web, simula brevemente o ocultamento da pílula
      setHidingForCapture(true);
      await new Promise((r) => window.setTimeout(r, 75));
      shot = createBrowserPreviewScreenshot();
      setHidingForCapture(false);
    }

    // 2. Dispara a piscada fotográfica sincronizada com a imagem já pronta (~20 KB)
    setFlashKey((k) => k + 1);

    // 3. Lança a foto capturada voando em arco até o input de mensagem
    await new Promise((r) => window.setTimeout(r, 120));
    const rect = composerRef.current?.getBoundingClientRect();
    const targetX = rect ? rect.left + 44 : window.innerWidth / 2;
    const targetY = rect ? rect.top + rect.height / 2 : 210;
    const shotId = shot.id || `shot-${Date.now()}`;
    pendingShotRef.current = { ...shot, id: shotId };
    setFlyingShot({
      id: shotId,
      dataUrl: shot.dataUrl,
      targetX,
      targetY,
    });
  };

  const handleOpenScreenSettings = () => {
    invoke("open_screen_recording_settings").catch(() => {});
  };

  const handleRetryScreenPermission = async () => {
    if (checkingScreenPermission || capturingScreen) return;

    const isTauriEnv =
      typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

    if (isTauriEnv && IS_MAC) {
      setCheckingScreenPermission(true);
      try {
        const hasPermission = await invoke<boolean>("check_screen_recording_permission");
        if (!hasPermission) {
          setFeedback("Permissão ainda pendente nos Ajustes.");
          window.setTimeout(() => setFeedback(null), 3000);
          return;
        }
      } catch {
        // Caso a checagem falhe, prossegue para tentar capturar
      } finally {
        setCheckingScreenPermission(false);
      }
    }

    setNeedsScreenPermission(false);
    void handleCaptureScreenshot(true);
  };

  const handleRemoveScreenshot = (id: string) => {
    setAttachedScreenshots((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = promptText.trim();
    if ((!text && attachedScreenshots.length === 0) || sending) return;

    setSending(true);
    setFeedback(null);
    try {
      await invoke("send_quick_prompt", {
        text,
        attachments: attachedScreenshots.map((s) => s.path),
      });
      setPromptText("");
      setAttachedScreenshots([]);
      setFeedback(
        attachedScreenshots.length > 0
          ? "Mensagem com captura enviada ao Antigravity"
          : "Tarefa enviada ao Antigravity",
      );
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

  const trackInputCursor = (text: string, caretPos?: number | null) => {
    const pos = typeof caretPos === "number" ? caretPos : text.length;
    const progress = Math.min(1, pos / 26);
    setMascotFocusTarget({
      x: 0.42 + progress * 0.58,
      y: 0.82,
    });
  };

  const trackMenuItem = (index: number, total: number) => {
    const ratio = total <= 1 ? 0.25 : index / (total - 1);
    setMascotFocusTarget({
      x: 0.78,
      y: -0.1 + ratio * 0.68,
    });
  };

  const handleToggleChatPicker = async () => {
    const next = !chatPickerOpen;
    setChatPickerOpen(next);
    if (next) {
      setMascotFocusTarget({ x: 0.78, y: 0.15 });
      try {
        const list = await invoke<ConversationOption[]>("list_conversations");
        setConversations(list);
      } catch {
        setConversations([]);
      }
    } else if (!inputFocused) {
      setMascotFocusTarget(null);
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

  const pillLabel = !antigravityInstalled
    ? "Instale o Antigravity"
    : island.status === "running"
      ? island.activityLabel || "Pensando"
      : island.status === "waiting_user"
        ? "Aguardando você"
        : "Pronto";

  const canSend =
    !sending && (promptText.trim().length > 0 || attachedScreenshots.length > 0);
  const dragHint = IS_MAC
    ? "Arraste para mover (3 dedos)"
    : "Botão direito para mover";

  return (
    <div
      className="w-full h-full flex items-start justify-center pt-[40px] pointer-events-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <ScreenshotCaptureOverlay
        flashKey={flashKey}
        flyingShot={flyingShot}
        onFlyingComplete={handleFlyingComplete}
      />

      <StartupIntroOverlay
        active={introStage === "running"}
        pillHomeRect={pillHomeRect}
        onPillTransform={handleIntroPillTransform}
        onRevealMascot={handleIntroRevealMascot}
        onComplete={handleIntroComplete}
      />

      <div
        className={`relative flex items-start gap-3 pointer-events-none transition-opacity duration-75 ${
          hidingForCapture ? "opacity-0" : "opacity-100"
        }`}
      >
        {/* Mascote animado do Antigravity (só surge ao final da animação de abertura do tentáculo) */}
        <motion.div
          initial={false}
          animate={
            mascotVisible
              ? { opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }
              : { opacity: 0, x: -56, y: 14, scale: 0.35, rotate: -18 }
          }
          transition={{
            type: "spring",
            stiffness: 250,
            damping: 19,
            opacity: { duration: 0.28, ease: "easeOut" },
          }}
          className={mascotVisible ? "pointer-events-none" : "pointer-events-none"}
        >
          <AntigravityMascot
            onRightMouseDown={handleMouseDown}
            pillWidth={expanded ? EXPANDED_WIDTH : COLLAPSED_WIDTH}
            isPillExpanded={expanded}
            focusTarget={mascotFocusTarget}
            typingPulse={typingPulse}
            cameraReady={cameraBtnHovered || capturingScreen}
            cameraSnapKey={cameraSnapKey}
            onGrippingChange={handleGrippingChange}
            onPillLevitate={handlePillLevitate}
            status={island.status}
            activityLabel={island.activityLabel}
          />
        </motion.div>

        {/* Dois tentáculos "segurando" a borda superior direita da pílula (camada z-20 na frente da pílula) */}
        <PillGripTentacles active={grippingPill.active} x={grippingPill.x} />

        {/* Slot fixo de referência para medir a posição inicial da pílula na abertura */}
        <div ref={pillSlotRef} className="relative z-10 pointer-events-none">
          {/* Wrapper de levitação Antigravity e transporte inicial da pílula */}
          <motion.div
            animate={pillLevitateControls}
            style={{
              transformOrigin: "center center",
              opacity: introStage === "measuring" ? 0 : 1,
            }}
            className="relative pointer-events-none"
          >
            <PillLevitationAura active={pillLevitating} />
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
          if (didDragRef.current) {
            didDragRef.current = false;
            return;
          }
          if (e.button === 0 && !expanded && !introRunningRef.current) openAndFocus();
        }}
        className={`island-surface relative z-10 ${expanded ? "is-expanded" : ""} pointer-events-auto overflow-hidden cursor-pointer select-none`}
      >
        <AnimatePresence mode="wait" initial={false}>
          {!expanded ? (
            <motion.div
              key="pill"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.16, delay: 0.2 } }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              onMouseDown={handlePointerDragStart}
              className="h-[36px] px-4 flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <StatusIndicator status={!antigravityInstalled ? "waiting_user" : island.status} />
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
              <div
                onMouseDown={handlePointerDragStart}
                className={`flex items-center justify-between gap-2 px-0.5 ${
                  IS_MAC ? "cursor-grab active:cursor-grabbing" : ""
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <StatusIndicator status={!antigravityInstalled ? "waiting_user" : island.status} />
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
                    onMouseEnter={() => setMascotFocusTarget({ x: 0.86, y: -0.32 })}
                    onMouseLeave={() => {
                      if (!inputFocused && !chatPickerOpen) setMascotFocusTarget(null);
                    }}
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
                    onMouseEnter={() => setMascotFocusTarget({ x: 0.96, y: -0.32 })}
                    onMouseLeave={() => {
                      if (!inputFocused && !chatPickerOpen) setMascotFocusTarget(null);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11.5px] font-medium agy-btn"
                  >
                    <span>Abrir</span>
                    <ArrowUpRight className="w-3.5 h-3.5 agy-text-muted" />
                  </button>
                </div>
              </div>

              {!antigravityInstalled ? (
                <div className="agy-panel rounded-2xl p-3.5 flex flex-col gap-2.5">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="flex flex-col gap-1">
                      <span className="text-[12.5px] font-medium agy-text">
                        Antigravity não encontrado
                      </span>
                      <p className="text-[11.5px] leading-relaxed agy-text-muted">
                        O Antigravity deve estar instalado neste computador para o Tentacle sincronizar suas conversas e tarefas em tempo real.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={checkingAntigravity}
                      onClick={() => void verifyAntigravityInstalled(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-[#2F71E3] hover:bg-[#2560c7] text-white transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${checkingAntigravity ? "animate-spin" : ""}`} />
                      <span>{checkingAntigravity ? "Verificando..." : "Verificar novamente"}</span>
                    </button>
                  </div>
                </div>
              ) : chatPickerOpen ? (
                <div
                  className="agy-panel rounded-2xl p-2 flex flex-col gap-1 max-h-[146px] overflow-y-auto"
                  onMouseLeave={() => setMascotFocusTarget({ x: 0.78, y: 0.15 })}
                >
                  <button
                    type="button"
                    onClick={() => {
                      trackMenuItem(0, conversations.length + 1);
                      void handleSelectChat(null);
                    }}
                    onMouseEnter={() => trackMenuItem(0, conversations.length + 1)}
                    onFocus={() => trackMenuItem(0, conversations.length + 1)}
                    className="w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left hover:bg-white/5 transition-colors"
                  >
                    <span className="text-[12px] font-medium agy-text truncate">
                      Automático (mais recente)
                    </span>
                    {selectedChatId === null && (
                      <Check className="w-3.5 h-3.5 text-[#2F71E3] shrink-0" />
                    )}
                  </button>

                  {conversations.map((conv, idx) => {
                    const isSelected = selectedChatId === conv.id;
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => {
                          trackMenuItem(idx + 1, conversations.length + 1);
                          void handleSelectChat(conv.id);
                        }}
                        onMouseEnter={() => trackMenuItem(idx + 1, conversations.length + 1)}
                        onFocus={() => trackMenuItem(idx + 1, conversations.length + 1)}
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
                  {/* Aviso inline de permissão de Gravação de Tela no macOS ou resumo curto + arquivos */}
                  {needsScreenPermission ? (
                    <div className="agy-panel rounded-2xl px-3 py-2.5 flex flex-col gap-2 border border-amber-400/20">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <p className="text-[11.5px] leading-snug agy-text-secondary">
                            Permita &apos;Gravação de Tela&apos; para o Tentacle capturar outras janelas.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setNeedsScreenPermission(false)}
                          title="Fechar aviso"
                          aria-label="Fechar aviso"
                          className="h-5 w-5 shrink-0 rounded-md flex items-center justify-center agy-text-subtle hover:agy-text transition-colors"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={handleOpenScreenSettings}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-medium agy-btn cursor-pointer"
                        >
                          Abrir Ajustes
                        </button>
                        <button
                          type="button"
                          disabled={checkingScreenPermission}
                          onClick={() => void handleRetryScreenPermission()}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#2F71E3] hover:bg-[#2560c7] text-white transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {checkingScreenPermission ? "Verificando..." : "Já permiti"}
                        </button>
                      </div>
                    </div>
                  ) : (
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
                  )}

                  {/* Composer estilo Antigravity com captura de tela à esquerda e botão azul #2F71E3 */}
                  <form
                    ref={composerRef}
                    onSubmit={handleSend}
                    className="agy-composer rounded-2xl px-1.5 py-1.5 flex flex-col gap-1.5"
                  >
                    <AnimatePresence initial={false}>
                      {attachedScreenshots.length > 0 && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: EASE_OUT }}
                          className="flex items-center gap-1.5 px-1 pt-0.5 overflow-x-auto"
                        >
                          {attachedScreenshots.map((shot) => (
                            <motion.div
                              key={shot.id ?? shot.path}
                              initial={{ scale: 0.72, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.72, opacity: 0 }}
                              transition={{ type: "spring", stiffness: 380, damping: 22 }}
                              className="relative group h-8 w-12 shrink-0 rounded-lg overflow-hidden border border-white/15 bg-black/40"
                            >
                              <img
                                src={shot.dataUrl}
                                alt={shot.name}
                                className="h-full w-full object-cover"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveScreenshot(shot.id ?? shot.path)}
                                title="Remover captura"
                                aria-label="Remover captura"
                                className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full bg-black/80 text-white flex items-center justify-center opacity-85 hover:opacity-100 transition-opacity"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </motion.div>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="flex items-center gap-2">
                      {/* Ícone redondo de imagem à esquerda do input para capturar a tela */}
                      <button
                        type="button"
                        disabled={capturingScreen}
                        onClick={() => void handleCaptureScreenshot()}
                        onMouseEnter={() => {
                          setCameraBtnHovered(true);
                          setMascotFocusTarget({ x: 0.15, y: 0.25 });
                        }}
                        onMouseLeave={() => {
                          setCameraBtnHovered(false);
                          if (!inputFocused && !chatPickerOpen) setMascotFocusTarget(null);
                        }}
                        title="Capturar tela atual (ignora a pílula)"
                        aria-label="Capturar tela atual"
                        className={`h-7 w-7 shrink-0 rounded-full flex items-center justify-center agy-btn transition-all ${
                          capturingScreen
                            ? "opacity-50 cursor-wait scale-95"
                            : "cursor-pointer hover:scale-105"
                        }`}
                      >
                        <ImageIcon className="w-3.5 h-3.5 agy-text-secondary" />
                      </button>

                      <input
                        ref={inputRef}
                        type="text"
                        value={promptText}
                        onChange={(e) => {
                          setPromptText(e.target.value);
                          trackInputCursor(e.target.value, e.target.selectionStart);
                          setTypingPulse((n) => n + 1);
                        }}
                        onKeyUp={(e) =>
                          trackInputCursor(
                            e.currentTarget.value,
                            e.currentTarget.selectionStart,
                          )
                        }
                        onFocus={(e) => {
                          setInputFocused(true);
                          trackInputCursor(e.target.value, e.target.selectionStart);
                        }}
                        onBlur={() => {
                          setInputFocused(false);
                          if (!chatPickerOpen) setMascotFocusTarget(null);
                        }}
                        placeholder="Peça algo ao Antigravity..."
                        className="flex-1 min-w-0 bg-transparent text-[12.5px] agy-text placeholder:text-zinc-500 focus:outline-none"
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
                    </div>
                  </form>
                </>
              )}

              {/* Rodapé limpo */}
              <div className="flex items-center justify-between gap-2 text-[10.5px] agy-text-subtle px-0.5">
                <span className="truncate">
                  {feedback
                    ? feedback
                    : island.connected
                      ? `Conectado · ${dragHint}`
                      : `${dragHint} · Ctrl+Shift+Space`}
                </span>
                <span className="shrink-0 opacity-75">Ctrl+Shift+Space</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
            </motion.div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
