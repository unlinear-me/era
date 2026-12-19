import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'

// VS Code sets ELECTRON_RUN_AS_NODE=1 which makes Electron skip browser init
delete process.env.ELECTRON_RUN_AS_NODE

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (mode === 'production' && !(env.UPDATE_PUBLIC_KEY || process.env.UPDATE_PUBLIC_KEY)) {
    console.warn('UPDATE_PUBLIC_KEY is not set: this build cannot install updates.')
  }

  return {
    main: {
      resolve: {
        alias: {
          '@shared': resolve('src/shared')
        }
      },
      plugins: [
        externalizeDepsPlugin({
          exclude: ['@electron-toolkit/utils']
        })
      ],
      build: {
        rollupOptions: {
          input: {
            index: resolve('src/main/index.ts'),
            // Started by backup/snapshot.ts from next to the main bundle
            snapshotWorker: resolve('src/main/backup/snapshotWorker.ts')
          }
        }
      },
      define: {
        'process.env.UPDATE_PUBLIC_KEY': JSON.stringify(
          env.UPDATE_PUBLIC_KEY || process.env.UPDATE_PUBLIC_KEY || ''
        ),
        'process.env.SUPPORT_EMAIL': JSON.stringify(
          env.SUPPORT_EMAIL || process.env.SUPPORT_EMAIL || 'support@unlinear.me'
        ),
        'process.env.GOOGLE_OAUTH_CLIENT_ID': JSON.stringify(
          env.GOOGLE_OAUTH_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || ''
        ),
        'process.env.GOOGLE_OAUTH_CLIENT_SECRET': JSON.stringify(
          env.GOOGLE_OAUTH_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET || ''
        ),
        'process.env.GOOGLE_OAUTH_REDIRECT_URI': JSON.stringify(
          env.GOOGLE_OAUTH_REDIRECT_URI || process.env.GOOGLE_OAUTH_REDIRECT_URI || ''
        )
      }
    },
    preload: {
      resolve: {
        alias: {
          '@shared': resolve('src/shared')
        }
      },
      plugins: [externalizeDepsPlugin()]
    },
    renderer: {
      resolve: {
        alias: {
          '@': resolve('src/renderer/src'),
          '@shared': resolve('src/shared')
        }
      },
      plugins: [react()],
      build: {
        // electron-vite leaves the renderer unminified by default
        minify: 'esbuild',
        rollupOptions: {
          input: {
            index: resolve('src/renderer/index.html'),
            prompt: resolve('src/renderer/prompt.html'),
            widget: resolve('src/renderer/widget.html')
          }
        }
      }
    }
  }
})
