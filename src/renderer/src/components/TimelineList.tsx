import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react'
import { type LogEntry } from '@shared/types/log'
import { type Task } from '@shared/types/task'
import { buildTimelineCards, buildTimelineSegments } from '../lib/timelineUtils'
import { TimelineBar } from './TimelineBar'
import { TimelineSessionCard } from './TimelineSessionCard'
import { rowOffsets, virtualWindow } from '../lib/virtualList'

export interface TimelineListProps {
  logs: LogEntry[]
  goals?: Task[]
  emptyMessage?: string
  emptySubtitle?: string
  showTimelineBar?: boolean
}

/** Height assumed for a card not measured yet; measured ones use their real height. */
const ESTIMATED_ITEM_HEIGHT = 80
/** The space between cards (`space-y-0.5`). */
const ITEM_GAP = 2
const OVERSCAN = 6

export const TimelineList = React.memo(function TimelineList({
  logs,
  goals,
  emptyMessage = 'No logs available',
  emptySubtitle,
  showTimelineBar = true
}: TimelineListProps): React.JSX.Element {
  const [activeLogId, setActiveLogId] = useState<string | null>(null)
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [containerHeight, setContainerHeight] = useState(600)
  // Cards with notes or several tasks are taller, so each card's height is measured
  const measuredHeights = useRef(new Map<string, number>())
  const [measureVersion, setMeasureVersion] = useState(0)
  const cardIdOf = useRef(new WeakMap<Element, string>())
  const cardObserver = useRef<ResizeObserver | null>(null)
  const containerObserver = useRef<ResizeObserver | null>(null)

  // Created on first use: refs are set before effects run, and the list may mount empty
  const getCardObserver = useCallback((): ResizeObserver | null => {
    if (typeof ResizeObserver === 'undefined') return null
    cardObserver.current ??= new ResizeObserver((entries) => {
      let changed = false
      for (const entry of entries) {
        const id = cardIdOf.current.get(entry.target)
        if (!id) continue
        const height = (entry.target as HTMLElement).offsetHeight + ITEM_GAP
        if (height > ITEM_GAP && measuredHeights.current.get(id) !== height) {
          measuredHeights.current.set(id, height)
          changed = true
        }
      }
      if (changed) setMeasureVersion((v) => v + 1)
    })
    return cardObserver.current
  }, [])

  useEffect(
    () => () => {
      cardObserver.current?.disconnect()
      cardObserver.current = null
      containerObserver.current?.disconnect()
      containerObserver.current = null
    },
    []
  )

  const setCardRef = useCallback(
    (id: string, el: HTMLDivElement | null): void => {
      const previous = cardRefs.current[id]
      if (previous && previous !== el) cardObserver.current?.unobserve(previous)
      cardRefs.current[id] = el
      if (el) {
        cardIdOf.current.set(el, id)
        getCardObserver()?.observe(el)
      }
    },
    [getCardObserver]
  )

  // The list's height decides how many cards fit; tracked whenever the list is on screen
  const setContainerRef = useCallback((el: HTMLDivElement | null): void => {
    containerRef.current = el
    containerObserver.current?.disconnect()
    containerObserver.current = null
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) setContainerHeight(entry.contentRect.height)
      }
    })
    ro.observe(el)
    containerObserver.current = ro
  }, [])

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop)
  }, [])

  const segments = useMemo(() => buildTimelineSegments(logs), [logs])
  const cards = useMemo(() => buildTimelineCards(segments), [segments])
  const heights = useMemo(
    () => cards.map((c) => measuredHeights.current.get(c.log.id) ?? ESTIMATED_ITEM_HEIGHT),
    // measureVersion: a card's measured height changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, measureVersion]
  )

  const handleSelectLog = useCallback(
    (id: string): void => {
      setActiveLogId(id)
      const index = cards.findIndex((c) => c.ids.includes(id))
      const el = index >= 0 ? cardRefs.current[cards[index].log.id] : null
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      } else {
        if (index >= 0 && containerRef.current) {
          containerRef.current.scrollTo({
            top: rowOffsets(heights)[index],
            behavior: 'smooth'
          })
        }
      }
    },
    [cards, heights]
  )

  const handleHoverLog = useCallback((id: string | null) => {
    setActiveLogId(id)
  }, [])

  // Hovering a card lights up every piece of it on the bar; hovering the bar lights one piece
  const activeIds = useMemo(
    () => cards.find((c) => c.log.id === activeLogId)?.ids ?? (activeLogId ? [activeLogId] : []),
    [cards, activeLogId]
  )

  const isVirtualized = cards.length > 25
  const { visibleLogs, topSpacerHeight, bottomSpacerHeight } = useMemo(() => {
    if (!isVirtualized) {
      return {
        visibleLogs: cards.map((card, index) => ({ card, index })),
        topSpacerHeight: 0,
        bottomSpacerHeight: 0
      }
    }
    const {
      start: startIndex,
      end: endIndex,
      topSpace: topSpacer,
      bottomSpace: bottomSpacer
    } = virtualWindow(heights, scrollTop, containerHeight, OVERSCAN)

    const slice = cards.slice(startIndex, endIndex).map((card, i) => ({
      card,
      index: startIndex + i
    }))

    return {
      visibleLogs: slice,
      topSpacerHeight: topSpacer,
      bottomSpacerHeight: bottomSpacer
    }
  }, [cards, heights, isVirtualized, scrollTop, containerHeight])

  if (cards.length === 0) {
    return (
      <div className="h-full min-h-28 flex flex-col items-center justify-center text-center gap-2 px-4 py-8 select-none">
        <div>
          <span className="text-[13px] font-semibold text-foreground/85 block">{emptyMessage}</span>
          <span className="text-[12px] text-muted-foreground block mt-0.5 max-w-70">
            {emptySubtitle ||
              'Focus sessions appear here chronologically as you focus on your tasks.'}
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full">
      {showTimelineBar && (
        <TimelineBar
          logs={segments}
          goals={goals}
          activeLogIds={activeIds}
          onHoverLog={handleHoverLog}
          onSelectLog={handleSelectLog}
        />
      )}

      <div
        ref={setContainerRef}
        onScroll={isVirtualized ? handleScroll : undefined}
        role="list"
        aria-label="Timeline sessions"
        className="flex-1 min-h-0 overflow-y-auto custom-scrollbar py-1 space-y-0.5"
      >
        {topSpacerHeight > 0 && (
          <div aria-hidden="true" style={{ height: `${topSpacerHeight}px` }} />
        )}

        {visibleLogs.map(({ card, index }) => (
          <TimelineSessionCard
            key={card.log.id}
            log={card.log}
            shortBreaks={card.shortBreaks}
            shortBreakMs={card.shortBreakMs}
            goals={goals}
            isSelected={activeLogId !== null && card.ids.includes(activeLogId)}
            isFirst={index === 0}
            prevLog={index > 0 ? cards[index - 1].log : null}
            onSelect={handleSelectLog}
            onHover={handleHoverLog}
            setRef={(el) => setCardRef(card.log.id, el)}
          />
        ))}

        {bottomSpacerHeight > 0 && (
          <div aria-hidden="true" style={{ height: `${bottomSpacerHeight}px` }} />
        )}
      </div>
    </div>
  )
})
