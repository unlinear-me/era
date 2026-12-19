import { defineConfig } from 'eslint/config'
import tseslint from '@electron-toolkit/eslint-config-ts'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'
import eslintPluginReact from 'eslint-plugin-react'
import eslintPluginReactHooks from 'eslint-plugin-react-hooks'
import eslintPluginReactRefresh from 'eslint-plugin-react-refresh'

export default defineConfig(
  { ignores: ['**/node_modules', '**/dist', '**/out', '**/docs'] },
  tseslint.configs.recommended,
  eslintPluginReact.configs.flat.recommended,
  eslintPluginReact.configs.flat['jsx-runtime'],
  {
    settings: {
      react: {
        version: 'detect'
      }
    }
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': eslintPluginReactHooks,
      'react-refresh': eslintPluginReactRefresh
    },
    rules: {
      ...eslintPluginReactHooks.configs.recommended.rules,
      ...eslintPluginReactRefresh.configs.vite.rules,
      'react/prop-types': 'off'
    }
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'max-lines': ['warn', { max: 400, skipBlankLines: true, skipComments: true }],
      '@typescript-eslint/consistent-type-imports': [
        'warn',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' }
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^\\.\\./\\.\\./\\.\\./(?!build/)',
              message: 'Use @shared/* or @/* path aliases instead of deep relative imports.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/main/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/*', '**/renderer/**', '**/preload/**'],
              message: 'Main process must not import from renderer or preload.'
            },
            {
              regex: '^\\.\\./\\.\\./\\.\\./(?!build/)',
              message: 'Use @shared/* path alias instead of deep relative imports.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/main/**', '**/preload/**'],
              message: 'Renderer must not import from main or preload.'
            },
            {
              regex: '^\\.\\./\\.\\./\\.\\./(?!build/)',
              message: 'Use @shared/* or @/* path aliases instead of deep relative imports.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/shared/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/*', '**/main/**', '**/renderer/**', '**/preload/**'],
              message:
                'Shared contracts must remain pure and must not import from main, preload, or renderer.'
            },
            {
              regex: '^\\.\\./\\.\\./\\.\\./(?!build/)',
              message: 'Use @shared/* path alias instead of deep relative imports.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/preload/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/*', '**/main/**', '**/renderer/**'],
              message: 'Preload bridge must only import from @shared/* and Electron/Node APIs.'
            },
            {
              regex: '^\\.\\./\\.\\./\\.\\./(?!build/)',
              message: 'Use @shared/* path alias instead of deep relative imports.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['scripts/**', 'tests/**/*.cjs'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      'no-empty': 'off'
    }
  },
  eslintConfigPrettier
)
