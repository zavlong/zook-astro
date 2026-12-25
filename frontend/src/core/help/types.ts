import type { ActiveAppMode } from '../../types/astrophysics';

/** One step of a SpotlightTour. */
export interface HelpTourStep {
  id: string;
  title: string;
  body: string;
  /**
   * CSS selector for the element to spotlight. Convention: `[data-tour="<id>"]`.
   * Omit for a centered intro/outro card.
   */
  target?: string;
  /** Preferred card placement relative to the target (auto-flips at edges). */
  placement?: 'bottom' | 'top' | 'left' | 'right';
}

export interface HelpTour {
  id: string;
  title: string;
  steps: HelpTourStep[];
}

export interface HelpShortcut {
  keys: string[];
  label: string;
}

/** Contextual help shown in the CommandBar "?" popover for the active module. */
export interface HelpTopic {
  mode: ActiveAppMode;
  title: string;
  /** Stage number in the 4-stage pipeline (1–4) or null for sandboxes / home. */
  stage: 1 | 2 | 3 | 4 | null;
  summary: string;
  shortcuts: HelpShortcut[];
  /** Tour started by "Start walkthrough" (falls back to the shell tour). */
  tourId?: string;
}
