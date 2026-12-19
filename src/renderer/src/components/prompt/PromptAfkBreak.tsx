import type React from 'react'
import { formatSeconds } from '../../lib/utils'
import { Icon } from '../ui/icon'
import { Kbd } from '../ui/kbd'
import { primaryButtonClass } from './PromptChrome'

export interface PromptAfkBreakProps {
  afkBreakSeconds: number
  onReturn: () => void
}

export function PromptAfkBreak({
  afkBreakSeconds,
  onReturn
}: PromptAfkBreakProps): React.JSX.Element {
  return (
    <>
      <div className="flex flex-col items-center gap-2 rounded-xl bg-apple-red/8 px-4 py-5 text-center animate-in fade-in duration-200">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-apple-red">
          <Icon name="coffee" size={14} />
          <span>You stepped away</span>
        </div>
        <div className="text-[40px] font-semibold leading-none tabular-nums tracking-tight text-foreground">
          {formatSeconds(afkBreakSeconds)}
        </div>
        <p className="max-w-[270px] text-[12px] leading-relaxed text-muted-foreground">
          This time is logged as a break. Your next session starts when you&apos;re back.
        </p>
      </div>

      <div className="flex items-center justify-end border-t border-border pt-3">
        <button type="button" autoFocus onClick={onReturn} className={primaryButtonClass}>
          <span>I&apos;m back</span>
          <Kbd>↵</Kbd>
        </button>
      </div>
    </>
  )
}
