import React from 'react';
import { Copy } from 'lucide-react';
import { RealisticStarSystemResult } from '../../../core/data/starSystemData';
import { Button } from '../../ui';

interface EditorJsonTabProps {
  draftResult: RealisticStarSystemResult;
  onReplaceDraft: (parsed: RealisticStarSystemResult) => void;
}

export const EditorJsonTab: React.FC<EditorJsonTabProps> = ({
  draftResult,
  onReplaceDraft,
}) => (
  <div className="flex flex-1 flex-col space-y-4 p-6">
    <div className="flex items-center justify-between">
      <div>
        <h3 className="zk-label text-ok">Direct JSON Inspector</h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          View or modify the raw JSON representation of this complete system.
        </p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          void navigator.clipboard.writeText(JSON.stringify(draftResult, null, 2));
        }}
        icon={<Copy className="h-3.5 w-3.5" />}
      >
        Copy JSON
      </Button>
    </div>

    <textarea
      value={JSON.stringify(draftResult, null, 2)}
      onChange={(e) => {
        try {
          onReplaceDraft(JSON.parse(e.target.value));
        } catch {
          // Ignore transient parsing errors while typing
        }
      }}
      className="w-full flex-1 resize-none rounded-xl border border-line bg-surface p-4 text-xs font-mono text-ok focus:border-accent focus:outline-none custom-scrollbar"
      spellCheck={false}
    />
  </div>
);
