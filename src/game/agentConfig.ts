/** Gamist local API — override with VITE_AGENT_URL in .env / .env.local */
export const AGENT_API_BASE =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGENT_URL) ||
  'http://localhost:8000'

/** Default child id used when starting a session (until a parent/login flow exists). */
export const DEFAULT_CHILD_ID = 'c001'

/** Request timeout for every agent API call (ms). Keep short so kids never wait. */
export const AGENT_TIMEOUT_MS = 6_000
