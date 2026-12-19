import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls } from "framer-motion";
import { listen } from "@tauri-apps/api/event";
import type { AgentVisualState } from "../types";
import { MascotParticles, type ClickAnimation } from "./MascotParticles";

const CLICK_POOL: ClickAnimation[] = [
  "hide_peek",
  "ink_puff",
  "camouflage",
  "blow_bubbles",
  "levitate_pill",
];

const PASSIVE_POOL: ClickAnimation[] = [
  "yawn_stretch",
  "blow_bubbles",
  "camouflage",
  "hide_peek",
];

const PASSIVE_FIRST_DELAY_MS = 10_000;
const PASSIVE_COOLDOWN_MS = 10_000;
const SLEEP_IDLE_MS = 90_000;
const CURIOUS_POKE_DELAY_MS = 2_200;

export interface PillLevitationFrame {
  phase: "levitating" | "dropping" | "idle";
  x: number;
  y: number;
  rotate: number;
}

interface LevitateRuntime {
  active: boolean;
  dropping: boolean;
  startTime: number;
  duration: number;
  pillX: number;
  pillY: number;
  pillRot: number;
  resolve: (() => void) | null;
}

interface CuriousPokeState {
  active: boolean;
  side: "left" | "right";
  nx: number;
  ny: number;
}

