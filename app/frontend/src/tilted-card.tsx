import type { ComponentPropsWithoutRef, PointerEvent, SyntheticEvent } from 'react';
import './tilted-card.css';

function moveHighlight(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse' ||
    !window.matchMedia('(any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;

  const card = event.currentTarget;
  const { left, top, width, height } = card.getBoundingClientRect();
  if (!width || !height) return;

  const x = Math.max(0, Math.min(1, (event.clientX - left) / width));
  const y = Math.max(0, Math.min(1, (event.clientY - top) / height));
  card.style.setProperty('--card-rotate-x', `${(0.5 - y) * 8}deg`);
  card.style.setProperty('--card-rotate-y', `${(x - 0.5) * 8}deg`);
  card.style.setProperty('--card-light-x', `${x * 100}%`);
  card.style.setProperty('--card-light-y', `${y * 100}%`);
  card.dataset.tilted = '';
}

function resetTilt(event: SyntheticEvent<HTMLElement>) {
  delete event.currentTarget.dataset.tilted;
}

type TiltedCardProps = Pick<ComponentPropsWithoutRef<'article'>,
  'children' | 'onDragOver' | 'onDragLeave' | 'onDrop'> & {
  'data-selected': boolean;
  'data-drop-position'?: 'before' | 'after';
};

// 参考 React Bits 的 TiltedCard，外框保留布局和拖放坐标，内层负责视觉反馈。
export function TiltedCard({ children, ...props }: TiltedCardProps) {
  return (
    <article
      {...props}
      className="plugin-card-shell"
      onPointerMove={moveHighlight}
      onPointerLeave={resetTilt}
      onPointerCancel={resetTilt}
      onDragStartCapture={resetTilt}
    >
      <div className="plugin-card-surface">{children}</div>
    </article>
  );
}
