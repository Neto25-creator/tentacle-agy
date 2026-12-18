import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { listen } from "@tauri-apps/api/event";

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

interface AntigravityMascotProps {
  onRightMouseDown?: (e: React.MouseEvent) => void;
}

export function AntigravityMascot({ onRightMouseDown }: AntigravityMascotProps) {
  const [hovered, setHovered] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [winking, setWinking] = useState(false);
  const [bounceKey, setBounceKey] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  const clipPathRef = useRef<SVGPathElement | null>(null);
  const bodyGroupRef = useRef<SVGGElement | null>(null);
  const leftPupilRef = useRef<SVGGElement | null>(null);
  const rightPupilRef = useRef<SVGGElement | null>(null);

  const hoveredRef = useRef(false);
  const targetLook = useRef({ x: 0, y: 0 });
  const currentLook = useRef({ x: 0, y: 0 });

  useEffect(() => {
    hoveredRef.current = hovered;
  }, [hovered]);

  // Respeita prefers-reduced-motion do Windows
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Recebe coordenadas globais do mouse via Rust para acompanhar o cursor em toda a tela
  useEffect(() => {
    const unlisten = listen<[number, number]>("mascot-look", (event) => {
      if (event.payload) {
        targetLook.current = { x: event.payload[0], y: event.payload[1] };
      }
    });
    return () => {
      unlisten.then((fn) => fn()).catch(() => {});
    };
  }, []);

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

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const speed = hoveredRef.current ? 3.2 : 1.75;
      phase += dt * speed;

      // Flutuação suave em gravidade zero
      const floatY = Math.sin(phase * 0.95) * 2.8;
      if (bodyGroupRef.current) {
        bodyGroupRef.current.setAttribute("transform", `translate(0, ${floatY.toFixed(2)})`);
      }

      // Ondulação orgânica e levemente alternada dos 2 tentáculos inferiores
      const amp = hoveredRef.current ? 3.3 : 2.3;
      const leftDx = Math.sin(phase) * amp;
      const leftDy = Math.cos(phase * 0.9) * (amp * 0.65);
      const rightDx = Math.sin(phase + 1.45) * amp;
      const rightDy = Math.cos(phase * 0.9 + 1.45) * (amp * 0.65);

      const d = buildMascotPath(leftDx, leftDy, rightDx, rightDy);
      clipPathRef.current?.setAttribute("d", d);

      // Interpolação suave (easing) das pupilas seguindo o cursor dentro do limite dos olhos
      const cur = currentLook.current;
      const tgt = targetLook.current;
      cur.x += (tgt.x - cur.x) * 0.15;
      cur.y += (tgt.y - cur.y) * 0.15;

      const px = cur.x * 2.4;
      const py = cur.y * 2.5;
      const transform = `translate(${px.toFixed(2)}, ${py.toFixed(2)})`;
      leftPupilRef.current?.setAttribute("transform", transform);
      rightPupilRef.current?.setAttribute("transform", transform);

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const handleClick = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setBounceKey((k) => k + 1);
    setWinking(true);
    window.setTimeout(() => setWinking(false), 320);
  };

  const initialPath = buildMascotPath(0, 0, 0, 0);

  return (
    <motion.button
      type="button"
      aria-label="Mascote Antigravity"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={onRightMouseDown}
      onContextMenu={(e) => e.preventDefault()}
      onClick={handleClick}
      animate={
        reducedMotion
          ? {}
          : {
              rotate: hovered ? -7 : 0,
              scale: hovered ? 1.07 : 1,
            }
      }
      transition={{ type: "spring", stiffness: 360, damping: 22 }}
      className="pointer-events-auto relative w-[38px] h-[42px] shrink-0 flex items-center justify-center bg-transparent border-0 p-0 focus:outline-none cursor-pointer select-none"
    >
      <motion.div
        key={bounceKey}
        animate={
          bounceKey > 0 && !reducedMotion
            ? {
                scaleX: [1, 1.24, 0.85, 1.07, 1],
                scaleY: [1, 0.76, 1.2, 0.94, 1],
                y: [0, 2.5, -7, 1, 0],
              }
            : {}
        }
        transition={{ duration: 0.46, ease: [0.22, 1, 0.36, 1] }}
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
          </defs>

          {/* Corpo flutuante */}
          <g ref={bodyGroupRef}>
            {/* Gradiente fiel ao ícone oficial do Antigravity */}
            <g clipPath="url(#agy-mascot-clip)">
              <rect x="0" y="0" width="100" height="100" fill="url(#agy-base-blue)" />
              <rect x="0" y="0" width="100" height="100" fill="url(#agy-top-green)" />
              <rect x="0" y="0" width="100" height="100" fill="url(#agy-top-coral)" />
              <rect x="0" y="0" width="100" height="100" fill="url(#agy-center-blue)" />
            </g>

            {/* Olhos expressivos */}
            {hovered && !winking ? (
              /* Olhos felizes no hover (^ ^) */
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
                    transform: blinking ? "scaleY(0.08)" : "scaleY(1)",
                    transition: "transform 110ms ease-in-out",
                  }}
                >
                  <ellipse cx="41" cy="38" rx="6.2" ry="7.2" fill="#FFFFFF" />
                  <g ref={leftPupilRef}>
                    <circle cx="41" cy="38.5" r="3.2" fill="#0B1020" />
                    <circle cx="42.3" cy="37.1" r="1.15" fill="#FFFFFF" />
                  </g>
                </g>

                {/* Olho direito (pisca no clique / wink) */}
                <g
                  style={{
                    transformOrigin: "59px 38px",
                    transform: blinking || winking ? "scaleY(0.08)" : "scaleY(1)",
                    transition: "transform 110ms ease-in-out",
                  }}
                >
                  <ellipse cx="59" cy="38" rx="6.2" ry="7.2" fill="#FFFFFF" />
                  <g ref={rightPupilRef}>
                    <circle cx="59" cy="38.5" r="3.2" fill="#0B1020" />
                    <circle cx="60.3" cy="37.1" r="1.15" fill="#FFFFFF" />
                  </g>
                </g>
              </g>
            )}
          </g>
        </svg>
      </motion.div>
    </motion.button>
  );
}
