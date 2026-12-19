import React from "react";

interface FormattedMessageProps {
  content: string;
  onOpenFile?: (path: string) => void;
}

/**
 * Renderiza formatação inline de Markdown:
 * **negrito**, __negrito__, *itálico*, _itálico_, `código inline`, ~~tachado~~ e [links](url).
 */
function renderInline(
  text: string,
  keyPrefix: string,
  onOpenFile?: (path: string) => void,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Ordem importa: código inline e links primeiro, depois **negrito**, ~~tachado~~, *itálico*
  const tokenRegex =
    /(`[^`\n]+`|\[[^\]]+\]\([^)\s]+\)|\*\*[^*\n]+?\*\*|__[^_\n]+?__|~~[^~\n]+?~~|\*[^*\n]+?\*)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const k = `${keyPrefix}-${idx++}`;

    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={k}
          className="px-1 py-[1px] rounded-md bg-white/[0.08] font-mono text-[11px] agy-text break-words"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (href.startsWith("file://") && onOpenFile) {
          const cleanPath = decodeURIComponent(
            href.replace(/^file:\/\//, "").replace(/#.*$/, ""),
          );
          nodes.push(
            <button
              key={k}
              type="button"
              onClick={() => onOpenFile(cleanPath)}
              title={`Abrir ${cleanPath}`}
              className="text-[#60a5fa] hover:underline font-medium inline cursor-pointer"
            >
              {label}
            </button>,
          );
        } else {
          nodes.push(
            <span key={k} className="text-[#60a5fa] font-medium">
              {label}
            </span>,
          );
        }
      } else {
        nodes.push(token);
      }
    } else if (
      (token.startsWith("**") && token.endsWith("**")) ||
      (token.startsWith("__") && token.endsWith("__"))
    ) {
      nodes.push(
        <strong key={k} className="font-semibold agy-text">
          {renderInline(token.slice(2, -2), `${k}-b`, onOpenFile)}
        </strong>,
      );
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      nodes.push(
        <del key={k} className="opacity-70 line-through">
          {renderInline(token.slice(2, -2), `${k}-s`, onOpenFile)}
        </del>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={k} className="italic">
          {renderInline(token.slice(1, -1), `${k}-i`, onOpenFile)}
        </em>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function FormattedMessage({ content, onOpenFile }: FormattedMessageProps) {
  const normalized = (content || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return (
      <p className="text-[12.5px] leading-relaxed agy-text-secondary">
        Nenhuma atualização recente.
      </p>
    );
  }

  const lines = normalized.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Bloco de código cercado (```)
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre
          key={`b-${blockKey++}`}
          className="rounded-xl bg-black/35 border border-white/[0.06] px-2.5 py-2 text-[11px] leading-relaxed font-mono agy-text-secondary overflow-x-auto agy-scroll whitespace-pre"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Linha divisória (--- ou ***)
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push(
        <hr key={`b-${blockKey++}`} className="border-white/[0.08] my-1" />,
      );
      i++;
      continue;
    }

    // Títulos (#, ##, ###)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      const sizeClass =
        level === 1
          ? "text-[13px] font-semibold agy-text"
          : level === 2
            ? "text-[12.5px] font-semibold agy-text"
            : "text-[12px] font-semibold agy-text";
      blocks.push(
        <div key={`b-${blockKey++}`} className={`${sizeClass} leading-snug pt-0.5`}>
          {renderInline(headingText, `h-${blockKey}`, onOpenFile)}
        </div>,
      );
      i++;
      continue;
    }

    // Citação (> ...)
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <div
          key={`b-${blockKey++}`}
          className="border-l-2 border-[#2F71E3]/60 pl-2.5 py-0.5 text-[12px] leading-relaxed agy-text-muted flex flex-col gap-1"
        >
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx} className="break-words">
              {renderInline(ql, `q-${blockKey}-${qIdx}`, onOpenFile)}
            </p>
          ))}
        </div>,
      );
      continue;
    }

    // Lista não ordenada (- , * , • )
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul
          key={`b-${blockKey++}`}
          className="flex flex-col gap-1 pl-3.5 list-disc text-[12px] leading-relaxed agy-text-secondary"
        >
          {items.map((item, liIdx) => (
            <li key={liIdx} className="break-words">
              {renderInline(item, `ul-${blockKey}-${liIdx}`, onOpenFile)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Lista numerada (1. , 2. )
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={`b-${blockKey++}`}
          className="flex flex-col gap-1 pl-4 list-decimal text-[12px] leading-relaxed agy-text-secondary"
        >
          {items.map((item, liIdx) => (
            <li key={liIdx} className="break-words">
              {renderInline(item, `ol-${blockKey}-${liIdx}`, onOpenFile)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Parágrafo normal (agrupa linhas consecutivas de texto simples)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith(">") &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !/^([-*_])\1{2,}$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }

    blocks.push(
      <p
        key={`b-${blockKey++}`}
        className="text-[12.5px] leading-relaxed agy-text-secondary break-words"
      >
        {paraLines.map((pl, pIdx) => (
          <React.Fragment key={pIdx}>
            {pIdx > 0 && <br />}
            {renderInline(pl, `p-${blockKey}-${pIdx}`, onOpenFile)}
          </React.Fragment>
        ))}
      </p>,
    );
  }

  return <div className="flex flex-col gap-1.5 select-text">{blocks}</div>;
}
