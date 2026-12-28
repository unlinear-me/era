export const APP_TABS = ['today', 'goals', 'horizons', 'review', 'settings'] as const
export type AppTab = (typeof APP_TABS)[number]
