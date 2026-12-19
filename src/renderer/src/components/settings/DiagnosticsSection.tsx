import type React from 'react'
import { Button } from '../ui/button'

export interface DiagnosticsSectionProps {
  onOpenGitHubIssues: () => Promise<void>
}

export function DiagnosticsSection({
  onOpenGitHubIssues
}: DiagnosticsSectionProps): React.JSX.Element {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {/* Manual Diagnostics / Gmail Report */}
      <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="text-[14px] font-medium text-foreground">Report a problem</div>
            <div className="text-[13px] text-muted-foreground mt-0.5">
              File Explorer will open the logs directory so you can drag and drop to attach it.
            </div>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onOpenGitHubIssues}
          className="h-8 text-[12px] shrink-0 self-start sm:self-auto cursor-pointer"
          title="Open a pre-filled bug report draft in Gmail and reveal era.log in File Explorer"
          aria-label="Submit Bug Report"
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mr-1.5 text-foreground/80"
          >
            <rect width="20" height="16" x="2" y="4" rx="2" />
            <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
          </svg>
          Report via Gmail
        </Button>
      </div>
    </div>
  )
}
