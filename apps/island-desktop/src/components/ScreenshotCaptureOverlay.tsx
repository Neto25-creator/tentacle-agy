import { AnimatePresence, motion } from "framer-motion";
import type { CapturedScreenshot } from "../types";

export interface FlyingScreenshot {
  id: string;
  dataUrl: string;
  targetX: number;
  targetY: number;
}

interface ScreenshotCaptureOverlayProps {
  flashKey: number;
  flyingShot: FlyingScreenshot | null;
  onFlyingComplete: (id: string) => void;
}

/**
 * Gera uma captura de demonstração limpa (ignorando a pílula) quando o app
 * está rodando em modo preview no navegador (fora do shell nativo Tauri).
 */
export function createBrowserPreviewScreenshot(): CapturedScreenshot {
  const ts = Date.now();
  const timeStr = new Date(ts).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const name = `screenshot-${ts}.png`;

  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 288;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    // Fundo estilo área de trabalho moderna (sem a Dynamic Island)
    const bg = ctx.createLinearGradient(0, 0, 480, 288);
    bg.addColorStop(0, "#0F172A");
    bg.addColorStop(0.55, "#1E293B");
    bg.addColorStop(1, "#172554");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 480, 288);

    // Brilhos ambientes sutis
    const glow1 = ctx.createRadialGradient(110, 80, 10, 110, 80, 150);
    glow1.addColorStop(0, "rgba(59, 130, 246, 0.35)");
    glow1.addColorStop(1, "rgba(59, 130, 246, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, 480, 288);

    const glow2 = ctx.createRadialGradient(380, 210, 10, 380, 210, 160);
    glow2.addColorStop(0, "rgba(92, 203, 78, 0.24)");
    glow2.addColorStop(1, "rgba(92, 203, 78, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, 480, 288);

    // Janela de aplicativo simulada na tela
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(42, 46, 396, 196, 12);
    ctx.fill();
    ctx.stroke();

    // Barra superior da janela
    ctx.fillStyle = "rgba(30, 41, 59, 0.9)";
    ctx.beginPath();
    ctx.roundRect(42, 46, 396, 26, [12, 12, 0, 0]);
    ctx.fill();

    // Botões de janela
    const dots = ["#EF4444", "#F59E0B", "#22C55E"];
    dots.forEach((color, idx) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(60 + idx * 14, 59, 3.8, 0, Math.PI * 2);
      ctx.fill();
    });

    // Linhas simulando conteúdo/código na tela capturada
    const lines = [
      { x: 64, y: 94, w: 140, c: "#60A5FA" },
      { x: 64, y: 112, w: 230, c: "#94A3B8" },
      { x: 82, y: 130, w: 185, c: "#4ADE80" },
      { x: 82, y: 148, w: 260, c: "#CBD5E1" },
      { x: 64, y: 166, w: 165, c: "#F87171" },
      { x: 64, y: 184, w: 210, c: "#94A3B8" },
    ];
    lines.forEach((l) => {
      ctx.fillStyle = l.c;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.roundRect(l.x, l.y, l.w, 6, 3);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Carimbo discreto da captura
    ctx.fillStyle = "rgba(148, 163, 184, 0.9)";
    ctx.font = "600 12px Inter, system-ui, sans-serif";
    ctx.fillText(`Tela capturada · ${timeStr}`, 64, 222);
  }

  return {
    id: `shot-${ts}`,
    path: `/tmp/octopus-agy-screenshots/${name}`,
    name,
    dataUrl: canvas.toDataURL("image/png"),
  };
}

export function ScreenshotCaptureOverlay({
  flashKey,
  flyingShot,
  onFlyingComplete,
}: ScreenshotCaptureOverlayProps) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 900;
  const vh = typeof window !== "undefined" ? window.innerHeight : 600;
  const cardW = 228;
  const cardH = 136;
  const startX = Math.max(24, vw / 2 - cardW / 2);
  const startY = Math.max(96, Math.min(vh * 0.42, 235));

  return (
    <>
      {/* 1. Piscada fotográfica de tela inteira (camera shutter flash) */}
      <AnimatePresence>
        {flashKey > 0 && (
          <motion.div
            key={`camera-flash-${flashKey}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.92, 0.3, 0] }}
            exit={{ opacity: 0 }}
            transition={{
              duration: 0.32,
              times: [0, 0.14, 0.45, 1],
              ease: "easeOut",
            }}
            className="pointer-events-none fixed inset-0 z-50 bg-white"
          >
            {/* Moldura sutil de obturador de câmera */}
            <motion.div
              initial={{ scale: 1.04, opacity: 0.9 }}
              animate={{ scale: 0.96, opacity: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              className="absolute inset-4 rounded-2xl border-2 border-sky-400/70"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. Foto capturada voando em arco até o input de mensagem */}
      <AnimatePresence>
        {flyingShot && (
          <motion.div
            key={flyingShot.id}
            initial={{
              x: startX,
              y: startY,
              scale: 1.06,
              rotate: -3.5,
              opacity: 0,
            }}
            animate={{
              x: [
                startX,
                startX,
                (startX + flyingShot.targetX) * 0.5 - 26,
                flyingShot.targetX - cardW * 0.42,
              ],
              y: [
                startY,
                startY - 6,
                Math.max(54, Math.min(startY, flyingShot.targetY) - 24),
                flyingShot.targetY - cardH * 0.42,
              ],
              scale: [1.06, 1, 0.62, 0.19],
              rotate: [-3.5, -2, 3, 0],
              opacity: [0, 1, 1, 0.15],
            }}
            transition={{
              duration: 0.78,
              times: [0, 0.24, 0.64, 1],
              ease: [0.22, 1, 0.36, 1],
            }}
            onAnimationComplete={() => onFlyingComplete(flyingShot.id)}
            style={{ width: cardW, height: cardH }}
            className="pointer-events-none fixed left-0 top-0 z-50 overflow-hidden rounded-xl border-2 border-white/95 bg-zinc-950 shadow-[0_18px_45px_rgba(0,0,0,0.55)]"
          >
            <img
              src={flyingShot.dataUrl}
              alt="Captura de tela"
              className="h-full w-full object-cover"
            />
            {/* Brilho fotográfico atravessando a imagem capturada */}
            <motion.div
              initial={{ x: "-110%", opacity: 0.85 }}
              animate={{ x: "140%", opacity: 0 }}
              transition={{ duration: 0.45, ease: "easeOut" }}
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/60 to-transparent skew-x-[-20deg]"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
