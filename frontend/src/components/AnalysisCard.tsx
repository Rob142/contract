import { useState } from 'react'
import { Link } from 'react-router'

import { useAnalysis, useLlmStatus, useRequestAnalysis } from '../api/analysis'
import type { ContractDetail } from '../api/contracts'
import { messageOf } from '../api/messages'
import { JobTypeSelect } from './JobTypeSelect'

const FAILURE_LABELS: Record<string, string> = {
  llm_blocked: '모델이 이 문서의 분석을 거절했어요.',
  llm_truncated: '분석 결과가 너무 길어 중간에 끊겼어요. 다시 시도해 주세요.',
  llm_invalid_json: '모델 응답 형식이 올바르지 않았어요. 다시 시도해 주세요.',
  llm_invalid_output: '모델 응답 형식이 올바르지 않았어요. 다시 시도해 주세요.',
  llm_unavailable: '모델 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.',
  llm_auth_failed: 'API 키가 거절됐어요. 설정의 AI 탭에서 API 키를 확인해 주세요.',
  llm_not_configured: 'AI 모델 API 키가 설정되지 않았어요. 설정의 AI 탭에서 등록해 주세요.',
  timeout: '분석 시간이 너무 오래 걸려 멈췄어요.',
}

const PROVIDER_LABELS: Record<string, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  litellm: 'LiteLLM',
}

function formatModelLabel(provider?: string | null, model?: string | null): string {
  if (!provider && !model) return ''
  if (provider === 'fake') return '시연용 모델 (외부 전송 없음)'
  const pLabel = provider ? (PROVIDER_LABELS[provider] ?? provider) : ''
  return [pLabel, model].filter(Boolean).join(' · ')
}

/** AI 계약 분석 설정 (상용 API 단일 모드 · 개인정보 자동 마스킹 후 전송 동의) */
export function AnalysisCard({ contract }: { contract: ContractDetail }) {
  const llm = useLlmStatus()
  const view = useAnalysis(contract.id)
  const request = useRequestAnalysis(contract.id)
  const [consent, setConsent] = useState(false)

  const latest = view.data?.latest_job
  const running = latest?.status === 'queued' || latest?.status === 'running'
  const done = view.data?.analysis
  const commercial = llm.data?.commercial
  const available = Boolean(commercial?.available)
  const isFake = commercial?.provider === 'fake'
  const canStart = available && consent && !running && !request.isPending

  const start = (force: boolean) =>
    request.mutate({
      llm_mode: 'commercial',
      job_type: contract.job_type,
      consent_external: consent,
      force,
    })

  return (
    <section className="card" aria-labelledby="analysis-title">
      <div className="card-head">
        <h2 id="analysis-title" className="card-title">
          AI 계약 분석
        </h2>
        {done && <span className="badge badge-green">분석 완료</span>}
      </div>

      {running ? (
        <div className="analysis-running" role="status">
          <span className="spinner spinner-sm" aria-hidden="true" />
          <div>
            <strong>{latest?.stage === 'validating' ? '원문 근거를 대조하고 있어요' : '계약서를 분석하고 있어요'}</strong>
            <p className="muted small" style={{ margin: 0 }}>
              다른 화면으로 이동해도 계속 진행돼요.
            </p>
          </div>
        </div>
      ) : (
        <div className="stack-sm">
          <JobTypeSelect contract={contract} label="검토 직업군" />

          <div className="analysis-model-status">
            <span className="muted small">연결된 AI 모델</span>
            {available ? (
              <strong>{formatModelLabel(commercial?.provider, commercial?.model) || 'AI API 연결됨'}</strong>
            ) : (
              <span className="field-error small">
                API 키가 등록되지 않았어요.{' '}
                <Link to="/settings#ai" className="link-strong">
                  설정 → AI 설정
                </Link>
                에서 모델과 키를 등록해 주세요.
              </span>
            )}
          </div>

          <div className="notice">
            <p>
              확인한 계약서 텍스트가{' '}
              {isFake ? '분석 모델' : (PROVIDER_LABELS[commercial?.provider ?? ''] ?? commercial?.model ?? 'AI 모델')}로
              전송돼요. 이메일·전화번호·계좌번호는 전송 전 자동으로 가려집니다.
            </p>
          </div>

          <label className="checkbox">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            전송 내용을 확인하고 분석에 동의합니다
          </label>

          {latest?.status === 'failed' && (
            <div className="alert alert-error" role="alert">
              지난 분석이 실패했어요. {FAILURE_LABELS[latest.error_code ?? ''] ?? '다시 시도해 주세요.'}
            </div>
          )}
          {request.isError && (
            <div className="alert alert-error" role="alert">
              {messageOf(request.error)}
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={!canStart}
            onClick={() => start(Boolean(done))}
          >
            {done ? '다시 분석' : '계약 분석 시작'}
          </button>
        </div>
      )}
    </section>
  )
}
