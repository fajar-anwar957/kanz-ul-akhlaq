import base from './vite.config'
import { mergeConfig } from 'vite'
import { zuzuChatDevPlugin } from './vite.config.zuzu-chat'

/** Dev/build config with Zuzu chat wiring when app/src core files cannot be edited in-place. */
export default mergeConfig(base, {
  plugins: [zuzuChatDevPlugin()],
})