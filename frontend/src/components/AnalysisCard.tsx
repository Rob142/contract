import { useState } from 'react'
import { Link } from 'react-router'

import { useAnalysis, useLlmStatus, useRequestAnalysis } from '../api/analysis'
import type { ContractDetail } from '../api/contracts'
import { useAiCredits } from '../api/dealEngine'
import { messageOf } from '../api/messages'
import { JobTypeSelect } from './JobTypeSelect'

const FAILURE_LABELS: Record<string, string> = {
  llm_blocked: '공자 AI가 이 문서의 분석을 거절했어요.',
  llm_truncated: '분석 결과가 너무 길어 중간에 끊겼어요. 다시 시도해 주세요.',
  llm_invalid_json: '공자 AI 응답을 처리하지 못했어요. 다시 시도해 주세요.',
  llm_invalid_output: '공자 AI 응답을 처리하지 못했어요. 다시 시도해 주세요.',
  llm_unavailable: '공자 AI에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.',
  llm_auth_failed: '공자 AI 연결 인증에 실패했어요. 잠시 후 다시 시도해 주세요.',
  llm_not_configured: '현재 공자 AI가 준비 중이에요. 관리자에게 문의해 주세요.',
  insufficient_credits: 'AI 크레딧이 부족해요. 설정의 AI 크레딧 화면에서 잔여 크레딧을 확인해 주세요.',
  timeout: '분석 시간이 너무 오래 걸려 멈췄어요.',
}

/** AI 계약 분석 설정 (상용 API 단일 모드 · 개인정보 자동 마스킹 후 전송 동의) */
export function AnalysisCard({ contract }: { contract: ContractDetail }) {
  const llm = useLlmStatus()
  const credits = useAiCredits()
  const view = useAnalysis(contract.id)
  const request = useRequestAnalysis(contract.id)
  const [consent, setConsent] = useState(false)

  const latest = view.data?.latest_job
  const running = latest?.status === 'queued' || latest?.status === 'running'
  const done = view.data?.analysis
  const commercial = llm.data?.commercial
  const available = Boolean(commercial?.available)
  const isFake = available && commercial?.provider === 'fake'
  const creditData = credits.isSuccess ? credits.data : undefined
  const enoughCredits = creditData?.has_server_ai === true && creditData.balance >= 3
  const canStart = available && (isFake || enoughCredits) && consent && !running && !request.isPending

  const start = (force: boolean) =>
    request.mutate(
      {
        llm_mode: 'commercial',
        job_type: contract.job_type,
        consent_external: consent,
        force,
      },
      { onSettled: () => void credits.refetch() },
    )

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
            {isFake ? (
              <strong>공자 체험 모드 (외부 전송 없음)</strong>
            ) : llm.isError || credits.isError ? (
              <div role="alert" className="stack-sm">
                <span>{llm.isError ? '공자 AI 연결 상태를 확인하지 못했어요.' : '크레딧 잔액을 불러오지 못했어요'}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    if (llm.isError) void llm.refetch()
                    if (credits.isError) void credits.refetch()
                  }}
                >
                  다시 확인
                </button>
              </div>
            ) : llm.isPending || credits.isPending ? (
              <span role="status">잔액 확인 중…</span>
            ) : available && creditData?.has_server_ai ? (
              enoughCredits ? <><strong>공자 AI · 3크레딧</strong> · 검토 후 {creditData.balance - 3}개</> : (
                <p className="field-error small" role="status">
                  계약 검토에 3크레딧이 필요해요 (현재 {creditData.balance}크레딧 남음)
                  <Link to="/plans?view=credits"> 충전·요금제 비교</Link>
                </p>
              )
            ) : (
              <span className="field-error small">
                서비스 AI가 연결되어 있지 않아요.{' '}
                <Link to="/settings#ai" className="link-strong">
                  AI 크레딧 확인
                </Link>
              </span>
            )}
          </div>

          <div className="notice">
            <p>
              계약서 내용이 공자 AI로 전송돼요. 이메일·전화번호·계좌번호는 전송 전 자동으로 가려져요.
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
