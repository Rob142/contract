import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { analysisKeys, type AnalysisView } from '../api/analysis'
import { aiCreditsKey } from '../api/dealEngine'

export function useAnalysisCreditRefresh(contractId: string) {
  const client = useQueryClient()

  useEffect(() => {
    const queryKey = analysisKeys.view(contractId)
    const cache = client.getQueryCache()
    const jobStatus = () => client.getQueryData<AnalysisView>(queryKey)?.latest_job?.status
    let previous = jobStatus()

    return cache.subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return
      if (event.query !== cache.find({ queryKey, exact: true })) return

      const current = jobStatus()
      const wasActive = previous === 'queued' || previous === 'running'
      previous = current
      if (wasActive && (current === 'failed' || current === 'cancelled' || current === 'succeeded')) {
        void client.invalidateQueries({ queryKey: aiCreditsKey })
      }
    })
  }, [client, contractId])
}
