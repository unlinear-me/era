import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { localDateStr } from '@shared/date'

export interface UseDateRolloverOptions {
  onRollover?: () => void
}

export interface UseDateRolloverReturn {
  todayDateStr: string
  todayDateStrRef: React.MutableRefObject<string>
  selectedDayDate: string
  selectedDayDateRef: React.MutableRefObject<string>
  setSelectedDayDate: React.Dispatch<React.SetStateAction<string>>
  hasUserSelectedDateRef: React.MutableRefObject<boolean>
  getTodayStr: () => string
  checkDateRollover: () => boolean
}

export function useDateRollover({
  onRollover
}: UseDateRolloverOptions = {}): UseDateRolloverReturn {
  const [todayDateStr, setTodayDateStr] = useState<string>(() => localDateStr(new Date()))
  const todayDateStrRef = useRef<string>(todayDateStr)
  useLayoutEffect(() => {
    todayDateStrRef.current = todayDateStr
  }, [todayDateStr])

  const getTodayStr = useCallback((): string => {
    return localDateStr(new Date())
  }, [])

  const hasUserSelectedDateRef = useRef<boolean>(false)
  const [selectedDayDate, setSelectedDayDate] = useState<string>(() => localDateStr(new Date()))
  const selectedDayDateRef = useRef<string>(selectedDayDate)
  useEffect(() => {
    selectedDayDateRef.current = selectedDayDate
  }, [selectedDayDate])

  const onRolloverRef = useRef(onRollover)
  useEffect(() => {
    onRolloverRef.current = onRollover
  }, [onRollover])

  const checkDateRollover = useCallback((): boolean => {
    const currentToday = localDateStr(new Date())
    if (currentToday !== todayDateStrRef.current) {
      todayDateStrRef.current = currentToday
      setTodayDateStr(currentToday)
      if (!hasUserSelectedDateRef.current) {
        setSelectedDayDate(currentToday)
      }
      onRolloverRef.current?.()
      return true
    }
    return false
  }, [])

  return {
    todayDateStr,
    todayDateStrRef,
    selectedDayDate,
    selectedDayDateRef,
    setSelectedDayDate,
    hasUserSelectedDateRef,
    getTodayStr,
    checkDateRollover
  }
}
