import { AnimatePresence, motion } from "framer-motion";

export type ClickAnimation =
  | "hide_peek"
  | "ink_puff"
  | "camouflage"
  | "blow_bubbles"
  | "levitate_pill"
  | "yawn_stretch";

interface MascotParticlesProps {
  activeAnim: ClickAnimation | null;
  effectKey: number;
  celebrating: boolean;
  celebrationKey: number;
  isThinking: boolean;
  isSleeping: boolean;
  levitatingAura?: boolean;
}

export function MascotParticles({
  activeAnim,
  effectKey,
  celebrating,
  celebrationKey,
  isThinking,
  isSleeping,
  levitatingAura = false,
}: MascotParticlesProps) {
  return (
    <AnimatePresence>
      {/* Nuvens de tinta no susto fofo */}
      {activeAnim === "ink_puff" && (
        <motion.div
          key={`ink-${effectKey}`}
          className="pointer-events-none absolute inset-0 overflow-visible"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {[
            { tx: -24, ty: 14, size: 9 },
            { tx: 22, ty: 18, size: 8 },
            { tx: -14, ty: 28, size: 7 },
            { tx: 12, ty: 26, size: 6 },
          ].map((p, idx) => (
            <motion.span
              key={idx}
              initial={{ opacity: 0.85, x: 0, y: 8, scale: 0.35 }}
              animate={{
                opacity: [0.85, 0.6, 0],
                x: p.tx,
                y: p.ty,
                scale: [0.35, 1.25, 1.5],
              }}
              transition={{ duration: 0.65, ease: "easeOut" }}
              style={{ width: p.size, height: p.size }}
              className="absolute left-1/2 top-1/2 rounded-full bg-indigo-950/75 blur-[0.5px]"
            />
          ))}
        </motion.div>
      )}

      {/* Bolhas de sabão sopradas para cima que sobem em zig-zag e estouram */}
      {activeAnim === "blow_bubbles" && (
        <motion.div
          key={`blow-bubbles-${effectKey}`}
          className="pointer-events-none absolute inset-0 overflow-visible"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {[
            { xPath: [0, -7, -2, -10], yEnd: -34, size: 8.5, delay: 0.32, dur: 1.55 },
            { xPath: [2, 8, 4, 11], yEnd: -28, size: 6.5, delay: 0.52, dur: 1.35 },
            { xPath: [-2, -11, -6, -15], yEnd: -22, size: 5.5, delay: 0.72, dur: 1.2 },
            { xPath: [0, 5, -1, 4], yEnd: -30, size: 7, delay: 0.92, dur: 1.25 },
          ].map((b, idx) => (
            <motion.span
              key={idx}
              initial={{ opacity: 0, x: 0, y: 2, scale: 0.2 }}
              animate={{
                opacity: [0, 0.9, 0.9, 0],
                x: b.xPath,
                y: [2, b.yEnd * 0.45, b.yEnd * 0.85, b.yEnd],
                scale: [0.2, 0.95, 1.15, 1.45],
              }}
              transition={{
                duration: b.dur,
                delay: b.delay,
                times: [0, 0.25, 0.85, 1],
                ease: "easeOut",
              }}
              style={{ width: b.size, height: b.size }}
              className="absolute left-1/2 top-1/2 rounded-full border border-sky-300/90 bg-gradient-to-br from-white/75 via-sky-200/35 to-blue-400/20"
            />
          ))}
        </motion.div>
      )}

      {/* Estrelinhas comemorativas ao concluir tarefa */}
      {celebrating && (
        <motion.div
          key={`celebrate-${celebrationKey}`}
          className="pointer-events-none absolute inset-0 overflow-visible"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {[
            { tx: -20, ty: -18, color: "#5CCB4E", delay: 0 },
            { tx: 18, ty: -20, color: "#3B82F6", delay: 0.06 },
            { tx: -24, ty: 2, color: "#E94B4E", delay: 0.1 },
            { tx: 22, ty: -2, color: "#FBBF24", delay: 0.14 },
          ].map((s, idx) => (
            <motion.svg
              key={idx}
              viewBox="0 0 12 12"
              width="9"
              height="9"
              initial={{ opacity: 0, x: 0, y: 0, scale: 0.2, rotate: 0 }}
              animate={{
                opacity: [0, 1, 1, 0],
                x: [0, s.tx * 0.75, s.tx],
                y: [0, s.ty * 0.8, s.ty],
                scale: [0.2, 1.15, 0.5],
                rotate: [0, 60, 110],
              }}
              transition={{ duration: 1.05, delay: s.delay, ease: "easeOut" }}
              className="absolute left-1/2 top-1/2"
            >
              <path
                d="M6 0 L7.4 4.6 L12 6 L7.4 7.4 L6 12 L4.6 7.4 L0 6 L4.6 4.6 Z"
                fill={s.color}
              />
            </motion.svg>
          ))}
        </motion.div>
      )}

      {/* Bolinhas de pensamento (status Pensando / Pesquisando) */}
      {isThinking && !activeAnim && (
        <motion.div
          key="thinking-dots"
          className="pointer-events-none absolute -top-3 -left-2 flex items-end gap-0.5"
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -2 }}
        >
          {[
            { size: 3.5, delay: 0 },
            { size: 5, delay: 0.25 },
            { size: 6.5, delay: 0.5 },
          ].map((d, idx) => (
            <motion.span
              key={idx}
              animate={{
                opacity: [0.35, 0.95, 0.35],
                y: [0, -2.5, 0],
              }}
              transition={{
                duration: 1.5,
                delay: d.delay,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ width: d.size, height: d.size }}
              className="rounded-full bg-sky-400/85 shadow-[0_0_4px_rgba(56,189,248,0.45)]"
            />
          ))}
        </motion.div>
      )}

      {/* Ondas sutis de energia antigravidade saindo do tentáculo direito durante a levitação */}
      {activeAnim === "levitate_pill" && levitatingAura && (
        <motion.div
          key={`levitate-energy-${effectKey}`}
          className="pointer-events-none absolute -right-3 top-2 w-6 h-6 overflow-visible"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.18 } }}
        >
          {[0, 0.45, 0.9].map((delay, idx) => (
            <motion.span
              key={idx}
              initial={{ opacity: 0, scale: 0.35, x: 0 }}
              animate={{
                opacity: [0, 0.75, 0],
                scale: [0.35, 1.35, 1.8],
                x: [0, 8, 16],
              }}
              transition={{
                duration: 1.25,
                delay,
                repeat: Infinity,
                ease: "easeOut",
              }}
              className="absolute left-0 top-1.5 w-3.5 h-3.5 rounded-full border border-sky-400/80 shadow-[0_0_6px_rgba(56,189,248,0.55)]"
            />
          ))}
        </motion.div>
      )}

      {/* Zzz flutuantes no cochilo passivo */}
      {isSleeping && !activeAnim && (
        <motion.div
          key="sleep-zzz"
          className="pointer-events-none absolute -top-2 -left-1 overflow-visible"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {[
            { label: "z", size: "8px", x: -4, delay: 0 },
            { label: "z", size: "10px", x: -10, delay: 0.7 },
            { label: "Z", size: "12px", x: -15, delay: 1.4 },
          ].map((z, idx) => (
            <motion.span
              key={idx}
              initial={{ opacity: 0, x: 0, y: 2, scale: 0.7 }}
              animate={{
                opacity: [0, 0.85, 0.7, 0],
                x: [0, z.x * 0.5, z.x],
                y: [2, -10, -22],
                scale: [0.7, 1, 1.08],
              }}
              transition={{
                duration: 2.2,
                delay: z.delay,
                repeat: Infinity,
                ease: "easeOut",
              }}
              style={{ fontSize: z.size }}
              className="absolute font-semibold text-sky-400/90 select-none leading-none"
            >
              {z.label}
            </motion.span>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface PillGripTentaclesProps {
  active: boolean;
  x: number;
}

export function PillGripTentacles({ active, x }: PillGripTentaclesProps) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          key="pill-grip-tentacles"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
          style={{ left: x - 4, top: -5 }}
          className="pointer-events-none absolute z-20 w-[52px] h-[20px]"
        >
          <svg
            viewBox="0 0 46 18"
            className="w-full h-full overflow-visible drop-shadow-[0_2px_2px_rgba(0,0,0,0.45)]"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="agy-grip-left" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#45B968" />
                <stop offset="55%" stopColor="#2A7FFF" />
                <stop offset="100%" stopColor="#1D6FF2" />
              </linearGradient>
              <linearGradient id="agy-grip-right" x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#DE5662" />
                <stop offset="55%" stopColor="#2A7FFF" />
                <stop offset="100%" stopColor="#1D6FF2" />
              </linearGradient>
            </defs>

            {/* Tentáculo esquerdo segurando a borda da pílula */}
            <motion.path
              d="M 3 5 C 2 1, 10 0.5, 13.5 4.5 C 15.5 7, 14.5 13.5, 10 14.2 C 6 14.8, 3.8 10.5, 3 5 Z"
              fill="url(#agy-grip-left)"
              initial={{ y: -6, scaleY: 0.4, opacity: 0 }}
              animate={{ y: 0, scaleY: 1, opacity: 1 }}
              exit={{ y: -5, scaleY: 0.4, opacity: 0 }}
              transition={{ type: "spring", stiffness: 460, damping: 20, delay: 0 }}
              style={{ transformOrigin: "8px 4px" }}
            />

            {/* Tentáculo direito segurando a borda da pílula */}
            <motion.path
              d="M 43 5 C 44 1, 36 0.5, 32.5 4.5 C 30.5 7, 31.5 13.5, 36 14.2 C 40 14.8, 42.2 10.5, 43 5 Z"
              fill="url(#agy-grip-right)"
              initial={{ y: -6, scaleY: 0.4, opacity: 0 }}
              animate={{ y: 0, scaleY: 1, opacity: 1 }}
              exit={{ y: -5, scaleY: 0.4, opacity: 0 }}
              transition={{ type: "spring", stiffness: 460, damping: 20, delay: 0.11 }}
              style={{ transformOrigin: "38px 4px" }}
            />
          </svg>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface PillLevitationAuraProps {
  active: boolean;
}

export function PillLevitationAura({ active }: PillLevitationAuraProps) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          key="pill-levitation-aura"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          className="pointer-events-none absolute -inset-2 overflow-visible"
        >
          {/* Halo sutil de campo antigravidade ao redor da pílula */}
          <motion.div
            animate={{
              opacity: [0.28, 0.52, 0.28],
              scale: [0.98, 1.03, 0.98],
            }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
            className="absolute inset-1 rounded-[22px] ring-1 ring-sky-400/50 shadow-[0_0_18px_rgba(59,130,246,0.35)]"
          />

          {/* Partículas flutuando para cima em gravidade zero */}
          {[
            { left: "14%", delay: 0, size: 4, color: "#60A5FA" },
            { left: "38%", delay: 0.4, size: 3.5, color: "#4ADE80" },
            { left: "66%", delay: 0.2, size: 4, color: "#38BDF8" },
            { left: "86%", delay: 0.7, size: 3.5, color: "#F87171" },
          ].map((p, idx) => (
            <motion.span
              key={idx}
              style={{ left: p.left, width: p.size, height: p.size, backgroundColor: p.color }}
              initial={{ opacity: 0, y: 12, scale: 0.5 }}
              animate={{
                opacity: [0, 0.85, 0],
                y: [14, -6, -18],
                scale: [0.5, 1, 0.4],
              }}
              transition={{
                duration: 1.4,
                delay: p.delay,
                repeat: Infinity,
                ease: "easeOut",
              }}
              className="absolute bottom-0 rounded-full blur-[0.3px]"
            />
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
