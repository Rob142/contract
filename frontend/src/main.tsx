import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './styles/tailwind.css'
import './styles/app.css'
import './styles/corbel-mono-theme.css'

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'

import { clearSessionOn401, syncSessionAcrossTabs, useSessionRevision } from './api/auth'
import { ApiError } from './api/client'
import { App } from './App'

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error) => clearSessionOn401(queryClient, error) }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      const isCurrent = queryClient.getMutationCache().getAll().some((item) => item.mutationId === mutation.mutationId)
      if (!mutation.meta?.preserveSessionOnError && isCurrent) {
        clearSessionOn401(queryClient, error)
      }
    },
  }),
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
})

const stopSessionSync = syncSessionAcrossTabs(queryClient)
if (import.meta.hot) import.meta.hot.dispose(stopSessionSync)

function SessionApp() {
  const revision = useSessionRevision()
  return <App key={revision} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionApp />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
