import { isLearningTask } from '../../lib/taskEdit'
import type { PromptOption } from './types'

export interface PromptDetailCopy {
  heading: string
  helper: string
  placeholder: string
}

export function getPromptDetailCopy(option?: PromptOption): PromptDetailCopy {
  if (option?.type === 'other') {
    return {
      heading: 'What was it?',
      helper: 'A few words so you recognize it on your timeline.',
      placeholder: 'Describe what you worked on'
    }
  }

  if (option?.type === 'goal') {
    const { goal } = option
    const isRecallKind = goal.recallTaskKind && goal.recallTaskKind !== 'lesson'
    const askRecall = (isLearningTask(goal) || goal.recallTaskKind === 'lesson') && !isRecallKind

    if (askRecall) {
      return {
        heading: 'What do you remember?',
        helper: "Optional, but worth 20 seconds. Don't look it up.",
        placeholder: 'From memory, what were the main ideas?'
      }
    }

    return {
      heading: 'Add a note',
      helper: 'Optional. Leave it empty and save.',
      placeholder: `What did you do on "${goal.title}"?`
    }
  }

  return {
    heading: 'Add a note',
    helper: 'Optional. Leave it empty and save.',
    placeholder: 'Describe what you worked on'
  }
}
