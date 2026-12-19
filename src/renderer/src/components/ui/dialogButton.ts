/** Button looks shared by dialogs, matching the prompt window. */
export const dialogButton = {
  primary:
    'flex h-8 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-primary px-3 text-[12px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40',
  danger:
    'flex h-8 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-destructive px-3 text-[12px] font-medium text-destructive-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40',
  dangerSoft:
    'flex h-8 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-apple-red/40 px-3 text-[12px] font-medium text-apple-red transition-colors hover:bg-apple-red/10 disabled:cursor-not-allowed disabled:opacity-40',
  secondary:
    'flex h-8 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-input px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40',
  ghost:
    '-ml-2 flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-[12px] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40'
} as const
