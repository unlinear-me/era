import { performance } from 'node:perf_hooks'
import { describe, expect, it } from 'vitest'
import { localDateStr, shiftDate } from '@shared/date'
import { openData } from '../support/device'
import { makeLog } from '../support/factories'

const START_DATE = '2025-01-01'
const TOTAL_DAYS = 180
const ITEMS_PER_DAY = 5
const TARGET_DATE = shiftDate(START_DATE, TOTAL_DAYS - 1)

describe('database & analytics performance smoke', () => {
  it('handles six months of daily goals and logs within latency budgets', async () => {
    const data = openData()
    const goalIds: string[] = []

    const seedStart = performance.now()
    for (let day = 0; day < TOTAL_DAYS; day++) {
      const date = shiftDate(START_DATE, day)
      for (let idx = 0; idx < ITEMS_PER_DAY; idx++) {
        const id = `perf-goal-${day}-${idx}`
        const task = await data.goalsRepo.addGoal(
          date,
          `Task ${day}-${idx}`,
          undefined,
          undefined,
          idx % 2 === 0 ? 'deep-work' : 'admin',
          undefined,
          idx,
          idx % 2 === 0 ? 'done' : 'planned',
          undefined,
          undefined,
          'work',
          id
        )
        goalIds.push(task.id)
      }

      for (let idx = 0; idx < ITEMS_PER_DAY; idx++) {
        const hour = String(9 + idx).padStart(2, '0')
        const endHour = String(10 + idx).padStart(2, '0')
        const log = makeLog(`${date}T${hour}:00:00`, `${date}T${endHour}:00:00`, {
          id: `perf-log-${day}-${idx}`,
          goalId: `perf-goal-${day}-${idx}`,
          goalTitle: `Task ${day}-${idx}`,
          text: `Worked on Task ${day}-${idx}`
        })
        await data.logsRepo.appendLog(date, log)
      }
    }
    const seedMs = performance.now() - seedStart

    // Generous ceilings prevent CI flakiness while catching O(n^2) regressions or missing indexes.
    expect(goalIds.length).toBe(TOTAL_DAYS * ITEMS_PER_DAY)
    expect(seedMs).toBeLessThan(15_000)

    const goalsStart = performance.now()
    const dayGoals = await data.goalsRepo.getGoals(TARGET_DATE)
    expect(dayGoals).toHaveLength(ITEMS_PER_DAY)
    expect(performance.now() - goalsStart).toBeLessThan(500)

    const logsStart = performance.now()
    const dayLogs = await data.logsRepo.getLogs(TARGET_DATE)
    expect(dayLogs).toHaveLength(ITEMS_PER_DAY)
    expect(performance.now() - logsStart).toBeLessThan(500)

    const reviewStart = performance.now()
    const review = await data.analyticsService.getDayReview(TARGET_DATE)
    expect(review.totalProductiveMinutes).toBe(ITEMS_PER_DAY * 60)
    expect(performance.now() - reviewStart).toBeLessThan(1_000)

    const heatmapStart = performance.now()
    const heatmap = await data.analyticsService.getHeatmapBreakdown(START_DATE)
    expect(Object.keys(heatmap).length).toBe(TOTAL_DAYS)
    expect(heatmap[localDateStr(new Date(`${TARGET_DATE}T12:00:00`))]).toBeDefined()
    expect(performance.now() - heatmapStart).toBeLessThan(1_500)

    const mapStart = performance.now()
    const minutesMap = await data.analyticsService.getGoalLoggedMinutesMap(goalIds.slice(-20))
    expect(minutesMap[goalIds[goalIds.length - 1]]).toBe(60)
    expect(performance.now() - mapStart).toBeLessThan(1_000)
  }, 30_000)
})
