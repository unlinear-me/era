import { type EraAPI } from '@shared/api'

declare global {
  interface Window {
    api: EraAPI
  }
}
