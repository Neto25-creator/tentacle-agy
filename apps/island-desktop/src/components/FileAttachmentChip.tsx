import {
  ExternalLink,
  File,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
} from "lucide-react";
import type { GeneratedFile } from "../types";

interface FileAttachmentChipProps {
  file: GeneratedFile;
  onOpen: (path: string) => void;
}

function FileTypeBadge({ ext }: { ext: string }) {
  const e = ext.toLowerCase();

  if (e === "pdf") {
    return (
      <span className="h-6 px-1.5 rounded-md bg-red-500/15 text-red-400 flex items-center gap-1 text-[10px] font-bold tracking-wide shrink-0">
        <FileText className="w-3.5 h-3.5" />
        PDF
      </span>
    );
  }

  if (["png", "jpg", "jpeg", "webp", "svg", "gif", "ico"].includes(e)) {
    return (
      <span className="h-6 w-6 rounded-md bg-purple-500/15 text-purple-400 flex items-center justify-center shrink-0">
        <FileImage className="w-3.5 h-3.5" />
      </span>
    );
  }

  if (["xlsx", "xls", "csv"].includes(e)) {
    return (
      <span className="h-6 w-6 rounded-md bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
        <FileSpreadsheet className="w-3.5 h-3.5" />
      </span>
    );
  }

  if (["ts", "tsx", "js", "jsx", "rs", "py", "json", "html", "css", "sql", "yaml", "yml"].includes(e)) {
    return (
      <span className="h-6 w-6 rounded-md bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
        <FileCode2 className="w-3.5 h-3.5" />
      </span>
    );
  }

  if (["zip", "rar", "7z", "tar", "gz"].includes(e)) {
    return (
      <span className="h-6 w-6 rounded-md bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
        <FileArchive className="w-3.5 h-3.5" />
      </span>
    );
  }

  if (["md", "txt", "doc", "docx"].includes(e)) {
    return (
      <span className="h-6 w-6 rounded-md bg-[#2F71E3]/15 text-[#2F71E3] flex items-center justify-center shrink-0">
        <FileText className="w-3.5 h-3.5" />
      </span>
    );
  }

  return (
    <span className="h-6 w-6 rounded-md bg-zinc-500/15 text-zinc-400 flex items-center justify-center shrink-0">
      <File className="w-3.5 h-3.5" />
    </span>
  );
}

export function FileAttachmentChip({ file, onOpen }: FileAttachmentChipProps) {
  return (
    <button
      type="button"
      onClick={() => onOpen(file.path)}
      title={`Abrir ${file.path}`}
      className="w-full agy-btn rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 text-left group cursor-pointer"
    >
      <div className="flex items-center gap-2 min-w-0">
        <FileTypeBadge ext={file.extension} />
        <span className="text-[12px] font-medium agy-text truncate">
          {file.name}
        </span>
      </div>
      <ExternalLink className="w-3.5 h-3.5 agy-text-muted group-hover:text-[#2F71E3] shrink-0 transition-colors" />
    </button>
  );
}
