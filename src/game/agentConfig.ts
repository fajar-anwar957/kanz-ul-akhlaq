/** Gamist local API — override with VITE_AGENT_URL in .env / .env.local */
export const AGENT_API_BASE =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGENT_URL) ||
  // Prefer Vite proxy in the browser so CORS never blocks the game
  (typeof window !== 'undefined' ? '/agent-api' : 'http://localhost:8000')

/** Default child id used when starting a session (until a parent/login flow exists). */
export const DEFAULT_CHILD_ID = 'c001'

/** Short probe for /health. */
export const AGENT_HEALTH_TIMEOUT_MS = 5_000

/**
 * Session start can run the full multi-agent pipeline (soft budget ~90s).
 * Aborting early is a common cause of false "offline / backup story".
 */
export const AGENT_TIMEOUT_MS = 120_000

/** How long the friendly loading scene waits before accepting a backup. */
export const AGENT_LOADING_WAIT_MS = 20_000

/** Quiet health retry while showing a fallback status. */
export const AGENT_RETRY_MS = 30_000
