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
  /** 'front' = frente da pílula (z-30); 'back' = atrás da pílula (z-[5]) */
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
 * como uma única curva contínua.
 * Convenção de normal: quando dx > 0, (dy/len, -dx/len) aponta PARA CIMA (menor Y)
 * e (-dy/len, dx/len) aponta PARA BAIXO (maior Y, lado das ventosas).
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

    // Normal apontando para cima do tentáculo (lado do brilho)
    const nx = dy / len;
    const ny = -dx / len;
    const s = samples[i];

    edges.push({
      tx: s.x + nx * s.r,
      ty: s.y + ny * s.r,
      bx: s.x - nx * s.r,
      by: s.y - ny * s.r,
      hx: s.x + nx * (s.r * 0.45),
      hy: s.y + ny * (s.r * 0.45),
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
    const capX = tip.cx + (tdx / tLen) * (tip.r * 1.3);
    const capY = tip.cy + (tdy / tLen) * (tip.r * 1.3);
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

  // Ventosas no lado inferior (bx/by = -nx/-ny)
  const cups: SuctionCup[] = [];
  for (let i = s + 2; i <= e - 2; i += cupStep) {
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
 * Trunca a espinha unificada em um comprimento fracionário e afila organicamente a ponta livre.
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

  const tailLen = Math.min(7, Math.floor(sliced.length * 0.24));
  for (let i = 0; i < tailLen; i++) {
    const idx = sliced.length - 1 - i;
    const u = 1 - i / Math.max(1, tailLen);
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
  // Camada traseira (z-[5]): APENAS o trecho que passa atrás da pílula (com emendas em área aberta fora da pílula)
  const backBodyRef = useRef<SVGPathElement | null>(null);
  const backHlRef = useRef<SVGPathElement | null>(null);
  const backCupsRef = useRef<SVGGElement | null>(null);

  // Camada frontal (z-30):
  // - frontPath1 = Braço completo + Laço 1 como UMA ÚNICA CURVA SEM EMENDA!
  // - frontPath2 = Laço 2 + ponta viva enrolada (começando na crista acima da pílula, 100% fora da pílula!)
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
    const originY = pillCenterY + 12;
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
      backBodyRef.current?.setAttribute("d", "");
      backHlRef.current?.setAttribute("d", "");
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
     * Geometria sem cortes:
     * 1) Braço + Laço 1 estão TODOS em `layer: "front"` (UMA ÚNICA CURVA sem nenhuma junção!).
     * 2) A transição front -> back acontece no vale ABAIXO da pílula (ly = pillH + 10, tangente horizontal),
     *    onde 100% da espessura do tentáculo está abaixo da pílula (zero pixels da pílula cortam a junção!).
     * 3) A transição back -> front acontece na crista ACIMA da pílula (ly = -9.5, tangente horizontal),
     *    onde 100% da espessura do tentáculo está acima da pílula (zero pixels da pílula cortam a junção!).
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

      // Chegada do braço sobre a borda superior esquerda da pílula (todo em 'front' -> zero emenda!)
      const pEntry = toWorld(36, -6);
      const pArmP0 = { x: originX, y: originY };
      const armSpan = Math.max(40, pEntry.x - originX);
      const pArmP1 = { x: originX + armSpan * 0.42, y: originY + Math.sin(wavePhase) * waveAmp };
      const pArmP2 = toWorld(14, -14 + Math.cos(wavePhase) * (waveAmp * 0.35));

      // Laço 1 (front): desce suavemente pela frente da pílula até o vale ABAIXO da pílula (ly = pillH + 10)
      const pC1P1 = toWorld(50, -1);
      const pC1P2 = toWorld(58, pillH + 10);
      const pBottomTrough = toWorld(74, pillH + 10); // tangente 100% horizontal fora da pílula!

      // Cruzamento traseiro (back): sobe por trás da pílula do vale inferior até a crista ACIMA da pílula (ly = -9.5)
      const pBackP1 = toWorld(90, pillH + 10);
      const pBackP2 = toWorld(92, -9.5);
      const pTopCrest = toWorld(108, -9.5); // tangente 100% horizontal fora da pílula!

      // Laço 2 (front): desce pela frente da pílula até a base direita
      const pC2P1 = toWorld(122, -9.5);
      const pC2P2 = toWorld(126, pillH + 8);
      const pC2Bot = toWorld(142, pillH + 7);

      // Ponta viva curvada (front): continua suavemente para cima/direita
      const pTipP1 = toWorld(154, pillH + 6);
      const pTipP2 = toWorld(162, pillH - 2 + curlWiggle * 0.5);
      const pTipEnd = toWorld(163, pillH - 12 + curlWiggle);

      const samples: SpineSample[] = [];

      // Trecho 1: Braço principal ('front' contínuo com o Laço 1!) — 24 amostras
      const armSteps = 24;
      for (let i = 0; i <= armSteps; i++) {
        const s = i / armSteps;
        const pos = evalCubicBezier(pArmP0, pArmP1, pArmP2, pEntry, s);
        const env = Math.sin(s * Math.PI);
        const subtleWave = Math.sin(s * Math.PI * 2 - wavePhase) * (waveAmp * 0.32) * env;
        const r = 20.5 + (9.6 - 20.5) * Math.pow(s, 0.85) + 1.1 * env;
        samples.push({ x: pos.x, y: pos.y + subtleWave, r, layer: "front" });
      }
      const armCount = samples.length;

      // Trecho 2: Laço 1 frontal ('front', continuação direta do braço!) — 16 amostras
      const c1Steps = 16;
      for (let i = 1; i <= c1Steps; i++) {
        const s = i / c1Steps;
        const pos = evalCubicBezier(pEntry, pC1P1, pC1P2, pBottomTrough, s);
        const r = 9.6 + (8.4 - 9.6) * s;
        samples.push({ x: pos.x, y: pos.y, r, layer: "front" });
      }

      // Trecho 3: Cruzamento traseiro ('back', atrás da pílula) — 16 amostras
      const backSteps = 16;
      for (let i = 1; i <= backSteps; i++) {
        const s = i / backSteps;
        const pos = evalCubicBezier(pBottomTrough, pBackP1, pBackP2, pTopCrest, s);
        const r = 8.4 + (7.5 - 8.4) * s;
        samples.push({ x: pos.x, y: pos.y, r, layer: "back" });
      }

      // Trecho 4: Laço 2 frontal ('front') — 15 amostras
      const c2Steps = 15;
      for (let i = 1; i <= c2Steps; i++) {
        const s = i / c2Steps;
        const pos = evalCubicBezier(pTopCrest, pC2P1, pC2P2, pC2Bot, s);
        const r = 7.5 + (6.0 - 7.5) * s;
        samples.push({ x: pos.x, y: pos.y, r, layer: "front" });
      }

      // Trecho 5: Ponta viva curvada ('front') — 10 amostras
      const tipSteps = 10;
      for (let i = 1; i <= tipSteps; i++) {
        const s = i / tipSteps;
        const pos = evalCubicBezier(pC2Bot, pTipP1, pTipP2, pTipEnd, s);
        const r = 6.0 + (2.2 - 6.0) * Math.pow(s, 0.9);
        samples.push({ x: pos.x, y: pos.y, r, layer: "front" });
      }

      return { samples, armCount };
    };

    const renderUnifiedSpine = (
      samples: SpineSample[],
      px: number,
      py: number,
      rot: number,
    ) => {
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
        // Sobreposição de 2 pontos em zona aberta (acima/abaixo da pílula) -> emenda 100% invisível!
        const extStart = run.start === 0 ? 0 : Math.max(0, run.start - 2);
        const extEnd = isLast ? run.end : Math.min(edges.length - 1, run.end + 1);

        const slice = buildSliceFromUnifiedEdges(
          edges,
          extStart,
          extEnd,
          isLast,
          run.layer === "back" ? 4 : 3,
        );

        if (run.layer === "back") {
          backSlices.push(slice);
          allBackCups.push(...slice.cups);
        } else {
          frontSlices.push(slice);
          allFrontCups.push(...slice.cups);
        }
      });

      backBodyRef.current?.setAttribute("d", backSlices[0]?.bodyPath ?? "");
      backHlRef.current?.setAttribute("d", backSlices[0]?.highlightPath ?? "");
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

        const startTipX = pillLeft + 36;
        const startTipY = pillTop - 6;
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
            const r = 20.5 + (9.2 - 20.5) * Math.pow(s, 0.85) + 1.1 * env;
            samples.push({ x, y, r, layer: "front" });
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

  // Gradiente único em coordenadas absolutas (userSpaceOnUse) idêntico nas camadas traseira e frontal
  const gradX2 = Math.max(300, pillHomeRect.left + pillHomeRect.width + 20);

  return (
    <>
      {/* CAMADA TRASEIRA (z-[5]): apenas o trecho passando por trás da pílula */}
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

        <path ref={backBodyRef} d="" fill="url(#intro-unified-grad-back)" />
        <path
          ref={backHlRef}
          d=""
          fill="none"
          stroke="rgba(255, 255, 255, 0.28)"
          strokeWidth="3.0"
          strokeLinecap="round"
        />
        <g ref={backCupsRef}>
          {Array.from({ length: 8 }).map((_, idx) => (
            <ellipse
              key={`back-cup-${idx}`}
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

      {/* CAMADA FRONTAL (z-30): braço + Laço 1 contínuo e Laço 2 + ponta, com sombra recortada na pílula */}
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

          {/* Recorta a sombra de contato estritamente sobre a pílula */}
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

        {/* Sombra de contato realista projetada APENAS sobre a pílula */}
        <g clipPath="url(#intro-pill-shadow-clip)" opacity="0.42">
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

        {/* Braço + Laço 1 como um único path contínuo (zero emenda na entrada da pílula!) */}
        <path ref={frontPath1Ref} d="" fill="url(#intro-unified-grad-front)" />
        <path
          ref={frontHl1Ref}
          d=""
          fill="none"
          stroke="rgba(255, 255, 255, 0.28)"
          strokeWidth="3.2"
          strokeLinecap="round"
        />

        {/* Laço 2 + ponta curvada (emenda invisível na crista acima da pílula) */}
        <path ref={frontPath2Ref} d="" fill="url(#intro-unified-grad-front)" />
        <path
          ref={frontHl2Ref}
          d=""
          fill="none"
          stroke="rgba(255, 255, 255, 0.28)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        <g ref={frontCupsRef}>
          {Array.from({ length: 22 }).map((_, idx) => (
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
