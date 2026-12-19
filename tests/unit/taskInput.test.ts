import { describe, expect, it } from 'vitest'
import { parseDateInput, parseTimeInput } from '../../src/renderer/src/lib/dateInput'

// A Tuesday
const now = new Date('2026-03-10T14:00:00')

it.each([
  ['5', '17:00'],
  ['5:30', '17:30'],
  ['05:00', '05:00'],
  ['7', '07:00'],
  ['5am', '05:00'],
  ['0530', '05:30']
])('the time "%s" means %s in the time box', (text, time) => {
  expect(parseTimeInput(text)).toBe(time)
})

describe('typed due dates', () => {
  const parse = (text: string, dayFirst = true): string | null => {
    const r = parseDateInput(text, { now, dayFirst })
    return r && [r.date, r.time].filter(Boolean).join(' ')
  }

  it.each([
    ['today', '2026-03-10'],
    ['tonight', '2026-03-10 20:00'],
    ['fri 5pm', '2026-03-13 17:00'],
    ['next fri', '2026-03-20'],
    ['next mon', '2026-03-16'],
    ['this weekend', '2026-03-14'],
    ['in 3 days', '2026-03-13'],
    ['2w', '2026-03-24'],
    ['end of month', '2026-03-31'],
    ['12 dec at 9:30', '2026-12-12 09:30'],
    ['jan 5', '2027-01-05'], // already past this year
    ['5', '2026-04-05'], // already past this month
    ['9am', '2026-03-11 09:00'], // already past today
    ['3pm', '2026-03-10 15:00'],
    // Without am/pm, a time today is the next one the clock shows; another day, working hours
    ['at 7', '2026-03-10 19:00'],
    ['at 6:30', '2026-03-10 18:30'],
    ['today at 3', '2026-03-10 15:00'],
    ['at 1', '2026-03-11 13:00'],
    ['fri at 7', '2026-03-13 07:00']
  ])('%s -> %s', (text, expected) => {
    expect(parse(text)).toBe(expected)
  })

  it('reads numeric dates in the local order', () => {
    expect(parse('4/5', true)).toBe('2026-05-04')
    expect(parse('4/5', false)).toBe('2026-04-05')
  })

  it('a bare day of the month rolls into January', () => {
    const dec20 = new Date('2026-12-20T10:00:00')
    expect(parseDateInput('5', { now: dec20 })?.date).toBe('2027-01-05')
    expect(parseDateInput('5th', { now: dec20 })?.date).toBe('2027-01-05')
    const nov30 = new Date('2026-11-30T10:00:00')
    expect(parseDateInput('31', { now: nov30 })?.date).toBe('2026-12-31')
    expect(parseDateInput('29', { now: nov30 })?.date).toBe('2026-12-29')
  })

  it('"weekend" on a Sunday means today', () => {
    const sunday = new Date('2026-03-15T10:00:00')
    expect(parseDateInput('weekend', { now: sunday })?.date).toBe('2026-03-15')
  })

  it('a month later stays inside a shorter month', () => {
    const jan31 = new Date('2026-01-31T10:00:00')
    expect(parseDateInput('in 1 month', { now: jan31 })?.date).toBe('2026-02-28')
  })

  it('a time alone keeps the chosen date', () => {
    expect(parseDateInput('9am', { now, currentDate: '2026-05-01' })).toEqual({
      date: '2026-05-01',
      time: '09:00'
    })
  })

  it.each([
    // Another day: the working-hours reading first, the other half of the day offered next to it
    ['fri at 6:30', '18:30', '06:30'],
    ['fri at 7', '07:00', '19:00'],
    ['fri at 12', '12:00', '00:00'],
    // Today: the morning reading has passed, so only the evening one is offered
    ['at 7', '19:00', undefined],
    // Named halves and 24-hour times are not ambiguous
    ['fri at 7pm', '19:00', undefined],
    ['fri at 18:30', '18:30', undefined],
    ['fri at 06:30', '06:30', undefined]
  ])('"%s" reads as %s, with %s as the other reading', (text, time, altTime) => {
    const r = parseDateInput(text, { now, dayFirst: true })
    expect(r?.time).toBe(time)
    expect(r?.altTime).toBe(altTime)
  })

  it.each(['', 'blah', '31 feb', '13/13', 'fri 25:00', '2026-02-30'])('rejects "%s"', (text) => {
    expect(parse(text)).toBeNull()
  })
})
