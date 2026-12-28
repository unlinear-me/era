/**
 * Ambiguity Classifier (Action Atomizer)
 *
 * Implements the neuroscience-backed "Ambiguity Killer" pre-commitment filter.
 * Prevents Default Mode Network (DMN) drift by ensuring tasks entering the
 * active in_progress slot have a concrete, physically verifiable outcome
 * achievable within 25–45 minutes.
 *
 * 100% offline, zero network dependencies, execution latency < 5ms.
 */

export interface AmbiguityEvaluationResponse {
  isVague: boolean
  score: number // 0.0 (concrete/bounded) to 1.0 (abstract/vague)
  feedback?: string
}

// Concrete physical motor action verbs (verifiable external outputs)
const CONCRETE_ACTION_VERBS = [
  'write',
  'draft',
  'create',
  'implement',
  'refactor',
  'type',
  'sketch',
  'draw',
  'record',
  'send',
  'call',
  'deploy',
  'benchmark',
  'profile',
  'transcribe',
  'calculate',
  'add',
  'remove',
  'delete',
  'replace',
  'extract',
  'rename',
  'wire'
]

// Vague / high-entropy verbs that trigger cognitive drift and lack physical boundaries
const VAGUE_VERBS = [
  'work on',
  'look into',
  'think about',
  'figure out',
  'deal with',
  'handle',
  'manage',
  'explore',
  'tackle',
  'continue',
  'improve',
  'optimize',
  'cleanup',
  'clean up'
]

// Verbs that are vague only without a specific object: "Learn React" is, "Organize desk drawer"
// and "Research flights to Tokyo" are not
const SOFT_VAGUE_VERBS = ['study', 'research', 'learn', 'practice', 'try', 'organize']

// Titles that are vague on their own and fine with anything after them ("Work out", "Read chapter 4")
const VAGUE_ALONE = ['work', 'read']

// Unbounded abstract domains/targets
const VAGUE_TARGETS = [
  'billing',
  'backend bug',
  'backend bugs',
  'frontend bug',
  'frontend bugs',
  'bug',
  'bugs',
  'stuff',
  'things',
  'tasks',
  'homework',
  'chores',
  'code',
  'backend',
  'frontend',
  'project',
  'feature',
  'system',
  'app',
  'ui',
  'design',
  'database',
  'math',
  'science',
  'history'
]

// Errands: what follows names a thing to buy, pay or book, never a body of work ("Pay for app")
const ERRAND_VERBS = new Set([
  'pay',
  'buy',
  'order',
  'renew',
  'book',
  'cancel',
  'return',
  'download',
  'install',
  'print',
  'pick'
])

// Words that carry no meaning of their own when finding what a title is about
const FILLER_WORDS = new Set([
  'the',
  'a',
  'an',
  'my',
  'our',
  'your',
  'this',
  'that',
  'some',
  'all',
  'more',
  'on',
  'in',
  'of',
  'for',
  'to',
  'with',
  'and'
])

// File extensions indicating concrete code artifacts
const FILE_EXTENSION_REGEX =
  /\b[\w-]+\.(ts|tsx|js|jsx|py|go|rs|cpp|c|h|java|kt|rb|php|sql|html|css|json|yaml|yml|md|sh|toml|spec)\b/i

// Bounded ranges: pages, exercises, questions, problems, flashcards
const BOUNDED_RANGE_REGEX =
  /\b(pages?|pp?\.?|exercises?|problems?|questions?|ch(apter)?)\s+\d+[\s–-]+[0-9]+\b/i

// Quantified deliverables (e.g. "5 slides", "3 emails", "10 flashcards")
const QUANTIFIED_DELIVERABLE_REGEX =
  /\b\d+\s+(slides?|flashcards?|cards?|emails?|rows?|lines?|paragraphs?|pages?|commits?|tests?)\b/i

// Numeric error/status codes (e.g. 404, 500, 401)
const STATUS_CODE_REGEX = /\b(404|500|401|403|400|429|502|503|200|201)\b/

// camelCase / PascalCase identifier tokens indicating specific code variables/classes
const CODE_IDENTIFIER_REGEX = /\b([a-z]+[A-Z][a-zA-Z0-9]*|[A-Z][a-z]+[A-Z][a-zA-Z0-9]*)\b/

