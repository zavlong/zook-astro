import React from 'react';
import { Monitor, Moon, Sun, Check } from 'lucide-react';
import { Popover, Button } from '../ui';
import { useColorScheme, type ColorSchemePreference } from '../../core/utils/colorScheme';
import { cx } from '../../core/utils/cx';

const OPTIONS: Array<{ value: ColorSchemePreference; label: string; icon: React.ReactNode }> = [
  { value: 'system', label: 'System', icon: <Monitor /> },
  { value: 'dark', label: 'Dark', icon: <Moon /> },
  { value: 'light', label: 'Light', icon: <Sun /> },
];

/**
 * Three-state appearance control (System / Dark / Light) behind a compact icon trigger.
 * Chrome, drawers, dialogs and Admin HQ follow it; 3D stages stay night (`.zk-stage`).
 */
export function AppearanceToggle({ className }: { className?: string }) {
  const { preference, system, resolved, setPreference } = useColorScheme();
  const TriggerIcon = preference === 'system' ? Monitor : resolved === 'dark' ? Moon : Sun;

  return (
    <Popover
      label="Appearance"
      width={232}
      className={className}
      trigger={({ toggle, open, triggerProps }) => (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={`Appearance: ${preference}`}
          aria-pressed={open}
          onClick={toggle}
          icon={<TriggerIcon />}
          {...triggerProps}
        />
      )}
    >
      {(close) => (
        <div className="py-1.5">
          <div className="px-3 pt-1 pb-2 zk-label">Appearance</div>
          <div role="radiogroup" aria-label="Color scheme">
            {OPTIONS.map((o) => {
              const checked = preference === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => {
                    setPreference(o.value);
                    close();
                  }}
                  className={cx(
                    'w-full flex items-center gap-2.5 px-3 h-8 text-[13px] text-left cursor-pointer [&_svg]:size-3.5',
                    checked ? 'text-ink' : 'text-ink-2 hover:text-ink hover:bg-surface-3'
                  )}
                >
                  {o.icon}
                  <span className="flex-1">
                    {o.label}
                    {o.value === 'system' && (
                      <span className="ml-1.5 text-[11px] text-ink-3">currently {system}</span>
                    )}
                  </span>
                  {checked && <Check className="text-accent" />}
                </button>
              );
            })}
          </div>
          <p className="px-3 pt-2 pb-1.5 mt-1 border-t border-line text-[11px] text-ink-3 leading-snug">
            3D viewports always render on a night sky for accurate stellar color.
          </p>
        </div>
      )}
    </Popover>
  );
}
