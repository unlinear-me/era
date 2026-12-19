import type React from 'react'
import { Button } from '../ui/button'

export interface DeleteDataSectionProps {
  onOpenDeleteDataModal: () => void
}

export function DeleteDataSection({
  onOpenDeleteDataModal
}: DeleteDataSectionProps): React.JSX.Element {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="text-[14px] font-medium text-destructive">Delete all data</div>
            <div className="text-[13px] text-muted-foreground mt-0.5">
              Permanently delete all your local activity history, goals, and Google Drive sync data.
            </div>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onOpenDeleteDataModal}
          className="h-8 text-[12px] text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30 shrink-0 self-start sm:self-auto cursor-pointer"
        >
          Delete Data
        </Button>
      </div>
    </div>
  )
}
