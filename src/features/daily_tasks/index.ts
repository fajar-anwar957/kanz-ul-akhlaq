import meta from './feature.json'
import type { FeatureModule } from '../types'
import {
  closeDailyTasksPanel,
  completeAllTasksToday,
  markTaskDone,
  openDailyTasksPanel,
  submitTaskPhoto,
} from './panel'

export { submitTaskPhoto, markTaskDone, openDailyTasksPanel, closeDailyTasksPanel }
export type { TaskStatus, DailyTaskDef } from './types'

function exposeGlobals(): void {
  const w = window as unknown as {
    __dailyTasks?: {
      submitTaskPhoto: typeof submitTaskPhoto
      markTaskDone: typeof markTaskDone
      open: typeof openDailyTasksPanel
      close: typeof closeDailyTasksPanel
    }
  }
  w.__dailyTasks = {
    submitTaskPhoto,
    markTaskDone,
    open: openDailyTasksPanel,
    close: closeDailyTasksPanel,
  }
}

export const dailyTasks: FeatureModule = {
  id: 'daily_tasks',
  meta,
  async start(ctx) {
    exposeGlobals()
    ctx.reportProgress(0, 6, 'Open Daily Tasks')
    openDailyTasksPanel({
      onClose: () => {
        /* panel closed by child */
      },
    })
  },
  stop() {
    closeDailyTasksPanel()
  },
  async autoComplete(ctx) {
    exposeGlobals()
    openDailyTasksPanel()
    completeAllTasksToday()
    ctx.reportProgress(6, 6, '6 of 6 done today')
    ctx.reportSuccess('Daily tasks complete')
    return true
  },
}
