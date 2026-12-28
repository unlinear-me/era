export const APP_TABS = ['today', 'goals', 'horizons', 'review', 'still-known', 'settings'] as const
export type AppTab = (typeof APP_TABS)[number]
