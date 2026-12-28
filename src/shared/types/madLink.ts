export type MadLinkStatus = {
  connected: boolean
  folderPath?: string
  defaultFolderPath: string
  lastReadAt?: string
  hasTopics: boolean
  topicCount: number
  rejectedCount: number
  rejected: MadRejectedLine[]
  acceptNew: boolean
  lastError?: string
}

export type MadRejectedLine = {
  file: string
  line: number
  reason: string
}

export type ConnectMadPayload = {
  useDefault: boolean
}

export type ConnectMadResult =
  { success: true; status: MadLinkStatus } | { success: false; canceled?: boolean; error: string }

export type DisconnectMadPayload = {
  removeImported: boolean
}

export type MadPastePreview = {
  valid: boolean
  error?: string
  topicSlug?: string
  topicTitle?: string
  day?: string
  conceptCount: number
  newConceptCount: number
  questionCount: number
  newQuestionCount: number
  answerCount: number
  newAnswerCount: number
  alreadyImported: boolean
  rejected: Array<{ line: number; reason: string }>
}

export type ImportMadPastePayload = {
  text: string
  day: string
}

export type ImportMadPasteResult =
  | {
      success: true
      topicSlug: string
      topicTitle: string
      conceptsAdded: number
      questionsAdded: number
      reviewsAdded: number
      rejected: Array<{ line: number; reason: string }>
    }
  | { success: false; error: string }
