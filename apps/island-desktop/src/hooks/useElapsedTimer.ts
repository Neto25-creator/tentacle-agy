import { useEffect, useState } from "react";

export function useElapsedTimer(startedAt: number | null, active: boolean): string {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!active || !startedAt) {
      setElapsedSec(0);
      return;
    }

    const update = () => {
      const diff = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      setElapsedSec(diff);
    };

    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [startedAt, active]);

  if (elapsedSec < 60) {
    return `${elapsedSec}s`;
  }
  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}
