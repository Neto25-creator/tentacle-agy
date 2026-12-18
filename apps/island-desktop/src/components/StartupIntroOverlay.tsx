import { useEffect, useRef } from "react";

export interface IntroPillTransform {
  x: number;
  y: number;
  rotate: number;
  scaleX: number;
  scaleY: number;
}

interface StartupIntroOverlayProps {
  active: boolean;
  pillHomeRect: { left: number; top: number; width: number; height: number } | null;
  onPillTransform: (t: IntroPillTransform) => void;
  onRevealMascot: () => void;
  onComplete: () => void;
}

interface SpineSample {
  x: number;
  y: number;
  r: number;
  /** 'back' = atrás da pílula (z-[5]); 'front' = na frente da pílula (z-30) */
  layer: "back" | "front";
}

interface UnifiedEdgePoint {
  tx: number;
  ty: number;
  bx: number;
  by: number;
  hx: number;
  hy: number;
  cx: number;
  cy: number;
  r: number;
  nx: number;
  ny: number;
  angle: number;
  layer: "back" | "front";
}

interface SuctionCup {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angle: number;
}

interface RibbonSlice {
  bodyPath: string;
  highlightPath: string;
  cups: SuctionCup[];
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutBackSoft(t: number): number {
  const c1 = 0.85;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function evalCubicBezier(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

/**
 * Calcula bordas superior/inferior, brilho e normais de TODA a espinha do tentáculo
 * como uma única curva contínua, garantindo zero degrau de espessura ou ângulo nas junções.
 */
function computeUnifiedEdges(samples: SpineSample[]): UnifiedEdgePoint[] {
  const n = samples.length;
  if (n < 2) return [];

  const edges: UnifiedEdgePoint[] = [];
  for (let i = 0; i < n; i++) {
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(n - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    // Normal contínua perpendicular à tangente (orientada de forma consistente ao longo da espiral)
    const nx = -dy / len;
    const ny = dx / len;
    const s = samples[i];

    edges.push({
      tx: s.x + nx * s.r,
      ty: s.y + ny * s.r,
      bx: s.x - nx * s.r,
      by: s.y - ny * s.r,
      hx: s.x + nx * (s.r * 0.44),
      hy: s.y + ny * (s.r * 0.44),
      cx: s.x,
      cy: s.y,
      r: s.r,
      nx,
      ny,
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
      layer: s.layer,
    });
  }
  return edges;
}

/**
 * Gera o path SVG de um trecho [startIdx..endIdx] usando as bordas pré-calculadas da espinha única.
 */
function buildSliceFromUnifiedEdges(
  edges: UnifiedEdgePoint[],
  startIdx: number,
  endIdx: number,
  roundTip: boolean,
  cupStep = 3,
): RibbonSlice {
  const s = Math.max(0, startIdx);
  const e = Math.min(edges.length - 1, endIdx);
  if (e - s < 1) {
    return { bodyPath: "", highlightPath: "", cups: [] };
  }

  const parts: string[] = [];
  parts.push(`M ${edges[s].tx.toFixed(1)} ${edges[s].ty.toFixed(1)}`);
  for (let i = s + 1; i <= e; i++) {
    const prev = edges[i - 1];
    const curr = edges[i];
    const mx = (prev.tx + curr.tx) / 2;
    const my = (prev.ty + curr.ty) / 2;
    parts.push(`Q ${prev.tx.toFixed(1)} ${prev.ty.toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`);
  }
  parts.push(`L ${edges[e].tx.toFixed(1)} ${edges[e].ty.toFixed(1)}`);

  if (roundTip) {
    const tip = edges[e];
    const prev = edges[e - 1];
    const tdx = tip.cx - prev.cx;
    const tdy = tip.cy - prev.cy;
    const tLen = Math.hypot(tdx, tdy) || 1;
    const capX = tip.cx + (tdx / tLen) * (tip.r * 1.28);
    const capY = tip.cy + (tdy / tLen) * (tip.r * 1.28);
    parts.push(
      `Q ${capX.toFixed(1)} ${capY.toFixed(1)}, ${edges[e].bx.toFixed(1)} ${edges[e].by.toFixed(1)}`,
    );
  } else {
    parts.push(`L ${edges[e].bx.toFixed(1)} ${edges[e].by.toFixed(1)}`);
  }

  for (let i = e - 1; i >= s; i--) {
    const prev = edges[i + 1];
    const curr = edges[i];
    const mx = (prev.bx + curr.bx) / 2;
    const my = (prev.by + curr.by) / 2;
    parts.push(`Q ${prev.bx.toFixed(1)} ${prev.by.toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`);
  }
  parts.push(`L ${edges[s].bx.toFixed(1)} ${edges[s].by.toFixed(1)} Z`);

  const hlParts: string[] = [];
  for (let i = s; i <= e; i++) {
    hlParts.push(
      `${i === s ? "M" : "L"} ${edges[i].hx.toFixed(1)} ${edges[i].hy.toFixed(1)}`,
    );
  }

  const cups: SuctionCup[] = [];
  for (let i = s + 2; i <= e - 1; i += cupStep) {
    const pt = edges[i];
    if (pt.r >= 4.2) {
      cups.push({
        cx: pt.cx - pt.nx * (pt.r * 0.64),
        cy: pt.cy - pt.ny * (pt.r * 0.64),
        rx: Math.max(2.0, pt.r * 0.34),
        ry: Math.max(1.25, pt.r * 0.19),
        angle: pt.angle,
      });
    }
  }

  return {
    bodyPath: parts.join(" "),
    highlightPath: hlParts.join(" "),
    cups,
  };
}

/**
 * Trunca a espinha unificada em um comprimento fracionário (0..1) e afila organicamente a ponta livre.
 */
function truncateUnifiedSpine(full: SpineSample[], activeCount: number): SpineSample[] {
  const clamped = Math.max(0, Math.min(full.length, activeCount));
  const whole = Math.floor(clamped);
  const frac = clamped - whole;
  if (whole < 2) return [];

  const sliced: SpineSample[] = full.slice(0, whole).map((p) => ({ ...p }));
  if (frac > 0.02 && whole < full.length) {
    const a = full[whole - 1];
    const b = full[whole];
    sliced.push({
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      r: a.r + (b.r - a.r) * frac,
      layer: b.layer,
    });
  }

  // Afila suavemente os últimos pontos para a ponta do tentáculo parecer sempre orgânica e contínua
  const tailLen = Math.min(7, Math.floor(sliced.length * 0.25));
  for (let i = 0; i < tailLen; i++) {
    const idx = sliced.length - 1 - i;
    const u = 1 - i / Math.max(1, tailLen); // 1 na ponta, 0 no início do afilamento
    sliced[idx].r = Math.max(2.2, sliced[idx].r * (1 - u * u * 0.62));
  }

  return sliced;
}

export function StartupIntroOverlay({
  active,
  pillHomeRect,
  onPillTransform,
  onRevealMascot,
  onComplete,
}: StartupIntroOverlayProps) {
  // Camada traseira (z-[5]) — braço principal + cruzamento atrás da pílula
  const backPath1Ref = useRef<SVGPathElement | null>(null);
  const backHl1Ref = useRef<SVGPathElement | null>(null);
  const backPath2Ref = useRef<SVGPathElement | null>(null);
  const backHl2Ref = useRef<SVGPathElement | null>(null);
  const backCupsRef = useRef<SVGGElement | null>(null);

  // Camada frontal (z-30) — laços enrolados na frente da pílula + sombra recortada estritamente na pílula
  const frontShadow1Ref = useRef<SVGPathElement | null>(null);
  const frontShadow2Ref = useRef<SVGPathElement | null>(null);
  const frontPath1Ref = useRef<SVGPathElement | null>(null);
  const frontHl1Ref = useRef<SVGPathElement | null>(null);
  const frontPath2Ref = useRef<SVGPathElement | null>(null);
  const frontHl2Ref = useRef<SVGPathElement | null>(null);
  const frontCupsRef = useRef<SVGGElement | null>(null);
  const pillClipRectRef = useRef<SVGRectElement | null>(null);

  const onPillTransformRef = useRef(onPillTransform);
  const onRevealMascotRef = useRef(onRevealMascot);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onPillTransformRef.current = onPillTransform;
    onRevealMascotRef.current = onRevealMascot;
    onCompleteRef.current = onComplete;
  }, [onPillTransform, onRevealMascot, onComplete]);

  useEffect(() => {
    if (!active || !pillHomeRect) return;

    const pillLeft = pillHomeRect.left;
    const pillTop = pillHomeRect.top;
    const pillW = pillHomeRect.width;
    const pillH = pillHomeRect.height;
    const pillCenterY = pillTop + pillH / 2;

    const originX = -38;
    const originY = pillCenterY + 14;
    const offscreenOffsetX = -(pillLeft + pillW + 52);

    const startTime = performance.now();
    let rafId = 0;
    let avatarRevealed = false;
    let completed = false;

    const updateCups = (group: SVGGElement | null, cups: SuctionCup[]) => {
      if (!group) return;
      const children = group.children;
      for (let i = 0; i < children.length; i++) {
        const el = children[i] as SVGEllipseElement;
        const cup = cups[i];
        if (cup) {
          el.setAttribute("cx", cup.cx.toFixed(1));
          el.setAttribute("cy", cup.cy.toFixed(1));
          el.setAttribute("rx", cup.rx.toFixed(1));
          el.setAttribute("ry", cup.ry.toFixed(1));
          el.setAttribute(
            "transform",
            `rotate(${cup.angle.toFixed(1)} ${cup.cx.toFixed(1)} ${cup.cy.toFixed(1)})`,
          );
          el.setAttribute("opacity", "0.84");
        } else {
          el.setAttribute("opacity", "0");
        }
      }
    };

    const clearAll = () => {
      backPath1Ref.current?.setAttribute("d", "");
      backHl1Ref.current?.setAttribute("d", "");
      backPath2Ref.current?.setAttribute("d", "");
      backHl2Ref.current?.setAttribute("d", "");
      frontShadow1Ref.current?.setAttribute("d", "");
      frontShadow2Ref.current?.setAttribute("d", "");
      frontPath1Ref.current?.setAttribute("d", "");
      frontHl1Ref.current?.setAttribute("d", "");
      frontPath2Ref.current?.setAttribute("d", "");
      frontHl2Ref.current?.setAttribute("d", "");
      updateCups(backCupsRef.current, []);
      updateCups(frontCupsRef.current, []);
    };

    const makeToWorld = (px: number, py: number, rotDeg: number) => {
      const cx = pillLeft + px + pillW / 2;
      const cy = pillTop + py + pillH / 2;
      const rad = (rotDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      return (lx: number, ly: number) => {
        const dx = lx - pillW / 2;
        const dy = ly - pillH / 2;
        return {
          x: cx + dx * cos - dy * sin,
          y: cy + dx * sin + dy * cos,
        };
      };
    };

    /**
     * Constrói UMA ÚNICA espinha C¹ contínua desde a borda esquerda até a ponta enrolada na pílula,
     * com transições tangenciais suaves entre braço -> laço 1 -> verso -> laço 2 -> ponta.
     */
    const buildFullUnifiedSpine = (
      px: number,
      py: number,
      rot: number,
      wavePhase: number,
      waveAmp: number,
      curlWiggle: number,
    ): {
      samples: SpineSample[];
      armCount: number;
    } => {
      const toWorld = makeToWorld(px, py, rot);

      // Pontos de controle com tangentes C¹ contínuas em todas as transições (topo/base da pílula)
      const pEntry = toWorld(38, -2);
      const pArmP0 = { x: originX, y: originY };
      const armSpan = Math.max(40, pEntry.x - originX);
      const pArmP1 = { x: originX + armSpan * 0.38, y: originY + Math.sin(wavePhase) * waveAmp };
      // Tangente de chegada do braço curva suavemente para cima-direita e mergulha no Laço 1 sem quina!
      const pArmP2 = toWorld(14, -18 + Math.cos(wavePhase) * (waveAmp * 0.45));

      // Laço 1 (frente da pílula): continua exatamente a tangente de chegada de pArmP2 -> pEntry!
      const pC1P1 = toWorld(50, 6);
      const pC1P2 = toWorld(60, 24);
      const pC1Bot = toWorld(72, pillH + 2);

      // Cruzamento traseiro (atrás da pílula): continua exatamente a tangente de saída de pC1Bot!
      const pBackP1 = toWorld(84, pillH + 10);
      const pBackP2 = toWorld(94, -10);
      const pC2Top = toWorld(108, -2);

      // Laço 2 (frente da pílula): continua exatamente a tangente de saída de pC2Top!
      const pC2P1 = toWorld(118, 6);
      const pC2P2 = toWorld(126, 24);
      const pC2Bot = toWorld(138, pillH + 2);

      // Ponta viva curvada (frente): continua exatamente a tangente de saída de pC2Bot!
      const pTipP1 = toWorld(150, pillH + 10);
      const pTipP2 = toWorld(162, pillH + 2 + curlWiggle * 0.5);
      const pTipEnd = toWorld(164, pillH - 9 + curlWiggle);

      const samples: SpineSample[] = [];

      // Trecho 1: Braço principal (z-[5]) — 22 amostras
      const armSteps = 22;
      for (let i = 0; i <= armSteps; i++) {
        const s = i / armSteps;
        const pos = evalCubicBezier(pArmP0, pArmP1, pArmP2, pEntry, s);
        const env = Math.sin(s * Math.PI);
        const subtleWave = Math.sin(s * Math.PI * 2 - wavePhase) * (waveAmp * 0.35) * env;
        const r = 21 + (10.4 - 21) * Math.pow(s, 0.85) + 1.2 * env;
        samples.push({ x: pos.x, y: pos.y + subtleWave, r, layer: "back" });
      }
      const armCount = samples.length;

      // Trecho 2: Laço 1 frontal (z-30) — 14 amostras
      const c1Steps = 14;
      for (let i = 1; i <= c1Steps; i++) {
        const s = i / c1Steps;
        const pos = evalCubicBezier(pEntry, pC1P1, pC1P2, pC1Bot, s);
        const r = 10.4 + (9.0 - 10.4) * s;
        samples.push({ x: pos.x, y: pos.y, r, layer: "front" });
      }

      // Trecho 3: Cruzamento traseiro (z-[5]) — 12 amostras
      const backSteps = 12;
      for (let i = 1; i <= backSteps; i++) {
        const s = i / backSteps;
        const pos = evalCubicBezier(pC1Bot, pBackP1, pBackP2, pC2Top, s);
        const r = 9.0 + (7.8 - 9.0) * s;
        samples.push({ x: pos.x, y: pos.y, r, layer: "back" });
      }

      // Trecho 4: Laço 2 frontal (z-30) — 13 amostras
      const c2Steps = 13;
      for (let i = 1; i <= c2Steps; i++) {
        const s = i / c2Steps;
        const pos = evalCubicBezier(pC2Top, pC2P1, pC2P2, pC2Bot, s);
        const r = 7.8 + (6.3 - 7.8) * s;
        samples.push({ x: pos.x, y: pos.y, r, layer: "front" });
      }

      // Trecho 5: Ponta curvada viva (z-30) — 10 amostras
      const tipSteps = 10;
      for (let i = 1; i <= tipSteps; i++) {
        const s = i / tipSteps;
        const pos = evalCubicBezier(pC2Bot, pTipP1, pTipP2, pTipEnd, s);
        const r = 6.3 + (2.3 - 6.3) * Math.pow(s, 0.9);
        samples.push({ x: pos.x, y: pos.y, r, layer: "front" });
      }

      return { samples, armCount };
    };

    /**
     * Renderiza uma espinha unificada separando em trechos back (z-[5]) e front (z-30)
     * com sobreposição contínua nas bordas da pílula para parecer 100% uma peça única.
     */
    const renderUnifiedSpine = (
      samples: SpineSample[],
      px: number,
      py: number,
      rot: number,
    ) => {
      // Atualiza o clipPath da sombra de contato para acompanhar exatamente a pílula
      if (pillClipRectRef.current) {
        const cx = pillLeft + px + pillW / 2;
        const cy = pillTop + py + pillH / 2;
        pillClipRectRef.current.setAttribute("x", (pillLeft + px).toFixed(1));
        pillClipRectRef.current.setAttribute("y", (pillTop + py).toFixed(1));
        pillClipRectRef.current.setAttribute("width", pillW.toFixed(1));
        pillClipRectRef.current.setAttribute("height", pillH.toFixed(1));
        pillClipRectRef.current.setAttribute(
          "transform",
          `rotate(${rot.toFixed(2)} ${cx.toFixed(1)} ${cy.toFixed(1)})`,
        );
      }

      const edges = computeUnifiedEdges(samples);
      if (edges.length < 2) {
        clearAll();
        return;
      }

      // Agrupa intervalos contíguos de 'back' e 'front' na espinha única
      const runs: Array<{ layer: "back" | "front"; start: number; end: number }> = [];
      let curLayer = edges[0].layer;
      let runStart = 0;
      for (let i = 1; i < edges.length; i++) {
        if (edges[i].layer !== curLayer) {
          runs.push({ layer: curLayer, start: runStart, end: i - 1 });
          curLayer = edges[i].layer;
          runStart = i;
        }
      }
      runs.push({ layer: curLayer, start: runStart, end: edges.length - 1 });

      const backSlices: RibbonSlice[] = [];
      const frontSlices: RibbonSlice[] = [];
      const allBackCups: SuctionCup[] = [];
      const allFrontCups: SuctionCup[] = [];

      runs.forEach((run, idx) => {
        const isLast = idx === runs.length - 1;
        // Sobreposição de 2 pontos nos trechos 'back' garante emenda invisível atrás das bordas da pílula
        const extStart = run.layer === "back" ? Math.max(0, run.start - 2) : Math.max(0, run.start - 1);
        const extEnd =
          run.layer === "back"
            ? Math.min(edges.length - 1, run.end + 2)
            : isLast
              ? run.end
              : Math.min(edges.length - 1, run.end + 1);

        const slice = buildSliceFromUnifiedEdges(
          edges,
          extStart,
          extEnd,
          isLast,
          run.layer === "back" ? 3 : 4,
        );

        if (run.layer === "back") {
          backSlices.push(slice);
          allBackCups.push(...slice.cups);
        } else {
          frontSlices.push(slice);
          allFrontCups.push(...slice.cups);
        }
      });

      backPath1Ref.current?.setAttribute("d", backSlices[0]?.bodyPath ?? "");
      backHl1Ref.current?.setAttribute("d", backSlices[0]?.highlightPath ?? "");
      backPath2Ref.current?.setAttribute("d", backSlices[1]?.bodyPath ?? "");
      backHl2Ref.current?.setAttribute("d", backSlices[1]?.highlightPath ?? "");
      updateCups(backCupsRef.current, allBackCups);

      frontShadow1Ref.current?.setAttribute("d", frontSlices[0]?.bodyPath ?? "");
      frontPath1Ref.current?.setAttribute("d", frontSlices[0]?.bodyPath ?? "");
      frontHl1Ref.current?.setAttribute("d", frontSlices[0]?.highlightPath ?? "");

      frontShadow2Ref.current?.setAttribute("d", frontSlices[1]?.bodyPath ?? "");
      frontPath2Ref.current?.setAttribute("d", frontSlices[1]?.bodyPath ?? "");
      frontHl2Ref.current?.setAttribute("d", frontSlices[1]?.highlightPath ?? "");
      updateCups(frontCupsRef.current, allFrontCups);
    };

    const tick = (now: number) => {
      const t = (now - startTime) / 1000;

      // Mesma coreografia (~3.92s):
      // 0.00 - 1.50s: Ato 1 — Tentáculo único contínuo traz a pílula enrolando da esquerda até o centro
      // 1.50 - 2.48s: Ato 2 — Desenrola progressivamente ao longo da espiral contínua assentando a pílula
      // 2.48 - 3.22s: Ato 3 — Recolhe fluidamente de volta para a borda esquerda
      // 3.22 - 3.92s: Ato 4 — Surge o avatar no lugar dele!

      if (t < 2.48) {
        let px = 0;
        let py = 0;
        let rot = 0;
        let sx = 1;
        let sy = 1;
        let wrapAmount = 1;
        let waveAmp = 11;
        let curlWiggle = 0;

        if (t < 1.5) {
          const u = Math.min(1, t / 1.5);
          const carryEase = easeOutBackSoft(u);
          px = offscreenOffsetX * (1 - carryEase);
          py = Math.sin(u * Math.PI) * 9 - Math.sin(u * Math.PI * 2) * 2.5 * (1 - u);
          rot = -7.5 * Math.pow(1 - u, 1.4) + Math.sin(u * Math.PI * 1.5) * 2.2 * (1 - u * 0.7);
          const wrapIn = Math.min(1, t / 0.58);
          wrapAmount = 0.42 + 0.58 * easeOutCubic(wrapIn);
          waveAmp = 12 * (1 - u * 0.35);
          curlWiggle = Math.sin(t * 5.2) * 4.5;
        } else {
          const u = easeInOutCubic((t - 1.5) / 0.98);
          wrapAmount = Math.max(0, 1 - u);

          const unrollFriction = Math.sin(u * Math.PI * 2) * (1 - u);
          const settleBump = Math.sin(Math.min(1, u * 1.6) * Math.PI);
          px = -unrollFriction * 2.2;
          py = settleBump * 1.8;
          rot = -unrollFriction * 1.8;
          sx = 1 + settleBump * 0.018;
          sy = 1 - settleBump * 0.032;
          waveAmp = 8 + u * 5;
          curlWiggle = Math.sin(t * 7.5) * 3.5;
        }

        onPillTransformRef.current({ x: px, y: py, rotate: rot, scaleX: sx, scaleY: sy });

        const { samples, armCount } = buildFullUnifiedSpine(
          px,
          py,
          rot,
          t * 4.4,
          waveAmp,
          curlWiggle,
        );
        const wrapSampleCount = samples.length - armCount;
        const activeCount = armCount + wrapSampleCount * wrapAmount;
        const activeSamples = truncateUnifiedSpine(samples, activeCount);
        renderUnifiedSpine(activeSamples, px, py, rot);
      } else if (t < 3.22) {
        // ATO 3: Tentáculo recolhe fluidamente em onda de volta para a borda esquerda
        const u = easeInOutCubic((t - 2.48) / 0.74);
        onPillTransformRef.current({ x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 });

        const startTipX = pillLeft + 38;
        const startTipY = pillTop - 2;
        const tipX = startTipX + (originX - startTipX) * u;
        const tipY = startTipY + (originY - startTipY) * u + Math.sin(u * Math.PI) * 18;

        const span = Math.hypot(tipX - originX, tipY - originY);
        if (span < 8) {
          clearAll();
        } else {
          const steps = 20;
          const samples: SpineSample[] = [];
          const amp = 14 * (1 - u * 0.8);
          for (let i = 0; i <= steps; i++) {
            const s = i / steps;
            const smoothS = s * s * (3 - 2 * s);
            const x = originX + (tipX - originX) * s;
            const env = Math.sin(s * Math.PI);
            const y =
              originY +
              (tipY - originY) * smoothS +
              Math.sin(s * Math.PI * 2 - t * 6.2) * amp * env;
            const r = 21 + (9.4 - 21) * Math.pow(s, 0.85) + 1.2 * env;
            samples.push({ x, y, r, layer: "back" });
          }
          const tapered = truncateUnifiedSpine(samples, samples.length);
          renderUnifiedSpine(tapered, 0, 0, 0);
        }
      } else {
        // ATO 4: Tentáculo sumiu na esquerda -> surge o avatar!
        clearAll();
        onPillTransformRef.current({ x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 });

        if (!avatarRevealed) {
          avatarRevealed = true;
          onRevealMascotRef.current();
        }

        if (t >= 3.92 && !completed) {
          completed = true;
          onCompleteRef.current();
          return;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [active, pillHomeRect]);

  if (!active || !pillHomeRect) return null;

  // Gradiente único em coordenadas absolutas de tela (userSpaceOnUse) compartilhado por
  // ambas as camadas (z-[5] e z-30) para garantir zero quebra de cor entre trechos!
  const gradX2 = Math.max(300, pillHomeRect.left + pillHomeRect.width + 20);

  return (
    <>
      {/* CAMADA TRASEIRA (z-[5]): braço principal + trecho cruzando atrás da pílula */}
      <svg
        className="pointer-events-none fixed inset-0 z-[5] h-full w-full overflow-visible"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient
            id="intro-unified-grad-back"
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1="0"
            x2={gradX2}
            y2="0"
          >
            <stop offset="0%" stopColor="#1D6FF2" />
            <stop offset="55%" stopColor="#267BFF" />
            <stop offset="82%" stopColor="#3B82F6" />
            <stop offset="93%" stopColor="#45B968" />
            <stop offset="100%" stopColor="#2A7FFF" />
          </linearGradient>
        </defs>

        <path
          ref={backPath2Ref}
          d=""
          fill="url(#intro-unified-grad-back)"
        />
        <path
          ref={backHl2Ref}
          d=""
          fill="none"
          stroke="rgba(255, 255, 255, 0.14)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        <path
          ref={backPath1Ref}
          d=""
          fill="url(#intro-unified-grad-back)"
          style={{ filter: "drop-shadow(0 5px 10px rgba(0, 0, 0, 0.25))" }}
        />
        <path
          ref={backHl1Ref}
          d=""
          fill="none"
          stroke="rgba(255, 255, 255, 0.28)"
          strokeWidth="3.8"
          strokeLinecap="round"
        />
        <g ref={backCupsRef}>
          {Array.from({ length: 14 }).map((_, idx) => (
            <ellipse
              key={`back-cup-${idx}`}
              cx="0"
              cy="0"
              rx="0"
              ry="0"
              opacity="0"
              fill="#93C5FD"
              stroke="#1E40AF"
              strokeWidth="0.85"
            />
          ))}
        </g>
      </svg>

      {/* CAMADA FRONTAL (z-30): laços na frente da pílula com o MESMO gradiente contínuo e sombra recortada na pílula */}
      <svg
        className="pointer-events-none fixed inset-0 z-30 h-full w-full overflow-visible"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient
            id="intro-unified-grad-front"
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1="0"
            x2={gradX2}
            y2="0"
          >
            <stop offset="0%" stopColor="#1D6FF2" />
            <stop offset="55%" stopColor="#267BFF" />
            <stop offset="82%" stopColor="#3B82F6" />
            <stop offset="93%" stopColor="#45B968" />
            <stop offset="100%" stopColor="#2A7FFF" />
          </linearGradient>

          {/* Recorta a sombra de contato dos laços estritamente sobre a pílula (nunca cria linha escura na junção do tentáculo!) */}
          <clipPath id="intro-pill-shadow-clip">
            <rect
              ref={pillClipRectRef}
              x={pillHomeRect.left}
              y={pillHomeRect.top}
              width={pillHomeRect.width}
              height={pillHomeRect.height}
              rx="18"
              ry="18"
            />
          </clipPath>
        </defs>

        {/* Sombra de contato realista projetada APENAS sobre a superfície da pílula */}
        <g clipPath="url(#intro-pill-shadow-clip)" opacity="0.45">
          <path
            ref={frontShadow1Ref}
            d=""
            fill="#000000"
            transform="translate(2, 4)"
            style={{ filter: "blur(2.5px)" }}
          />
          <path
            ref={frontShadow2Ref}
            d=""
            fill="#000000"
            transform="translate(2, 4)"
            style={{ filter: "blur(2.5px)" }}
          />
        </g>

        {/* Laço 1 e Laço 2 + ponta usando o mesmo gradiente contínuo e mesma espinha do braço */}
        <path ref={frontPath1Ref} d="" fill="url(#intro-unified-grad-front)" />
        <path
          ref={frontHl1Ref}
          d=""
          fill="none"
          stroke="rgba(255, 255, 255, 0.28)"
          strokeWidth="3.0"
          strokeLinecap="round"
        />

        <path ref={frontPath2Ref} d="" fill="url(#intro-unified-grad-front)" />
        <path
          ref={frontHl2Ref}
          d=""
          fill="none"
          stroke="rgba(255, 255, 255, 0.26)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        <g ref={frontCupsRef}>
          {Array.from({ length: 12 }).map((_, idx) => (
            <ellipse
              key={`front-cup-${idx}`}
              cx="0"
              cy="0"
              rx="0"
              ry="0"
              opacity="0"
              fill="#93C5FD"
              stroke="#1E40AF"
              strokeWidth="0.8"
            />
          ))}
        </g>
      </svg>
    </>
  );
}
