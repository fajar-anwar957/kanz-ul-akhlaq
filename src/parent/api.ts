/** Parent desk uses the same agent as the game when opened from Vite. */

function defaultParentApi(): string {
  if (typeof window !== 'undefined' && (window.location.port === '5173' || window.location.port === '4173')) {
    return '/agent-api'
  }
  return 'http://localhost:8001'
}

export const AGENT_API_BASE =
  (typeof localStorage !== 'undefined' && localStorage.getItem('parent_api_base')) ||
  (typeof import.meta !== 'undefined' && (import.meta.env?.VITE_PARENT_API_URL as string)) ||
  (typeof import.meta !== 'undefined' && (import.meta.env?.VITE_AGENT_URL as string)) ||
  defaultParentApi()

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${AGENT_API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = body.detail || JSON.stringify(body)
    } catch {
      /* ignore */
    }
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
  }
  const ctype = res.headers.get('content-type') || ''
  if (ctype.includes('application/pdf')) {
    return (await res.blob()) as T
  }
  return (await res.json()) as T
}

export const parentApi = {
  meta: () => req<{ heroes: string[]; family_options: string[]; values: { id: string; label: string }[] }>('/parent/meta'),
  signIn: (name: string, pin: string) =>
    req<{ ok: boolean; created: boolean; parent: ParentAccount }>('/parent/auth/signin', {
      method: 'POST',
      body: JSON.stringify({ name, pin }),
    }),
  account: (parentId: string) =>
    req<{ ok: boolean; parent: ParentAccount; children: ChildProfile[] }>(`/parent/account/${parentId}`),
  addChild: (parentId: string, body: AddChildBody) =>
    req<{ ok: boolean; child: ChildProfile }>(`/parent/account/${parentId}/children`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getChild: (childId: string) =>
    req<{ ok: boolean; child: ChildProfile; values: ValueState }>(`/parent/children/${childId}`),
  interview: (childId: string) => req<InterviewStatus>(`/parent/interview/${childId}`),
  interviewMessage: (childId: string, message: string) =>
    req<InterviewMessageResult>(`/parent/interview/${childId}/message`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  confirmProfile: (childId: string, edits: Partial<DraftProfile>) =>
    req<{ ok: boolean; child: ChildProfile }>(`/parent/interview/${childId}/confirm`, {
      method: 'POST',
      body: JSON.stringify(edits),
    }),
  dailyReport: (childId: string, day?: string) =>
    req<DailyReport>(`/parent/reports/daily/${childId}${day ? `?day=${day}` : ''}`),
  weeklyReport: (childId: string) => req<WeeklyReport>(`/parent/reports/weekly/${childId}`),
  weeklyPdfUrl: (childId: string) => `${AGENT_API_BASE}/parent/reports/weekly/${childId}/pdf`,
  notifications: (parentId: string) =>
    req<{ ok: boolean; items: NotificationItem[]; unread: number }>(`/parent/notifications/${parentId}`),
  markRead: (parentId: string, noteId: string) =>
    req(`/parent/notifications/${parentId}/${noteId}/read`, { method: 'POST' }),
  seedWeek: (childId: string) => req(`/parent/test/seed-week/${childId}`, { method: 'POST' }),
  trackEvents: (body: { recipe_id: string; child_id: string; events: unknown[] }) =>
    req('/parent/track/events', { method: 'POST', body: JSON.stringify(body) }),
  trackEnd: (body: { recipe_id: string; child_id: string; abandoned?: boolean }) =>
    req('/parent/track/end', { method: 'POST', body: JSON.stringify(body) }),
  realLifeTask: (childId: string, task: string) =>
    req(`/parent/children/${childId}/real-life-task`, {
      method: 'POST',
      body: JSON.stringify({ task, done: true }),
    }),
  todayTask: (childId: string, storyValue?: string) =>
    req<TodayTaskResponse>(
      `/tasks/today/${childId}${storyValue ? `?story_value=${encodeURIComponent(storyValue)}` : ''}`,
    ),
  setPhotoTasks: (childId: string, enabled: boolean) =>
    req<{ ok: boolean; child: ChildProfile }>(`/parent/children/${childId}/photo-tasks`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  uploadTaskPhoto: async (taskId: string, file: File, force = false) => {
    const buf = await file.arrayBuffer()
    const bytes = new Uint8Array(buf)
    let binary = ''
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
    const image_base64 = `data:${file.type || 'image/jpeg'};base64,${btoa(binary)}`
    return req<PhotoCheckResponse>(`/tasks/${taskId}/photo`, {
      method: 'POST',
      body: JSON.stringify({ image_base64, force }),
    })
  },
  confirmTask: (taskId: string, approved: boolean) =>
    req(`/tasks/${taskId}/parent-confirm`, {
      method: 'POST',
      body: JSON.stringify({ approved }),
    }),
  listPhotos: (childId: string) =>
    req<{ ok: boolean; photos: PhotoMeta[] }>(`/parent/photos/${childId}`),
  photoUrl: (photoId: string) => `${AGENT_API_BASE}/parent/photo-file/${photoId}`,
  deletePhoto: (photoId: string, parentId: string) =>
    req(`/parent/photos/${photoId}?parent_id=${encodeURIComponent(parentId)}`, { method: 'DELETE' }),
  /** Writers' room. Returns a job_id when the team runs in the background. */
  startDirectorEpisode: (body: { child_id: string; hero: string; parent_message: string }) =>
    req<DirectorStart>('/director/episode', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  directorStatus: (jobId: string) =>
    req<DirectorStatus>(`/director/status/${encodeURIComponent(jobId)}`),
  /** Richer episode report: choice, timing, best moment, dinner question, mission. */
  episodeReport: (childId: string) =>
    req<EpisodeParentReport>(`/parent/report/${encodeURIComponent(childId)}?period=episode`),
}

export type ParentAccount = {
  parent_id: string
  name: string
  child_ids: string[]
  created_at?: string
}

export type ChildProfile = {
  child_id: string
  parent_id: string
  name: string
  age: number
  hero: string
  family_members: string[]
  goals: string[]
  weak_values: string[]
  interests: string[]
  avoid: string[]
  struggles: string[]
  routine: string
  interview_complete: boolean
  profile_confirmed: boolean
  last_interview_at?: string | null
  photo_tasks_enabled?: boolean
  yesterday_task_done?: {
    title?: string
    thank_you_line?: string
    date?: string
    description?: string
  } | null
}

export type AddChildBody = {
  name: string
  age: number
  hero: string
  family_members: string[]
}

export type DraftProfile = {
  goals: string[]
  weak_values: string[]
  interests: string[]
  avoid: string[]
  struggles: string[]
  routine: string
}

export type ValueState = {
  child_id: string
  scores: Record<string, number>
  history: Array<Record<string, unknown>>
}

export type InterviewStatus = {
  ok: boolean
  needed: boolean
  mode: string
  interview: {
    messages: Array<{ role: string; content: string }>
    draft_profile?: DraftProfile | null
    complete?: boolean
  }
  child: ChildProfile
}

export type InterviewMessageResult = {
  ok: boolean
  reply: string
  interview_done: boolean
  draft_profile?: DraftProfile | null
  interview: InterviewStatus['interview']
  child: ChildProfile
}

/** Verified hadith only — never render if verified is false/missing arabic. */
export type ParentHadith = {
  arabic: string
  english: string
  reference: string
  verified?: boolean
  id?: string
  type?: string
}

export type DailyReport = {
  ok: boolean
  date: string
  child_name: string
  played: string[]
  choices: string[]
  value_changes: Array<{ label?: string; direction?: string; reason?: string; delta?: number }>
  real_life_tasks: Array<{ task?: string; done?: boolean }>
  suggestion: string
  /** Episode / parent-facing extras (optional from agent). */
  story_title?: string
  value_practised?: string
  value_label?: string
  best_moment?: string
  what_happened?: string[]
  reflection_question?: string
  parent_note?: string
  hadith?: ParentHadith | null
  thought_seconds?: number
  think_seconds?: number
  best_moment_quote?: string
  dinner_table_question?: string
  real_life_mission?: string
  episode?: {
    title?: string
    value?: string
    value_label?: string
    choice?: string
    best_moment?: string
    reflection_question?: string
    parent_note?: string
    hadith?: ParentHadith | null
  }
}

export type WeeklyReport = {
  ok: boolean
  week_start: string
  week_end: string
  child_name: string
  summary: string
  strongest: Array<{ label: string; score: number; value: string }>
  weakest: Array<{ label: string; score: number; value: string }>
  goal_progress: Array<{ note: string; goal: string; score?: number }>
  next_week_plan: { suggestion?: string; home_tip?: string; focus_values?: string[] }
  chart: Record<string, Array<{ date: string; score: number }>>
  stories_played: string[]
}

export type NotificationItem = {
  id: string
  kind: string
  title: string
  body: string
  read: boolean
  created_at?: string
  child_id?: string
  photo_id?: string
  task_id?: string
  description?: string
}

export type TodayTaskResponse = {
  ok: boolean
  task_id: string
  title: string
  instruction: string
  asked_by: string
  picture_keyword: string
  value?: string
  status?: string
  photo_tasks_required?: boolean
  task: Record<string, unknown>
}

export type PhotoCheckResponse = {
  ok: boolean
  check: { result: string; description: string; child_message: string; source?: string }
  photo: PhotoMeta
  task: Record<string, unknown>
  child_message?: string
  loop?: { closed?: boolean; yesterday_task_done?: unknown }
}

export type PhotoMeta = {
  photo_id: string
  child_id: string
  task_id: string
  filename: string
  content_type?: string
  created_at?: string
}

export type EpisodeChoice = {
  what?: string
  time?: string
  t?: number
  seconds?: number
  thought_seconds?: number
  think_seconds?: number
  choice?: string
  text?: string
}

/** GET /parent/report/{child_id}?period=episode */
export type EpisodeParentReport = {
  period?: string
  ok?: boolean
  summary?: string
  story?: { title?: string; value?: string; problem?: string } | null
  choices?: Array<string | EpisodeChoice>
  best_moment_quote?: string
  dinner_table_question?: string
  reflection_question?: string
  parent_note?: string
  real_life_mission?: string | { task?: string; title?: string }
  hadith?: ParentHadith | null
  value?: string
  thought_seconds?: number
  think_seconds?: number
  child_id?: string
}

export type DirectorAgentRow = {
  id?: string
  name?: string
  role?: string
  agent?: string
  label?: string
  stage?: string
  status?: string
  state?: string
  phase?: string
  thinking?: string
  line?: string
  message?: string
  text?: string
  lines?: string[]
}

export type DirectorEpisodeBrief = {
  title?: string
  value?: string
  value_label?: string
}

/** POST /director/episode — job_id when work continues in the background. */
export type DirectorStart = {
  ok?: boolean
  job_id?: string
  id?: string
  status?: string
  state?: string
  thinking?: string[] | string
  episode?: DirectorEpisodeBrief
  title?: string
  story_title?: string
  value?: string
  value_label?: string
  teaches?: string
  saved_as_next_story?: boolean
  error?: string
  detail?: string
  job?: { job_id?: string; id?: string; status?: string }
  agents?: DirectorAgentRow[]
  steps?: DirectorAgentRow[]
}

/** GET /director/status/{job_id} */
export type DirectorStatus = DirectorStart & {
  current?: string
  current_agent?: string
  thinking_line?: string
}
