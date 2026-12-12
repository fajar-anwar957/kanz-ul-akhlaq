/** Stable empty refs for Zustand selectors — never inline `?? []` / `?? {}` in selectors. */
export const EMPTY_ARRAY: never[] = []
export const EMPTY_STRINGS: string[] = []
export const EMPTY_OBJECT: Record<string, never> = {}
