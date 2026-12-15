import { useEffect, useRef, useState } from 'react';
import { perf } from '../lib/perf';

// The ?perf=1 overlay (brief 03p). It keeps its own state, so updating it re-renders nothing else.
export function PerfOverlay() {
  const [line, setLine] = useState('');
  const last = useRef({ t: performance.now(), frames: perf.frames, renders: perf.sceneRenders, requests: perf.requests });

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = performance.now();
      const l = last.current;
      const s = (now - l.t) / 1000;
      const fps = (perf.frames - l.frames) / s;
      const rps = (perf.sceneRenders - l.renders) / s;
      const req = perf.requests - l.requests;
      last.current = { t: now, frames: perf.frames, renders: perf.sceneRenders, requests: perf.requests };
      setLine(
        `fps ${fps.toFixed(0)} · scene ${rps.toFixed(1)}/s (${perf.sceneRenders}) · req +${req} (${perf.requests}) · ${perf.lastLoad.what || 'load'} ${perf.lastLoad.ms} ms`,
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="perf" aria-hidden="true">
      {line}
    </div>
  );
}