// A time limit bounds a task (e.g. "for 20 min", "1h", "30 minutes")
const DURATION_REGEX = /\b\d+(\.\d+)?\s*(m|mins?|minutes?|h|hrs?|hours?)\b/i

// Words that make a camelCase token read as code rather than a product name such as "iPhone"
const CODE_CONTEXT_REGEX =
  /\b(fix|debug|refactor|implement|rename|test|tests|function|method|class|component|hook|variable|prop|null|undefined|error|exception|bug|crash|api|endpoint|type)\b/i

// GitHub PR or issue markers (e.g. PR #142, #404, issue 12)
const PR_ISSUE_REGEX = /\b(#\d+|pr\s*#?\d+|issue\s*#?\d+)\b/i

// A letter of another script than Latin, such as Cyrillic, Greek, Devanagari or Han
const NON_LATIN_LETTER_REGEX = /(?!\p{Script=Latin})\p{L}/u

/** Recall, fix, lesson, and mission tasks are managed by era/MAD and skip the vagueness dialog. */
export function needsAmbiguityCheck(task: { recallTaskKind?: string }): boolean {
  return !task.recallTaskKind
}

/**
 * Evaluates whether a task title is concrete enough for a focus block or too vague.
 */
export function evaluateAmbiguity(rawTitle: string): AmbiguityEvaluationResponse {
  const title = (rawTitle || '').trim()

  // Empty or near-empty title
  if (!title || title.length < 2) {
    return {
      isVague: true,
      score: 1.0,
      feedback: 'Task title is too short. Specify a physical next action.'
    }
  }

  // The word lists are English. In another script only the odd English word in a title could be
  // read, so it would be judged by that word and not by what it says: such titles are not judged.
  if (NON_LATIN_LETTER_REGEX.test(title)) {
    return { isVague: false, score: 0.3, feedback: undefined }
  }

  // Trailing and surrounding punctuation is not part of a word: "Fix the app." names "app".
  // Accented letters are part of it, so "Réviser" stays one word.
  const lower = title
    .toLowerCase()
    .replace(/[.!?,;]+$/, '')
    .trim()
  const words = lower
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}_#]+|[^\p{L}\p{N}_]+$/gu, ''))
    .filter(Boolean)

  // 1. Check for telegraphic code shorthand:
  // e.g. "auth.ts 404 test", "user.go handlePing test", "docs/api.md typo"
  const hasFile = FILE_EXTENSION_REGEX.test(title)
  const hasStatusCode = STATUS_CODE_REGEX.test(title)
  const hasPrOrIssue = PR_ISSUE_REGEX.test(title)
  const hasCodeIdentifier =
    CODE_IDENTIFIER_REGEX.test(title) &&
    (hasFile || hasStatusCode || hasPrOrIssue || CODE_CONTEXT_REGEX.test(title))
  const hasDuration = DURATION_REGEX.test(title)
  const hasBoundedRange = BOUNDED_RANGE_REGEX.test(title)
  const hasQuantified = QUANTIFIED_DELIVERABLE_REGEX.test(title)
  const hasQuote = /["'].+?["']/.test(title)

  const isTelegraphicCode =
    hasFile &&
    (hasStatusCode || hasCodeIdentifier || /\b(test|tests|fix|debug|npe|error)\b/i.test(title))

  if (isTelegraphicCode) {
    return {
      isVague: false,
      score: 0.1,
      feedback: undefined
    }
  }

  // 2. Exact or near-exact match against known vague patterns
  const startsWithStrongVagueVerb = VAGUE_VERBS.some(
    (v) => lower === v || lower.startsWith(`${v} `) || lower.startsWith(`${v}:`)
  )
  const startsWithSoftVagueVerb = SOFT_VAGUE_VERBS.some(
    (v) => words[0]?.replace(/:$/, '') === v && words.length <= 2
  )
  const startsWithVagueVerb =
    startsWithStrongVagueVerb || startsWithSoftVagueVerb || VAGUE_ALONE.includes(lower)

  // "Fix bug" / "Fix backend bug" / "Fix bugs" without file or specific error
  const isGenericFixBug =
    /^(fix|debug|solve)\s+(a\s+)?(backend\s+|frontend\s+)?bugs?\b/i.test(lower) &&
    !hasFile &&
    !hasStatusCode &&
    !hasCodeIdentifier

  // "Study chapter X" without page range or specific exercises
  const isUnboundedStudy =
    /^study\s+chapter\s+\d+\b/i.test(lower) && !hasBoundedRange && !hasQuantified

  // Vague target match: the broad subject must be what the task is about, i.e. its last word,
  // in a short title. "Do homework" and "Fix the app" are vague; in "Buy math textbook" or
  // "Pick up homework from school" the subject only qualifies something specific.
  const contentWords = words.filter((w) => !FILLER_WORDS.has(w))
  const matchesVagueTarget =
    !ERRAND_VERBS.has(words[0] ?? '') &&
    contentWords.length <= 4 &&
    VAGUE_TARGETS.some((target) => {
      const targetWords = target.split(' ')
      const tail = contentWords.slice(-targetWords.length).join(' ')
      return tail === target
    })

  // Concrete markers
  const startsWithConcreteVerb = CONCRETE_ACTION_VERBS.some(
    (v) => lower.startsWith(`${v} `) || lower.startsWith(`${v}:`)
  )
  const hasReadWithPages =
    /\bread\b/i.test(lower) && (hasBoundedRange || hasQuantified || /\bpages?\b/i.test(lower))
  const hasConcreteArtifact =
    /\b(unit test|integration test|e2e test|test case|test suite|null check|endpoint|webhook|schema|migration|readme|documentation|dockerfile|pr|pull request)\b/i.test(
      lower
    )

  const hasUngroundedVagueTarget =
    matchesVagueTarget && !hasFile && !hasStatusCode && !hasCodeIdentifier && !hasBoundedRange

  // A title is only flagged when it carries at least one explicit vague signal.
  // Plain everyday tasks ("Pay electricity bill", "Buy groceries") have none and pass.
  const hasVagueSignal =
    startsWithVagueVerb || isGenericFixBug || isUnboundedStudy || hasUngroundedVagueTarget

  // Calculate vagueness score (0.0 = very concrete, 1.0 = completely vague)
  let score = 0.3

  if (startsWithVagueVerb) {
    score += 0.35
  }
  if (isGenericFixBug) {
    score += 0.4
  }
  if (isUnboundedStudy) {
    score += 0.35
  }
  if (hasUngroundedVagueTarget) {
    score += 0.25
  }
  // Brevity only amplifies an existing vague signal ("Code", "Do chores"), never flags alone.
  if (
    hasVagueSignal &&
    words.length <= 2 &&
    !hasFile &&
    !hasBoundedRange &&
    !hasStatusCode &&
    !hasQuantified
  ) {
    score += 0.2
  }

  // Deduct score for concrete indicators
  if (startsWithConcreteVerb) {
    score -= 0.25
  }
  if (hasConcreteArtifact) {
    score -= 0.3
  }
  if (hasFile) {
    score -= 0.35
  }
  if (hasBoundedRange) {
    score -= 0.4
  }
  if (hasQuantified) {
    score -= 0.3
  }
  if (hasStatusCode) {
    score -= 0.2
  }
  if (hasCodeIdentifier) {
    score -= 0.2
  }
  if (hasPrOrIssue) {
    score -= 0.3
  }
  if (hasReadWithPages) {
    score -= 0.3
  }
  if (hasQuote) {
    score -= 0.15
  }
  if (hasDuration) {
    score -= 0.3
  }

  // Bound score between 0.0 and 1.0
  score = Math.max(0.0, Math.min(1.0, Math.round(score * 100) / 100))

  const isVague = hasVagueSignal && score >= 0.5

  let feedback: string | undefined
  if (isVague) {
    if (isUnboundedStudy) {
      feedback =
        'Studying without page limits leads to drift. Specify exact pages or exercises (e.g., "Study pages 45–60 in chapter 4").'
    } else if (isGenericFixBug) {
      feedback =
        'Which bug or error? Name the file, endpoint, or error code (e.g., "Fix 404 in auth.ts" or "Add null check to userToken").'
    } else if (lower.startsWith('work on')) {
      feedback =
        'Specify a concrete physical deliverable instead of "work on" (e.g., "Write unit test for Stripe webhook 404 response").'
    } else {
      feedback =
        'Too vague for a focus block. What is the physical next action verifiable in 25–45 minutes?'
    }
  }

  return {
    isVague,
    score,
    feedback
  }
}
