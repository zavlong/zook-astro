/**
 * Campaign scaffolds (Wave 1) — saves, lobbies, checkpoints, promotion, New Game launcher.
 * Presentational only: wire data & callbacks from CampaignContext / galaxiesApi.
 */
export { CampaignManagerModal } from './CampaignManagerModal';
export type { CampaignManagerModalProps, CampaignManagerTab } from './CampaignManagerModal';
export { CampaignCheckpointPanel } from './CampaignCheckpointPanel';
export type { CampaignCheckpointPanelProps } from './CampaignCheckpointPanel';
export { CampaignSavesTab, LocalSandboxBanner } from './CampaignSavesTab';
export type { CampaignSavesTabProps, LocalSandboxBannerProps } from './CampaignSavesTab';
export { CampaignSaveRow } from './CampaignSaveRow';
export type { CampaignSaveRowProps } from './CampaignSaveRow';
export { CampaignPromotePanel } from './CampaignPromotePanel';
export type { CampaignPromotePanelProps } from './CampaignPromotePanel';
export { NewGameLauncherModal } from './NewGameLauncherModal';
export type { NewGameLauncherModalProps, CellPlanetSource } from './NewGameLauncherModal';
export { DiscoveredPlanetPicker } from './DiscoveredPlanetPicker';
export type { DiscoveredPlanetPickerProps } from './DiscoveredPlanetPicker';
export { CampaignStageBadge, CAMPAIGN_STAGE_META, CAMPAIGN_STAGE_ORDER } from './CampaignStageBadge';
export type { CampaignStageBadgeProps, CampaignStageMeta } from './CampaignStageBadge';
export { InviteCodePill } from './InviteCodePill';
export type { InviteCodePillProps } from './InviteCodePill';
export { OptionCard, SegmentedChoice, ToggleSwitch, SectionHeader, ConfirmDeleteButton } from './CampaignControls';
export type {
  OptionCardProps,
  SegmentedChoiceProps,
  SegmentedChoiceOption,
  ToggleSwitchProps,
  SectionHeaderProps,
  ConfirmDeleteButtonProps,
} from './CampaignControls';
export type {
  CampaignStage,
  TurnMode,
  ScheduledTickHours,
  PromoteMode,
  CampaignMemberRole,
  CampaignSaveSummary,
  CampaignCheckpointSummary,
  PromoteLobbyInput,
  DiscoveredPlanetSummary,
  NewGameLaunchRequest,
} from './types';
