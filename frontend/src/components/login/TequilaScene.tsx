import { useEffect, useRef } from 'react';
import type { PointerEvent } from 'react';

export default function TequilaScene({ paused }: { paused: boolean }) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
  }, []);

  const resetTilt = () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    sceneRef.current?.style.setProperty('--scene-x', '0px');
    sceneRef.current?.style.setProperty('--scene-y', '0px');
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (paused || event.pointerType !== 'mouse') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left - rect.width / 2) / rect.width * 16;
    const y = (event.clientY - rect.top - rect.height / 2) / rect.height * 16;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      sceneRef.current?.style.setProperty('--scene-x', `${x}px`);
      sceneRef.current?.style.setProperty('--scene-y', `${y}px`);
    });
  };

  return (
    <div ref={sceneRef} className="tq-scene" aria-hidden="true" onPointerMove={move} onPointerLeave={resetTilt}>
      <div className="tq-scene__fruit-position">
        <div className="tq-scene__fruit-float">
          <div className="tq-scene__fruit">
            <span className="tq-scene__texture" />
            <span className="tq-scene__stem" />
            <span className="tq-scene__leaf"><i /></span>
            <div className="tq-scene__face">
              <span className="tq-scene__eyes"><i /><i /></span>
              <span className="tq-scene__smile" />
            </div>
            <span className="tq-scene__fruit-glint" />
          </div>
        </div>
      </div>
    </div>
  );
}
