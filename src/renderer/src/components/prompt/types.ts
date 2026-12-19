import { type Task } from '@shared/types/task'

export type PromptOption =
  | { type: 'goal'; goal: Task; id: string; title: string }
  | { type: 'other'; id: 'other'; title: string }
  | { type: 'break'; id: 'break'; title: string }

export type PromptStep = 'select' | 'detail' | 'afk'
