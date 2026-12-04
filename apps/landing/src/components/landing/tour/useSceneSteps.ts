import { useCallback, useEffect, useRef, useState } from "react";

export type SceneStep = { id: string; label: string; from: number };

/**
 * Sincroniza los chips de pasos con una escena animada en CSS: lee el tiempo
 * de sus animaciones (todas duran `durationMs` y se repiten) para saber en qué
 * paso va, y permite saltar a un paso. `onLoop` se llama cada vez que la
 * escena completa una vuelta (lo usa el carrusel para pasar al siguiente).
 */
export function useSceneSteps(steps: readonly SceneStep[], durationMs: number, onLoop?: () => void) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const lastPct = useRef(0);
  const loopRef = useRef(onLoop);
  loopRef.current = onLoop;

  const animations = useCallback(() => stageRef.current?.getAnimations({ subtree: true }) ?? [], []);

  useEffect(() => {
    lastPct.current = 0;
    const id = window.setInterval(() => {
      const anim = animations()[0];
      if (!anim || anim.currentTime == null) return;
      const pct = ((Number(anim.currentTime) % durationMs) / durationMs) * 100;
      if (pct + 50 < lastPct.current) loopRef.current?.();
      lastPct.current = pct;
      let idx = 0;
      steps.forEach((s, i) => { if (pct >= s.from) idx = i; });
      setActive(prev => (prev === idx ? prev : idx));
    }, 150);
    return () => window.clearInterval(id);
  }, [animations, durationMs, steps]);

  const jumpTo = (i: number) => {
    const ms = (steps[i].from / 100) * durationMs + (i === 0 ? 0 : 400);
    animations().forEach(a => { a.currentTime = ms; });
    lastPct.current = steps[i].from;
    setActive(i);
  };

  return { stageRef, active, jumpTo };
}
