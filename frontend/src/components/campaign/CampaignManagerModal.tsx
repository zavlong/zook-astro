import React, { useState } from 'react';
import { Bookmark, FolderOpen, Users } from 'lucide-react';
import { Dialog, Tabs } from '../ui';
import type { TabItem } from '../ui';
import { CampaignCheckpointPanel } from './CampaignCheckpointPanel';
import type { CampaignCheckpointPanelProps } from './CampaignCheckpointPanel';
import { CampaignPromotePanel } from './CampaignPromotePanel';
import type { CampaignPromotePanelProps } from './CampaignPromotePanel';
import { CampaignSavesTab } from './CampaignSavesTab';
import type { CampaignSavesTabProps } from './CampaignSavesTab';

export type CampaignManagerTab = 'saves' | 'checkpoints' | 'multiplayer';

export interface CampaignManagerModalProps extends CampaignSavesTabProps {
  open: boolean;
  onClose: () => void;
  /** Checkpoints tab (omit `className`). */
  checkpoints: Omit<CampaignCheckpointPanelProps, 'className'>;
  /** Multiplayer & Promote tab (omit `className`). */
  promote: Omit<CampaignPromotePanelProps, 'className'>;
  /** Controlled tab; falls back to internal state seeded by `initialTab`. */
  tab?: CampaignManagerTab;
  onTabChange?: (tab: CampaignManagerTab) => void;
  initialTab?: CampaignManagerTab;
  /** Optional footer slot (e.g. a `SyncStatusPill`). */
  footer?: React.ReactNode;
}

const TAB_ITEMS: TabItem<CampaignManagerTab>[] = [
  { id: 'saves', label: 'Saves & Lobbies', icon: <FolderOpen /> },
  { id: 'checkpoints', label: 'Checkpoints', icon: <Bookmark /> },
  { id: 'multiplayer', label: 'Multiplayer & Promote', icon: <Users /> },
];

const ID_PREFIX = 'zk-campaign-mgr';

/**
 * Campaign Manager — spatial-glass `Dialog` with three tabs.
 * Purely presentational: every action is a prop callback wired by the shell.
 */
export function CampaignManagerModal({
  open,
  onClose,
  checkpoints,
  promote,
  tab,
  onTabChange,
  initialTab = 'saves',
  footer,
  ...savesProps
}: CampaignManagerModalProps) {
  const [innerTab, setInnerTab] = useState<CampaignManagerTab>(initialTab);
  const active = tab ?? innerTab;
  const setTab = (t: CampaignManagerTab) => {
    setInnerTab(t);
    onTabChange?.(t);
  };

  const sandboxCheckpoints = savesProps.isLocalSandbox
    ? { canWrite: false, disabledReason: 'Save to Cloud to create named checkpoints.' }
    : {};

  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={760}
      title={<span className="uppercase tracking-[0.04em]">Campaign Manager</span>}
      description="Cloud saves, lobbies, checkpoints and multiplayer promotion."
      footer={footer}
    >
      <div className="pb-3">
        <Tabs<CampaignManagerTab>
          items={TAB_ITEMS}
          value={active}
          onChange={setTab}
          variant="underline"
          aria-label="Campaign manager sections"
          idPrefix={ID_PREFIX}
        />
      </div>

      <div
        role="tabpanel"
        id={`${ID_PREFIX}-panel-${active}`}
        aria-labelledby={`${ID_PREFIX}-tab-${active}`}
        className="pt-1"
      >
        {active === 'saves' && <CampaignSavesTab {...savesProps} />}
        {active === 'checkpoints' && <CampaignCheckpointPanel {...checkpoints} {...sandboxCheckpoints} />}
        {active === 'multiplayer' && <CampaignPromotePanel {...promote} />}
      </div>
    </Dialog>
  );
}