function buildMascotPath(leftDx: number, leftDy: number, rightDx: number, rightDy: number): string {
  // Silhueta fiel ao ícone oficial do Antigravity (arco arredondado + 2 tentáculos curvos na base)
  const lx = 10 + leftDx;
  const ly = 89 + leftDy;
  const rx = 90 + rightDx;
  const ry = 89 + rightDy;

  const lOuterCx = 20 + leftDx * 0.55;
  const lOuterCy = 70 + leftDy * 0.45;
  const lInnerCx = 27 + leftDx * 0.45;
  const lInnerCy = 73 + leftDy * 0.4;

  const rOuterCx = 80 + rightDx * 0.55;
  const rOuterCy = 70 + rightDy * 0.45;
  const rInnerCx = 73 + rightDx * 0.45;
  const rInnerCy = 73 + rightDy * 0.4;

  return [
    "M 50 7",
    `C 34 7, 27 28, ${lOuterCx.toFixed(2)} ${lOuterCy.toFixed(2)}`,
    `C ${(14 + leftDx * 0.85).toFixed(2)} ${(81 + leftDy * 0.75).toFixed(2)}, ${(lx - 4).toFixed(2)} ${(ly - 1).toFixed(2)}, ${lx.toFixed(2)} ${ly.toFixed(2)}`,
    `C ${(lx + 5).toFixed(2)} ${(ly + 4).toFixed(2)}, ${(lx + 11).toFixed(2)} ${(ly - 2).toFixed(2)}, ${lInnerCx.toFixed(2)} ${lInnerCy.toFixed(2)}`,
    "C 36 58, 42 52, 50 52",
    "C 58 52, 64 58, " + `${rInnerCx.toFixed(2)} ${rInnerCy.toFixed(2)}`,
    `C ${(rx - 11).toFixed(2)} ${(ry - 2).toFixed(2)}, ${(rx - 5).toFixed(2)} ${(ry + 4).toFixed(2)}, ${rx.toFixed(2)} ${ry.toFixed(2)}`,
    `C ${(rx + 4).toFixed(2)} ${(ry - 1).toFixed(2)}, ${(86 + rightDx * 0.85).toFixed(2)} ${(81 + rightDy * 0.75).toFixed(2)}, ${rOuterCx.toFixed(2)} ${rOuterCy.toFixed(2)}`,
    "C 73 28, 66 7, 50 7 Z",
  ].join(" ");
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

interface AntigravityMascotProps {
  onRightMouseDown?: (e: React.MouseEvent) => void;
  pillWidth?: number;
  isPillExpanded?: boolean;
  focusTarget?: { x: number; y: number } | null;
  typingPulse?: number;
  cameraReady?: boolean;
  cameraSnapKey?: number;
  onGrippingChange?: (gripping: boolean, hideX: number) => void;
  onPillLevitate?: (frame: PillLevitationFrame) => void;
  status?: AgentVisualState;
  activityLabel?: string;
}

export function AntigravityMascot({
  onRightMouseDown,
  pillWidth = 180,
  isPillExpanded = false,
  focusTarget = null,
  typingPulse = 0,
  cameraReady = false,
  cameraSnapKey = 0,
  onGrippingChange,
  onPillLevitate,
  status = "idle",
  activityLabel = "Pronto",
}: AntigravityMascotProps) {
  const [hovered, setHovered] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [winking, setWinking] = useState(false);
  const [blushing, setBlushing] = useState(false);
  const [camouflaged, setCamouflaged] = useState(false);
  const [levitatingAura, setLevitatingAura] = useState(false);
  const [snappingPhoto, setSnappingPhoto] = useState(false);
  const [isTypingNod, setIsTypingNod] = useState(false);
  const [isSleeping, setIsSleeping] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [celebrationKey, setCelebrationKey] = useState(0);
  const [curiousTilt, setCuriousTilt] = useState(0);
  const [activeAnim, setActiveAnim] = useState<ClickAnimation | null>(null);
  const [effectKey, setEffectKey] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  const controls = useAnimationControls();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const clipPathRef = useRef<SVGPathElement | null>(null);
  const bodyGroupRef = useRef<SVGGElement | null>(null);
  const leftPupilRef = useRef<SVGGElement | null>(null);
  const rightPupilRef = useRef<SVGGElement | null>(null);
  const magnifierTrackRef = useRef<SVGGElement | null>(null);

  const mountedRef = useRef(true);
  const hoveredRef = useRef(false);
  const domHoveredRef = useRef(false);
  const nativeHoveredRef = useRef(false);
  const expandedRef = useRef(isPillExpanded);
  const cameraModeRef = useRef(false);
  const focusTargetRef = useRef(focusTarget);
  const activeAnimRef = useRef<ClickAnimation | null>(null);
  const lastClickAnimRef = useRef<ClickAnimation | null>(null);
  const lastPassiveAnimRef = useRef<ClickAnimation | null>(null);
  const isAnimatingRef = useRef(false);
  const statusRef = useRef<AgentVisualState>(status);
  const activityLabelRef = useRef(activityLabel);
  const prevStatusRef = useRef<AgentVisualState>(status);
  const isSleepingRef = useRef(false);
  const camouflagedRef = useRef(false);
  const pillWidthRef = useRef(pillWidth);
  const reducedMotionRef = useRef(false);

  const lastInteractionRef = useRef(Date.now());
  const lastPassiveAtRef = useRef(Date.now());
  const clickTimestampsRef = useRef<number[]>([]);
  const blushTimerRef = useRef<number | null>(null);
  const wakeTimerRef = useRef<number | null>(null);
  const pokeTimerRef = useRef<number | null>(null);
  const pokeAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const curiousPokeRef = useRef<CuriousPokeState>({
    active: false,
    side: "left",
    nx: 0,
    ny: 0,
  });

  const targetLook = useRef({ x: 0, y: 0 });
  const currentLook = useRef({ x: 0, y: 0 });
  const levitateRef = useRef<LevitateRuntime>({
    active: false,
    dropping: false,
    startTime: 0,
    duration: 4000,
    pillX: 0,
    pillY: 0,
    pillRot: 0,
    resolve: null,
  });
  const onPillLevitateRef = useRef(onPillLevitate);

  useEffect(() => {
    onPillLevitateRef.current = onPillLevitate;
  }, [onPillLevitate]);

  // Derivados de status do Antigravity
  const isDebugAuto =
    status === "running" &&
    (activityLabel === "Debugando" || activityLabel.toLowerCase().includes("erro"));
  const isTypingWork =
    status === "running" &&
    (activityLabel === "Editando" ||
      activityLabel === "Buildando" ||
      activityLabel === "Executando");
  const isThinking = status === "running" && !isTypingWork && !isDebugAuto;
  const isWaitingUser = status === "waiting_user";

  const wakeFromSleep = useCallback(() => {
    lastInteractionRef.current = Date.now();
    if (!isSleepingRef.current) return;
    isSleepingRef.current = false;
    setIsSleeping(false);
    setWakingUp(true);
    if (wakeTimerRef.current) window.clearTimeout(wakeTimerRef.current);
    wakeTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setWakingUp(false);
    }, 380);
  }, []);

  const clearCuriousPoke = useCallback(() => {
    if (pokeTimerRef.current) {
      window.clearTimeout(pokeTimerRef.current);
      pokeTimerRef.current = null;
    }
    pokeAnchorRef.current = null;
    if (curiousPokeRef.current.active) {
      curiousPokeRef.current.active = false;
      setCuriousTilt(0);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (blushTimerRef.current) window.clearTimeout(blushTimerRef.current);
      if (wakeTimerRef.current) window.clearTimeout(wakeTimerRef.current);
      if (pokeTimerRef.current) window.clearTimeout(pokeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    hoveredRef.current = hovered;
    if (hovered) {
      wakeFromSleep();
      clearCuriousPoke();
    }
  }, [hovered, wakeFromSleep, clearCuriousPoke]);

  // Recebe hover global do Rust para reagir ao cursor mesmo sem clicar antes na janela do Tentacle
  useEffect(() => {
    const unlistenHover = listen<{ overMascot: boolean }>(
      "island-cursor-hover",
      (event) => {
        const overMascot = Boolean(event.payload?.overMascot);
        if (overMascot !== nativeHoveredRef.current) {
          nativeHoveredRef.current = overMascot;
          setHovered(domHoveredRef.current || nativeHoveredRef.current);
        }
      },
    );
    return () => {
      unlistenHover.then((fn) => fn()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    pillWidthRef.current = pillWidth;
  }, [pillWidth]);

  useEffect(() => {
    expandedRef.current = isPillExpanded;
    if (isPillExpanded) {
      wakeFromSleep();
      clearCuriousPoke();
      if (!focusTargetRef.current) {
        targetLook.current = { x: 0.75, y: 0.35 };
      }
    }
  }, [isPillExpanded, wakeFromSleep, clearCuriousPoke]);

  useEffect(() => {
    focusTargetRef.current = focusTarget;
    if (focusTarget) {
      targetLook.current = focusTarget;
    }
  }, [focusTarget]);

  useEffect(() => {
    activeAnimRef.current = activeAnim;
  }, [activeAnim]);

  useEffect(() => {
    cameraModeRef.current = isPillExpanded && !activeAnim && (cameraReady || snappingPhoto);
  }, [isPillExpanded, activeAnim, cameraReady, snappingPhoto]);

  // Executa animação de clique da câmera + piscada rápida do olho direito + flash
  useEffect(() => {
    if (cameraSnapKey <= 0) return;
    setSnappingPhoto(true);
    setWinking(true);
    const winkOff = window.setTimeout(() => {
      if (mountedRef.current) setWinking(false);
    }, 240);
    const snapOff = window.setTimeout(() => {
      if (mountedRef.current) setSnappingPhoto(false);
    }, 520);
    return () => {
      window.clearTimeout(winkOff);
      window.clearTimeout(snapOff);
    };
  }, [cameraSnapKey]);

  // Pulso curto de inclinação suave ao digitar (sem re-disparar keyframes na troca lupa <-> câmera)
  useEffect(() => {
    if (typingPulse <= 0) return;
    setIsTypingNod(true);
    const t = window.setTimeout(() => {
      if (mountedRef.current) setIsTypingNod(false);
    }, 150);
    return () => window.clearTimeout(t);
  }, [typingPulse]);

  useEffect(() => {
    camouflagedRef.current = camouflaged;
  }, [camouflaged]);

  useEffect(() => {
    statusRef.current = status;
    activityLabelRef.current = activityLabel;

    if (status !== "idle") {
      wakeFromSleep();
      clearCuriousPoke();
    }

    // Reação comemorativa na transição running -> idle ("Pronto")
    if (prevStatusRef.current === "running" && status === "idle") {
      setCelebrating(true);
      setCelebrationKey((k) => k + 1);
      const t = window.setTimeout(() => {
        if (mountedRef.current) setCelebrating(false);
      }, 1400);
      prevStatusRef.current = status;
      return () => window.clearTimeout(t);
    }
    prevStatusRef.current = status;
  }, [status, activityLabel, wakeFromSleep, clearCuriousPoke]);

  // Postura ocular para reações de status do Antigravity
  useEffect(() => {
    if (activeAnim || isPillExpanded) return;
    if (isThinking) {
      targetLook.current = { x: 0.45, y: -0.7 };
    } else if (isTypingWork) {
      targetLook.current = { x: 0.85, y: 0.15 };
    } else if (isDebugAuto) {
      targetLook.current = { x: 0.82, y: 0.1 };
    }
  }, [isThinking, isTypingWork, isDebugAuto, activeAnim, isPillExpanded]);

  // Aguardando você: dá toquinhos suaves na lateral esquerda da pílula a cada ~4,2s
  useEffect(() => {
    if (!isWaitingUser || isPillExpanded || reducedMotion) return;

    const id = window.setInterval(() => {
      if (isAnimatingRef.current || expandedRef.current || !mountedRef.current) return;
      targetLook.current = { x: 0, y: 0.1 };
      void controls.start({
        x: [0, 8, 2, 8, 0],
        rotate: [0, 8, 2, 8, 0],
        transition: { duration: 0.65, ease: "easeInOut" },
      });
    }, 4200);

    return () => window.clearInterval(id);
  }, [isWaitingUser, isPillExpanded, reducedMotion, controls]);

  // Respeita prefers-reduced-motion do sistema
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    reducedMotionRef.current = mq.matches;
    const handler = (e: MediaQueryListEvent) => {
      setReducedMotion(e.matches);
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Executa qualquer animação (acionada por clique ou passiva)
  const runAnimation = useCallback(
    async (kind: ClickAnimation) => {
      if (isAnimatingRef.current || reducedMotionRef.current) return;

      clearCuriousPoke();
      isAnimatingRef.current = true;
      setActiveAnim(kind);
      setEffectKey((k) => k + 1);

      try {
        if (kind === "hide_peek") {
          // Vai para o canto direito da pílula, se esconde, segura a borda superior com os 2 tentáculos e espia
          const hideX = 56 + pillWidthRef.current - 64;

          await controls.start({
            x: hideX,
            y: 2,
            scale: 0.78,
            rotate: 10,
            transition: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
          });

          onGrippingChange?.(true, hideX);
          await sleep(380);

          targetLook.current = { x: -0.85, y: 0.15 };
          await controls.start({
            x: hideX,
            y: -24,
            scale: 0.94,
            rotate: 0,
            transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] },
          });

          await sleep(420);
          targetLook.current = { x: 0.85, y: 0.15 };
          await sleep(460);
          targetLook.current = { x: 0, y: 0.25 };

          await controls.start({
            x: hideX,
            y: 2,
            scale: 0.78,
            rotate: -6,
            transition: { duration: 0.28, ease: [0.4, 0, 0.2, 1] },
          });

          onGrippingChange?.(false, hideX);
          await sleep(150);

          setWinking(true);
          await controls.start({
            x: 0,
            y: [3, 6, -3, 0],
            scale: [0.88, 1.08, 0.96, 1],
            rotate: 0,
            transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
          });
          setWinking(false);
        } else if (kind === "ink_puff") {
          // Susto fofo com jato de tinta e tremida animada
          setWinking(true);
          await controls.start({
            x: [0, -7, 6, -5, 4, -2, 0],
            y: [0, 5, -2, 4, 0],
            rotate: [0, -16, 15, -12, 10, -4, 0],
            scaleX: [1, 1.24, 0.86, 1.14, 0.94, 1],
            scaleY: [1, 0.78, 1.18, 0.88, 1.06, 1],
            transition: { duration: 0.72, ease: "easeInOut" },
          });
          setWinking(false);
        } else if (kind === "camouflage") {
          // Camuflagem de polvo: assume a cor da pílula, pisca olhando pros lados e volta
          setCamouflaged(true);
          await controls.start({
            scale: [1, 0.92, 0.95],
            rotate: [0, -4, 3, 0],
            transition: { duration: 0.38, ease: "easeInOut" },
          });

          targetLook.current = { x: -0.9, y: 0 };
          await sleep(360);
          setBlinking(true);
          await sleep(130);
          setBlinking(false);
          targetLook.current = { x: 0.9, y: 0 };
          await sleep(420);
          setBlinking(true);
          await sleep(130);
          setBlinking(false);
          targetLook.current = { x: 0, y: 0 };
          await sleep(220);

          setCamouflaged(false);
          await controls.start({
            scale: [0.95, 1.1, 0.97, 1],
            y: [0, -4, 1, 0],
            transition: { duration: 0.44, ease: [0.22, 1, 0.36, 1] },
          });
        } else if (kind === "blow_bubbles") {
          // Soprando bolhas de sabão e acompanhando com os olhos
          await controls.start({
            scaleX: [1, 1.14, 1.1],
            scaleY: [1, 1.06, 1.05],
            transition: { duration: 0.35, ease: "easeOut" },
          });

          targetLook.current = { x: -0.25, y: -0.55 };
          await sleep(550);
          targetLook.current = { x: -0.45, y: -0.92 };
          await sleep(750);
          setWinking(true);
          await sleep(260);
          setWinking(false);
          targetLook.current = { x: 0, y: 0 };

          await controls.start({
            scaleX: 1,
            scaleY: 1,
            transition: { duration: 0.35, ease: "easeInOut" },
          });
        } else if (kind === "levitate_pill") {
          // Levitação Antigravity: fica parado concentrado com o tentáculo levantado acompanhando a pílula em gravidade 0 por 4s, depois abaixa o tentáculo e a pílula cai de volta
          setLevitatingAura(true);
          await controls.start({
            x: 0,
            y: 0,
            rotate: 3,
            scale: 1,
            scaleX: 1,
            scaleY: 1,
            transition: { duration: 0.25, ease: "easeOut" },
          });

          await new Promise<void>((resolve) => {
            levitateRef.current = {
              active: true,
              dropping: false,
              startTime: performance.now(),
              duration: 4000,
              pillX: 0,
              pillY: 0,
              pillRot: 0,
              resolve,
            };
          });

          // Após 4s, desliga o campo antigravidade e abaixa o tentáculo para soltar a pílula
          setLevitatingAura(false);
          levitateRef.current.dropping = true;
          targetLook.current = { x: 0.78, y: 0.48 };
          onPillLevitateRef.current?.({
            phase: "dropping",
            x: levitateRef.current.pillX,
            y: levitateRef.current.pillY,
            rotate: levitateRef.current.pillRot,
          });

          await controls.start({
            rotate: -2,
            y: 2,
            transition: { duration: 0.22, ease: "easeIn" },
          });
          await sleep(480);

          levitateRef.current.dropping = false;
          onPillLevitateRef.current?.({ phase: "idle", x: 0, y: 0, rotate: 0 });
          targetLook.current = { x: 0, y: 0 };
        } else if (kind === "yawn_stretch") {
          // Bocejo e espreguiçada passiva
          await controls.start({
            scaleY: [1, 1.13, 1.15, 0.96, 1],
            scaleX: [1, 0.92, 0.91, 1.04, 1],
            y: [0, -3, -3, 1, 0],
            transition: { duration: 1.95, times: [0, 0.28, 0.68, 0.88, 1], ease: "easeInOut" },
          });
          setBlinking(true);
          await sleep(120);
          setBlinking(false);
        }
        // Garante retorno suave a valores neutros sem corte seco
        await controls.start({
          x: 0,
          y: 0,
          rotate: 0,
          scale: 1,
          scaleX: 1,
          scaleY: 1,
          transition: { duration: 0.22, ease: "easeOut" },
        });
      } finally {
        if (levitateRef.current.active || levitateRef.current.dropping) {
          levitateRef.current.active = false;
          levitateRef.current.dropping = false;
          onPillLevitateRef.current?.({ phase: "idle", x: 0, y: 0, rotate: 0 });
        }
        lastPassiveAtRef.current = Date.now();
        onGrippingChange?.(false, 0);
        if (mountedRef.current) {
          setLevitatingAura(false);
          setCamouflaged(false);
          setWinking(false);
          setActiveAnim(null);
        }
        isAnimatingRef.current = false;
      }
    },
    [clearCuriousPoke, controls, onGrippingChange],
  );

  // Recebe coordenadas globais do mouse via Rust + mousemove local + detecção de curiosidade com cursor
  useEffect(() => {
    const unlisten = listen<[number, number]>("mascot-look", (event) => {
      if (event.payload && !focusTargetRef.current && !levitateRef.current.active) {
        targetLook.current = { x: event.payload[0], y: event.payload[1] };
      }
    });

    const onMouseMove = (e: MouseEvent) => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (rect) {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const dist = Math.hypot(dx, dy);

        // Aproximação do mouse acorda do cochilo e renova interação
        if (dist < 120) {
          wakeFromSleep();
        }

        // Semi-passiva: curioso com o cursor parado perto do mascote (sem estar em hover)
        const canPoke =
          !expandedRef.current &&
          !isAnimatingRef.current &&
          !hoveredRef.current &&
          statusRef.current === "idle" &&
          !reducedMotionRef.current;

        if (canPoke && dist >= 28 && dist <= 105) {
          const anchor = pokeAnchorRef.current;
          const movedFar =
            !anchor || Math.hypot(e.clientX - anchor.x, e.clientY - anchor.y) > 14;

          if (movedFar) {
            clearCuriousPoke();
            pokeAnchorRef.current = { x: e.clientX, y: e.clientY };
            const side: "left" | "right" = dx < 0 ? "left" : "right";
            const nx = Math.max(-1, Math.min(1, dx / 90));
            const ny = Math.max(-1, Math.min(1, dy / 90));
            pokeTimerRef.current = window.setTimeout(() => {
              if (
                !mountedRef.current ||
                expandedRef.current ||
                isAnimatingRef.current ||
                hoveredRef.current ||
                statusRef.current !== "idle"
              ) {
                return;
              }
              curiousPokeRef.current = { active: true, side, nx, ny };
              targetLook.current = { x: nx, y: ny };
              setCuriousTilt(side === "left" ? -10 : 10);
            }, CURIOUS_POKE_DELAY_MS);
          }
        } else if (curiousPokeRef.current.active || pokeTimerRef.current) {
          clearCuriousPoke();
        }
      }

      if (
        focusTargetRef.current ||
        levitateRef.current.active ||
        levitateRef.current.dropping ||
        isSleepingRef.current
      ) {
        return;
      }
      const nx = Math.max(-1, Math.min(1, (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1));
      targetLook.current = expandedRef.current
        ? { x: Math.max(0.15, nx), y: ny }
        : { x: nx, y: ny };
    };

    window.addEventListener("mousemove", onMouseMove);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      unlisten.then((fn) => fn()).catch(() => {});
    };
  }, [wakeFromSleep, clearCuriousPoke]);

  // Gerenciador de animações passivas (ocioso -> bocejo/bolhas/sentar/camuflar -> cochilo)
  useEffect(() => {
    if (reducedMotion) return;

    const timer = window.setInterval(() => {
      if (
        !mountedRef.current ||
        expandedRef.current ||
        isAnimatingRef.current ||
        hoveredRef.current ||
        statusRef.current !== "idle"
      ) {
        return;
      }

      const now = Date.now();
      const idleFor = now - lastInteractionRef.current;

      // 1. Cochilo após ~90s sem atividade
      if (idleFor >= SLEEP_IDLE_MS) {
        if (!isSleepingRef.current) {
          clearCuriousPoke();
          isSleepingRef.current = true;
          setIsSleeping(true);
        }
        return;
      }

      // 2. Micro-animações passivas periódicas a cada 10s enquanto acordado e parado
      const sinceLastPassive = now - lastPassiveAtRef.current;
      if (idleFor >= PASSIVE_FIRST_DELAY_MS && sinceLastPassive >= PASSIVE_COOLDOWN_MS) {
        lastPassiveAtRef.current = now;
        const pool = PASSIVE_POOL.filter((a) => a !== lastPassiveAnimRef.current);
        const next = pool[Math.floor(Math.random() * pool.length)];
        lastPassiveAnimRef.current = next;
        void runAnimation(next);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [reducedMotion, clearCuriousPoke, runAnimation]);

  // Piscada natural aleatória (3s a 6s, com chance de piscada dupla)
  useEffect(() => {
    if (reducedMotion) return;

    let timerId = 0;
    let blinkOffId = 0;
    let doubleOnId = 0;
    let doubleOffId = 0;

    const scheduleBlink = () => {
      const delay = 3000 + Math.random() * 3000;
      timerId = window.setTimeout(() => {
        if (!isSleepingRef.current && activeAnimRef.current !== "yawn_stretch") {
          setBlinking(true);
          blinkOffId = window.setTimeout(() => {
            setBlinking(false);
            if (Math.random() < 0.28) {
              doubleOnId = window.setTimeout(() => {
                setBlinking(true);
                doubleOffId = window.setTimeout(() => {
                  setBlinking(false);
                  scheduleBlink();
                }, 125);
              }, 140);
            } else {
              scheduleBlink();
            }
          }, 135);
        } else {
          scheduleBlink();
        }
      }, delay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(timerId);
      window.clearTimeout(blinkOffId);
      window.clearTimeout(doubleOnId);
      window.clearTimeout(doubleOffId);
    };
  }, [reducedMotion]);

  // Loop 60fps ultra leve (manipula SVG direto sem re-renderizar React)
  useEffect(() => {
    if (reducedMotion) {
      const staticPath = buildMascotPath(0, 0, 0, 0);
      clipPathRef.current?.setAttribute("d", staticPath);
      return;
    }

    let rafId = 0;
    let phase = 0;
    let lastTime = performance.now();

    // Valores interpolados de tentáculos, flutuação e lupa para transições 100% suaves (sem corte seco)
    let curLeftDx = 0;
    let curLeftDy = 0;
    let curRightDx = 0;
    let curRightDy = 0;
    let curFloatY = 0;
    let curMagX = 0;
    let curMagY = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const anim = activeAnimRef.current;
      const lev = levitateRef.current;
      const curStatus = statusRef.current;
      const curLabel = activityLabelRef.current;

      let tgtLeftDx = 0;
      let tgtLeftDy = 0;
      let tgtRightDx = 0;
      let tgtRightDy = 0;
      let tgtFloatY = 0;

      if (lev.active) {
        // Levitação Antigravity em 60fps: pílula flutua em gravidade 0 (vertical + horizontal + rotação) por 4s enquanto o mascote fica parado acompanhando com o olhar e o tentáculo direito
        const elapsedMs = now - lev.startTime;
        const elapsedSec = elapsedMs / 1000;
        const u = Math.min(1, elapsedMs / lev.duration);
        const liftIn = Math.min(1, elapsedSec / 0.55);
        const lift = 1 - Math.pow(1 - liftIn, 3);

        const maxUp = expandedRef.current ? 12 : 22;
        const rawY =
          -10 - 9 * Math.cos(elapsedSec * 1.85) + 4 * Math.sin(elapsedSec * 1.1);
        const pillY = Math.max(-maxUp, lift * rawY);
        const pillX =
          lift *
          (16 + Math.sin(elapsedSec * 1.35 - 0.7) * 20 + Math.cos(elapsedSec * 0.75) * 7);
        const pillRot =
          lift *
          (Math.sin(elapsedSec * 1.55 + 0.3) * 8.5 + Math.cos(elapsedSec * 0.9) * 3.5);

        lev.pillX = pillX;
        lev.pillY = pillY;
        lev.pillRot = pillRot;

        onPillLevitateRef.current?.({
          phase: "levitating",
          x: pillX,
          y: pillY,
          rotate: pillRot,
        });

        // Olhos acompanham exatamente a posição atual da pílula levitando
        targetLook.current = {
          x: Math.max(0.55, Math.min(1, 0.72 + pillX / 90)),
          y: Math.max(-0.92, Math.min(0.55, pillY / 24)),
        };

        // Mascote fica parado com tentáculo esquerdo firme e tentáculo direito erguido acompanhando a pílula
        phase += dt * 2.2;
        tgtFloatY = Math.sin(phase * 0.8) * 0.6;
        tgtLeftDx = -2 + Math.sin(phase) * 1.1;
        tgtLeftDy = 2.5 + Math.cos(phase * 0.9) * 0.9;
        tgtRightDx = 15 + Math.max(-4, Math.min(11, pillX * 0.24));
        tgtRightDy = -42 + Math.max(-14, Math.min(18, pillY * 0.75));

        if (u >= 1) {
          lev.active = false;
          const done = lev.resolve;
          lev.resolve = null;
          done?.();
        }
      } else if (lev.dropping) {
        // Mascote abaixa o tentáculo direito encerrando a levitação
        phase += dt * 2.4;
        tgtFloatY = 0.5;
        tgtLeftDx = -1.5;
        tgtLeftDy = 2.5;
        tgtRightDx = 2;
        tgtRightDy = 9.5;
      } else {
        const typingMode =
          !anim &&
          !expandedRef.current &&
          curStatus === "running" &&
          (curLabel === "Editando" || curLabel === "Buildando" || curLabel === "Executando");
        const thinkingMode =
          !anim &&
          !expandedRef.current &&
          curStatus === "running" &&
          !typingMode &&
          curLabel !== "Debugando";

        const speed =
          anim === "ink_puff"
            ? 7.5
            : typingMode
              ? 5.8
              : isSleepingRef.current
                ? 0.85
                : camouflagedRef.current
                  ? 0.6
                  : thinkingMode
                    ? 1.65
                    : hoveredRef.current
                      ? 3.6
                      : 2.45;
        phase += dt * speed;

        // Flutuação vertical em gravidade zero
        const floatAmp =
          anim === "hide_peek" || camouflagedRef.current
            ? 0.6
            : isSleepingRef.current
              ? 1.3
              : 2.8;
        tgtFloatY = Math.sin(phase * 0.95) * floatAmp;

        // Movimento dos tentáculos por estado
        if (anim === "yawn_stretch") {
          // Espreguiçada alongando ambos os tentáculos
          tgtLeftDx = -4.5 + Math.sin(phase) * 1.2;
          tgtRightDx = 4.5 + Math.sin(phase + 0.8) * 1.2;
          tgtLeftDy = 8.5;
          tgtRightDy = 8.5;
        } else if (camouflagedRef.current) {
          // Quase imóvel durante a camuflagem
          tgtLeftDx = Math.sin(phase) * 0.6;
          tgtLeftDy = 0;
          tgtRightDx = Math.sin(phase + 1) * 0.6;
          tgtRightDy = 0;
        } else if (cameraModeRef.current && !anim) {
          // Segurando a câmera fotográfica com os dois tentáculos
          tgtLeftDx = 12 + Math.sin(phase * 0.9) * 0.8;
          tgtLeftDy = -19 + Math.cos(phase * 0.9) * 0.8;
          tgtRightDx = -12 + Math.sin(phase * 0.9 + 1) * 0.8;
          tgtRightDy = -19 + Math.cos(phase * 0.9 + 1) * 0.8;
        } else if (curiousPokeRef.current.active && !anim) {
          // Curioso com o cursor: estica devagar o tentáculo mais próximo do ponteiro
          const poke = curiousPokeRef.current;
          if (poke.side === "left") {
            tgtLeftDx = -11 + Math.sin(phase * 1.2) * 1.8;
            tgtLeftDy = -8 + poke.ny * 10;
            tgtRightDx = Math.sin(phase) * 2.8;
            tgtRightDy = Math.cos(phase * 0.9) * 2.0;
          } else {
            tgtLeftDx = Math.sin(phase) * 2.8;
            tgtLeftDy = Math.cos(phase * 0.9) * 2.0;
            tgtRightDx = 11 + Math.sin(phase * 1.2) * 1.8;
            tgtRightDy = -8 + poke.ny * 10;
          }
        } else if (typingMode) {
          // Digitando rápido alternando os tentáculos
          tgtLeftDx = Math.sin(phase * 1.4) * 3.0;
          tgtRightDx = -Math.sin(phase * 1.4) * 3.0;
          tgtLeftDy = Math.sin(phase * 2.1) * 5.8;
          tgtRightDy = -Math.sin(phase * 2.1) * 5.8;
        } else if (thinkingMode) {
          // Pensando: tentáculo esquerdo encolhido perto do "queixo", direito calmo
          tgtLeftDx = 7 + Math.sin(phase * 0.8) * 1.4;
          tgtLeftDy = -13 + Math.cos(phase * 0.8) * 1.6;
          tgtRightDx = Math.sin(phase) * 3.2;
          tgtRightDy = Math.cos(phase * 0.9) * 2.4;
        } else {
          const amp =
            anim === "ink_puff"
              ? 6.2
              : isSleepingRef.current
                ? 1.6
                : hoveredRef.current
                  ? 5.4
                  : 4.5;
          tgtLeftDx = Math.sin(phase) * amp + Math.sin(phase * 1.9) * (amp * 0.25);
          tgtLeftDy = Math.cos(phase * 0.92) * (amp * 0.72);
          tgtRightDx = Math.sin(phase + 1.45) * amp + Math.sin(phase * 1.9 + 1.1) * (amp * 0.25);
          tgtRightDy = Math.cos(phase * 0.92 + 1.45) * (amp * 0.72);
        }
      }

      // Interpolação exponencial contínua: dissolve qualquer troca de estado sem "soco" ou corte seco
      const blend = 1 - Math.exp(-dt * 10.5);
      curLeftDx += (tgtLeftDx - curLeftDx) * blend;
      curLeftDy += (tgtLeftDy - curLeftDy) * blend;
      curRightDx += (tgtRightDx - curRightDx) * blend;
      curRightDy += (tgtRightDy - curRightDy) * blend;
      curFloatY += (tgtFloatY - curFloatY) * (1 - Math.exp(-dt * 8.5));

      if (bodyGroupRef.current) {
        bodyGroupRef.current.setAttribute("transform", `translate(0, ${curFloatY.toFixed(2)})`);
      }
      clipPathRef.current?.setAttribute(
        "d",
        buildMascotPath(curLeftDx, curLeftDy, curRightDx, curRightDy),
      );

      // Interpolação suave das pupilas seguindo o cursor / input / menu
      const cur = currentLook.current;
      const tgt = focusTargetRef.current ?? targetLook.current;
      const lerp = focusTargetRef.current ? 0.22 : 0.15;
      cur.x += (tgt.x - cur.x) * lerp;
      cur.y += (tgt.y - cur.y) * lerp;

      const px = cur.x * 2.1;
      const py = cur.y * 2.3;
      const transform = `translate(${px.toFixed(2)}, ${py.toFixed(2)})`;
      leftPupilRef.current?.setAttribute("transform", transform);
      rightPupilRef.current?.setAttribute("transform", transform);

      // Lupa acompanha suavemente a direção do olhar (interpolação contínua sem teleporte)
      if (magnifierTrackRef.current) {
        const showLens =
          (expandedRef.current && !cameraModeRef.current) ||
          (statusRef.current === "running" &&
            (activityLabelRef.current === "Debugando" ||
              activityLabelRef.current.toLowerCase().includes("erro")));
        const tgtMagX = showLens ? cur.x * 2.6 : 0;
        const tgtMagY = showLens ? cur.y * 2.8 : 0;
        curMagX += (tgtMagX - curMagX) * blend;
        curMagY += (tgtMagY - curMagY) * blend;
        magnifierTrackRef.current.setAttribute(
          "transform",
          `translate(${curMagX.toFixed(2)}, ${curMagY.toFixed(2)})`,
        );
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion, controls]);

  const handleClick = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    wakeFromSleep();
    clearCuriousPoke();

    // Easter egg: 3+ cliques rápidos em < 1,2s deixa o mascote envergonhado/gelatina
    const now = Date.now();
    clickTimestampsRef.current = [...clickTimestampsRef.current, now].filter(
      (t) => now - t < 1200,
    );
    if (clickTimestampsRef.current.length >= 3) {
      clickTimestampsRef.current = [];
      setBlushing(true);
      if (blushTimerRef.current) window.clearTimeout(blushTimerRef.current);
      blushTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setBlushing(false);
      }, 2200);

      if (!isAnimatingRef.current && !reducedMotion) {
        void controls.start({
          scaleX: [1, 1.28, 0.82, 1.12, 0.95, 1],
          scaleY: [1, 0.72, 1.22, 0.9, 1.05, 1],
          rotate: [0, -8, 8, -4, 0],
          transition: { duration: 0.56, ease: [0.22, 1, 0.36, 1] },
        });
      }
      return;
    }

    if (reducedMotion) {
      setWinking(true);
      window.setTimeout(() => {
        if (mountedRef.current) setWinking(false);
      }, 320);
      return;
    }

    if (isAnimatingRef.current) return;

    // Sorteia uma animação de clique diferente da última executada
    const pool = CLICK_POOL.filter((a) => a !== lastClickAnimRef.current);
    const next = pool[Math.floor(Math.random() * pool.length)];
    lastClickAnimRef.current = next;
    void runAnimation(next);
  };

  const initialPath = buildMascotPath(0, 0, 0, 0);
  const cameraMode = isPillExpanded && !activeAnim && (cameraReady || snappingPhoto);
  const detectiveMode = isPillExpanded && !activeAnim && !cameraMode;
  const autoDebugLens = !isPillExpanded && isDebugAuto && !activeAnim;
  const magnifierActive = detectiveMode || autoDebugLens;

  const showHappyEyes =
    !isSleeping &&
    !magnifierActive &&
    !cameraMode &&
    ((hovered && !winking && !activeAnim) || celebrating);
  const showSleepingEyes = isSleeping && !activeAnim && !magnifierActive && !cameraMode;
  const showYawnEyes = activeAnim === "yawn_stretch";

  // Postura do container interno conforme prioridade
  const getInnerAnimate = () => {
    if (reducedMotion || activeAnim) {
      return { rotate: 0, scale: 1, scaleY: 1, y: 0, x: 0 };
    }
    if (cameraMode) {
      return snappingPhoto
        ? {
            rotate: [2, -5, 3, 2],
            scale: 1.44,
            scaleY: [1, 0.91, 1.05, 1],
            y: [16, 18, 15, 16],
            x: -6,
          }
        : {
            rotate: 2,
            scale: 1.44,
            scaleY: 1,
            y: 16,
            x: -6,
          };
    }
    if (detectiveMode) {
      return {
        rotate: isTypingNod ? 7.2 : 5,
        scale: 1.44,
        scaleY: 1,
        y: 16,
        x: -6,
      };
    }
    if (autoDebugLens) {
      return { rotate: 5, scale: 1.14, scaleY: 1, y: 2, x: -2 };
    }
    if (celebrating) {
      return {
        rotate: [0, -6, 6, 0],
        scale: [1, 1.12, 0.96, 1],
        scaleY: 1,
        y: [0, 4, -10, 0],
        x: 0,
      };
    }
    if (wakingUp) {
      return {
        rotate: [0, -6, 4, 0],
        scale: 1,
        scaleY: [1, 1.16, 0.94, 1],
        y: [4, -4, 0],
        x: 0,
      };
    }
    if (isSleeping) {
      return {
        rotate: -4,
        scale: 0.96,
        scaleY: [0.97, 1.03, 0.97],
        y: 4,
        x: 0,
      };
    }
    if (curiousTilt !== 0) {
      return { rotate: curiousTilt, scale: 1.03, scaleY: 1, y: 0, x: 0 };
    }
    if (isThinking) {
      return { rotate: -6, scale: 1, scaleY: 1, y: -1, x: 0 };
    }
    if (isTypingWork) {
      return { rotate: 5, scale: 1.02, scaleY: 1, y: 0, x: 0 };
    }
    return {
      rotate: hovered ? 7 : 0,
      scale: hovered ? 1.07 : 1,
      scaleY: 1,
      y: 0,
      x: 0,
    };
  };

  return (
    <motion.button
      ref={buttonRef}
      type="button"
      aria-label="Mascote Antigravity"
      onMouseEnter={() => {
        domHoveredRef.current = true;
        setHovered(true);
      }}
      onMouseLeave={() => {
        domHoveredRef.current = false;
        setHovered(nativeHoveredRef.current);
      }}
      onMouseDown={onRightMouseDown}
      onContextMenu={(e) => e.preventDefault()}
      onClick={handleClick}
      animate={controls}
      style={{
        zIndex: activeAnim === "hide_peek" ? 0 : 20,
      }}
      className="pointer-events-auto relative w-[44px] h-[48px] shrink-0 flex items-center justify-center bg-transparent border-0 p-0 focus:outline-none cursor-pointer select-none"
    >
      <MascotParticles
        activeAnim={activeAnim}
        effectKey={effectKey}
        celebrating={celebrating}
        celebrationKey={celebrationKey}
        isThinking={isThinking && !isPillExpanded}
        isSleeping={isSleeping && !isPillExpanded}
        levitatingAura={levitatingAura}
      />

      <motion.div
        animate={getInnerAnimate()}
        transition={
          isSleeping && !activeAnim && !detectiveMode
            ? {
                scaleY: { duration: 2.8, repeat: Infinity, ease: "easeInOut" },
                default: { duration: 0.6, ease: "easeInOut" },
              }
            : celebrating
              ? { duration: 0.65, ease: [0.22, 1, 0.36, 1] }
              : snappingPhoto
                ? { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
                : {
                    type: "spring",
                    stiffness: 220,
                    damping: 24,
                  }
        }
        className="w-full h-full flex items-center justify-center"
      >
        <svg
          viewBox="0 0 100 100"
          className="w-full h-full overflow-visible"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            {/* Silhueta dinâmica compartilhada como clipPath */}
            <clipPath id="agy-mascot-clip">
              <path ref={clipPathRef} d={initialPath} />
            </clipPath>

            {/* Base azul vibrante */}
            <linearGradient id="agy-base-blue" x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="#3B82F6" />
              <stop offset="55%" stopColor="#267BFF" />
              <stop offset="100%" stopColor="#1D6FF2" />
            </linearGradient>

            {/* Verde no topo esquerdo */}
            <radialGradient id="agy-top-green" cx="27%" cy="18%" r="44%">
              <stop offset="0%" stopColor="#5CCB4E" stopOpacity="1" />
              <stop offset="55%" stopColor="#45B968" stopOpacity="0.82" />
              <stop offset="100%" stopColor="#267BFF" stopOpacity="0" />
            </radialGradient>

            {/* Vermelho/coral no topo direito */}
            <radialGradient id="agy-top-coral" cx="73%" cy="18%" r="45%">
              <stop offset="0%" stopColor="#E94B4E" stopOpacity="1" />
              <stop offset="52%" stopColor="#DE5662" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#267BFF" stopOpacity="0" />
            </radialGradient>

            {/* Reforço azul vibrante no centro e base */}
            <radialGradient id="agy-center-blue" cx="50%" cy="62%" r="52%">
              <stop offset="0%" stopColor="#2A7FFF" stopOpacity="0.95" />
              <stop offset="70%" stopColor="#2274FA" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#1E6EF2" stopOpacity="0" />
            </radialGradient>

            {/* Vidro translúcido da lupa */}
            <radialGradient id="agy-lens-glass" cx="38%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.46" />
              <stop offset="55%" stopColor="#BAE6FD" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.34" />
            </radialGradient>

            {/* Lente da câmera fotográfica */}
            <radialGradient id="agy-cam-lens" cx="38%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="45%" stopColor="#1D4ED8" />
              <stop offset="100%" stopColor="#020617" />
            </radialGradient>

            {/* Halo do flash da câmera */}
            <radialGradient id="agy-cam-flash-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
              <stop offset="45%" stopColor="#E0F2FE" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Corpo flutuante */}
          <g ref={bodyGroupRef}>
            {/* Gradiente fiel ao ícone oficial do Antigravity + camada de camuflagem */}
            <g clipPath="url(#agy-mascot-clip)">
              <rect x="0" y="0" width="100" height="100" fill="url(#agy-base-blue)" />
              <rect x="0" y="0" width="100" height="100" fill="url(#agy-top-green)" />
              <rect x="0" y="0" width="100" height="100" fill="url(#agy-top-coral)" />
              <rect x="0" y="0" width="100" height="100" fill="url(#agy-center-blue)" />

              {/* Camuflagem: assume a cor da pílula (--island-bg) */}
              <motion.rect
                x="0"
                y="0"
                width="100"
                height="100"
                fill="var(--island-bg)"
                initial={false}
                animate={{ opacity: camouflaged ? 0.96 : 0 }}
                transition={{ duration: 0.35, ease: "easeInOut" }}
              />
            </g>

            {/* Bochechas rosadas no easter egg de cliques rápidos */}
            <motion.g
              initial={false}
              animate={{ opacity: blushing ? 0.68 : 0 }}
              transition={{ duration: 0.25 }}
            >
              <ellipse cx="32.5" cy="45.5" rx="4.4" ry="2.6" fill="#FB7185" />
              <ellipse cx="67.5" cy="45.5" rx="4.4" ry="2.6" fill="#FB7185" />
            </motion.g>

            {/* Olhos expressivos */}
            {showSleepingEyes ? (
              /* Olhos fechados tranquilos no cochilo */
              <g stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" fill="none">
                <path d="M 35.5 39.5 Q 41 43.5 46.5 39.5" />
                <path d="M 53.5 39.5 Q 59 43.5 64.5 39.5" />
              </g>
            ) : showYawnEyes ? (
              /* Olhos fechados relaxados no bocejo */
              <g stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" fill="none">
                <path d="M 35.5 38.5 Q 41 35 46.5 38.5" />
                <path d="M 53.5 38.5 Q 59 35 64.5 38.5" />
              </g>
            ) : showHappyEyes ? (
              /* Olhos felizes (^ ^) no hover, comemoração e aceno */
              <g stroke="#FFFFFF" strokeWidth="3.8" strokeLinecap="round" fill="none">
                <path d="M 35.5 39 Q 41 33.5 46.5 39" />
                <path d="M 53.5 39 Q 59 33.5 64.5 39" />
              </g>
            ) : (
              <g>
                {/* Olho esquerdo */}
                <g
                  style={{
                    transformOrigin: "41px 38px",
                    transform: blinking
                      ? "scaleY(0.08)"
                      : magnifierActive
                        ? "scale(0.92)"
                        : "scaleY(1)",
                    transition: "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                >
                  <ellipse cx="41" cy="38" rx="6.6" ry="7.6" fill="#FFFFFF" />
                  <g ref={leftPupilRef}>
                    <circle cx="41" cy="38.5" r={4.3} fill="#0B1020" />
                    <circle cx="42.5" cy="36.9" r="1.4" fill="#FFFFFF" />
                  </g>
                </g>

                {/* Olho direito (aumenta atrás da lupa; pisca no clique / wink) */}
                <g
                  style={{
                    transformOrigin: "59px 38px",
                    transform:
                      blinking || winking
                        ? "scaleY(0.08)"
                        : magnifierActive
                          ? detectiveMode
                            ? "scale(1.52)"
                            : "scale(1.42)"
                          : "scale(1)",
                    transition: magnifierActive
                      ? "transform 280ms cubic-bezier(0.22, 1, 0.36, 1) 60ms"
                      : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                >
                  <ellipse cx="59" cy="38" rx="6.6" ry="7.6" fill="#FFFFFF" />
                  <g ref={rightPupilRef}>
                    <circle cx="59" cy="38.5" r={4.3} fill="#0B1020" />
                    <circle cx="60.5" cy="36.9" r="1.4" fill="#FFFFFF" />
                  </g>
                </g>
              </g>
            )}

            {/* Boquinha ao soprar bolhas ou bocejar (com fade-out suave via AnimatePresence) */}
            <AnimatePresence>
              {activeAnim === "blow_bubbles" && (
                <motion.circle
                  key="bubble-mouth"
                  cx="50"
                  cy="49.5"
                  r="2.4"
                  fill="#0B1020"
                  stroke="#FFFFFF"
                  strokeWidth="0.9"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: [0, 1.15, 0.95, 1], opacity: 1 }}
                  exit={{ scale: 0, opacity: 0, transition: { duration: 0.22, ease: "easeOut" } }}
                  transition={{ duration: 0.3 }}
                  style={{ transformOrigin: "50px 49.5px" }}
                />
              )}

              {activeAnim === "yawn_stretch" && (
                <motion.ellipse
                  key="yawn-mouth"
                  cx="50"
                  cy="49.5"
                  rx="3.4"
                  ry="4.2"
                  fill="#0B1020"
                  stroke="#FFFFFF"
                  strokeWidth="0.9"
                  initial={{ scaleY: 0.1, opacity: 0 }}
                  animate={{
                    scaleY: [0.1, 1.15, 1.1, 0.1],
                    opacity: [0, 1, 1, 0],
                  }}
                  exit={{ scaleY: 0.1, opacity: 0, transition: { duration: 0.2 } }}
                  transition={{ duration: 1.75, times: [0, 0.3, 0.72, 1], ease: "easeInOut" }}
                  style={{ transformOrigin: "50px 49.5px" }}
                />
              )}
            </AnimatePresence>

            {/* Lupa puxada de trás do mascote e posicionada na frente do olho direito */}
            <g ref={magnifierTrackRef}>
              <motion.g
                initial={false}
                animate={
                  magnifierActive
                    ? {
                        opacity: 1,
                        x: 0,
                        y: 0,
                        rotate: 0,
                        scale: 1,
                      }
                    : {
                        opacity: 0,
                        x: -24,
                        y: 20,
                        rotate: -62,
                        scale: 0.46,
                      }
                }
                transition={
                  magnifierActive
                    ? {
                        type: "spring",
                        stiffness: 250,
                        damping: 24,
                        mass: 0.85,
                        opacity: { duration: 0.22, ease: "easeOut" },
                      }
                    : {
                        type: "spring",
                        stiffness: 270,
                        damping: 26,
                        mass: 0.8,
                        opacity: { duration: 0.18, ease: "easeIn" },
                      }
                }
                style={{ transformOrigin: "59px 38px", pointerEvents: "none" }}
              >
                {/* Cabo da lupa */}
                <line
                  x1="69.5"
                  y1="48.5"
                  x2="83.5"
                  y2="62.5"
                  stroke="#1E293B"
                  strokeWidth="5.4"
                  strokeLinecap="round"
                />
                <line
                  x1="71.2"
                  y1="50.2"
                  x2="81.8"
                  y2="60.8"
                  stroke="#64748B"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />

                {/* Lente de vidro translúcida */}
                <circle cx="59" cy="38" r="14.5" fill="url(#agy-lens-glass)" />

                {/* Reflexo curvo no vidro */}
                <path
                  d="M 49.5 31.5 A 11.2 11.2 0 0 1 58.2 26.8"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  opacity="0.82"
                />
                <circle cx="50.5" cy="35.8" r="1.15" fill="#FFFFFF" opacity="0.72" />

                {/* Aro metálico da lupa */}
                <circle
                  cx="59"
                  cy="38"
                  r="14.5"
                  fill="none"
                  stroke="#1E293B"
                  strokeWidth="3.2"
                />
                <circle
                  cx="59"
                  cy="38"
                  r="13.2"
                  fill="none"
                  stroke="#CBD5E1"
                  strokeWidth="1"
                  opacity="0.85"
                />
              </motion.g>
            </g>

            {/* Câmera fotográfica puxada ao passar o mouse no botão de print + flash ao clicar */}
            <motion.g
              initial={false}
              animate={
                cameraMode
                  ? {
                      opacity: 1,
                      x: 0,
                      y: 0,
                      rotate: 0,
                      scale: 1,
                    }
                  : {
                      opacity: 0,
                      x: -20,
                      y: 22,
                      rotate: -28,
                      scale: 0.48,
                    }
              }
              transition={
                cameraMode
                  ? {
                      type: "spring",
                      stiffness: 250,
                      damping: 24,
                      mass: 0.85,
                      delay: 0.04,
                      opacity: { duration: 0.22, delay: 0.04, ease: "easeOut" },
                    }
                  : {
                      type: "spring",
                      stiffness: 270,
                      damping: 26,
                      mass: 0.8,
                      opacity: { duration: 0.18, ease: "easeIn" },
                    }
              }
              style={{ transformOrigin: "52px 60px", pointerEvents: "none" }}
            >
              {/* Botão do obturador (abaixa ao tirar foto) */}
              <motion.rect
                x="62.5"
                y="41.5"
                width="7"
                height="4.2"
                rx="1.6"
                fill="#EF4444"
                animate={{ y: snappingPhoto ? 43.3 : 41.5 }}
                transition={{ duration: 0.12 }}
              />

              {/* Visor superior da câmera */}
              <rect x="43" y="40.5" width="17" height="6" rx="2.2" fill="#1E293B" />

              {/* Corpo da câmera */}
              <rect
                x="27"
                y="45.5"
                width="48"
                height="29.5"
                rx="6.5"
                fill="#0F172A"
                stroke="#475569"
                strokeWidth="1.2"
              />
              {/* Faixa metálica superior */}
              <rect x="28.2" y="46.7" width="45.6" height="8" rx="4" fill="#334155" />

              {/* Lâmpada do flash (canto superior esquerdo da câmera) */}
              <rect
                x="32.5"
                y="48.8"
                width="8"
                height="4.4"
                rx="1.4"
                fill={snappingPhoto ? "#FFFFFF" : "#E2E8F0"}
                stroke="#94A3B8"
                strokeWidth="0.7"
              />

              {/* Lente central */}
              <circle
                cx="51.5"
                cy="61"
                r="11.2"
                fill="#1E293B"
                stroke="#CBD5E1"
                strokeWidth="1.8"
              />
              <circle cx="51.5" cy="61" r="8" fill="url(#agy-cam-lens)" />
              <circle cx="48.8" cy="58.2" r="2.1" fill="#FFFFFF" opacity="0.88" />
              <circle cx="54.2" cy="63.4" r="0.95" fill="#FFFFFF" opacity="0.6" />

              {/* Explosão de flash saindo diretamente da câmera ao clicar */}
              <AnimatePresence>
                {cameraSnapKey > 0 && snappingPhoto && (
                  <motion.g
                    key={`cam-flash-burst-${cameraSnapKey}`}
                    initial={{ opacity: 0, scale: 0.15, rotate: 0 }}
                    animate={{
                      opacity: [0, 1, 0.95, 0],
                      scale: [0.15, 1.45, 1.15, 0.2],
                      rotate: [0, 18, 36],
                    }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.38, ease: "easeOut" }}
                    style={{ transformOrigin: "36.5px 51px" }}
                  >
                    <circle cx="36.5" cy="51" r="24" fill="url(#agy-cam-flash-glow)" />
                    <path
                      d="M 36.5 29 L 39.5 46 L 56.5 45 L 41.5 52.5 L 52 65 L 36.5 56 L 21 65 L 31.5 52.5 L 16.5 45 L 33.5 46 Z"
                      fill="#FFFFFF"
                    />
                  </motion.g>
                )}
              </AnimatePresence>
            </motion.g>
          </g>
        </svg>
      </motion.div>
    </motion.button>
  );
}
