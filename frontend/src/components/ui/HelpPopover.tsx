import React from 'react';
import { HelpCircle } from 'lucide-react';
import { Popover } from './Popover';
import { Button } from './Button';

export interface HelpPopoverProps {
  title: string;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  /** Footer actions (e.g. "Start walkthrough"). Receives `close`. */
  actions?: (close: () => void) => React.ReactNode;
  label?: string;
  align?: 'start' | 'end';
  width?: number;
  size?: 'xs' | 'sm';
  className?: string;
}

/** Contextual "?" explainer. Keep copy short; link to a SpotlightTour for depth. */
export function HelpPopover({
  title,
  children,
  actions,
  label = 'Help',
  align = 'end',
  width = 320,
  size = 'sm',
  className,
}: HelpPopoverProps) {
  return (
    <Popover
      label={title}
      align={align}
      width={width}
      className={className}
      trigger={({ toggle, open, triggerProps }) => (
        <Button
          variant="ghost"
          size={size}
          iconOnly
          aria-label={label}
          aria-pressed={open}
          onClick={toggle}
          icon={<HelpCircle />}
          {...triggerProps}
        />
      )}
    >
      {(close) => (
        <>
          <div className="px-4 pt-3.5 pb-3">
            <div className="zk-label mb-1 text-signal/90">Help</div>
            <h2 className="font-display text-[15px] font-semibold text-ink">{title}</h2>
            <div className="mt-2 text-xs text-ink-2 leading-relaxed">
              {typeof children === 'function' ? children(close) : children}
            </div>
          </div>
          {actions && (
            <div className="px-3 py-2.5 border-t border-line bg-fill-1 flex items-center gap-2">
              {actions(close)}
            </div>
          )}
        </>
      )}
    </Popover>
  );
}
