import React from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '../ui';

export interface ArchitectCodePanelProps {
  title: string;
  code: string;
  copied: boolean;
  isSyncing?: boolean;
  onCopy: () => void;
}

export const ArchitectCodePanel: React.FC<ArchitectCodePanelProps> = React.memo(
  ({ title, code, copied, isSyncing = false, onCopy }) => {
    return (
      <div className="flex flex-col h-full gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="zk-label">
            {title} {isSyncing ? '· syncing…' : ''}
          </span>
          <Button
            variant={copied ? 'accent' : 'secondary'}
            size="xs"
            icon={copied ? <Check /> : <Copy />}
            onClick={onCopy}
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <pre className="flex-1 min-h-0 bg-surface-2 border border-line rounded-sm p-3 text-[11px] font-mono text-ink-2 overflow-auto select-text leading-relaxed">
          <code>{code}</code>
        </pre>
      </div>
    );
  }
);
