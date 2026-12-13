import { useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'motion/react'
import type { User } from '../api/auth'
import { api, ApiError } from '../api/client'
import { useAiCredits } from '../api/dealEngine'
import { Dialog } from '../components/Dialog'
import { planPrice, useDemoPlan, type Plan, type PlanPeriod } from '../lib/demoPlan'
import './plans.css'

type Usage = {
  projects: number
  seats?: number
  used?: number
  limit?: number
  files?: { name: string; size: number; project: string | null }[]
}
type Order = { label: string; price: number } & (
  | { type: 'plan'; plan: Plan; period: PlanPeriod }
  | { type: 'credits'; credits: number }
  | { type: 'seat' }
)
const won = (n: number) => n.toLocaleString('ko-KR') + '원'
const count = (n: number) => (Number.isFinite(n) ? n + '개' : '무제한')
const bytes = (n: number) => (n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB')
const sections = {
  overview: '내 구독',
  compare: '요금제 비교',
  credits: 'AI 크레딧',
  storage: '저장 공간',
  history: '결제 내역',
  seats: '팀 좌석',
  brand: '고객 화면',
}

export function PlansPage() {
  const [params] = useSearchParams()
  const user = useOutletContext<User>()
  const wid = params.get('workspace') || ''
  return <Plans key={user.id + ':' + wid} user={user} wid={wid} />
}

function Plans({ user, wid }: { user: User; wid: string }) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('view') ?? ''
  const view = Object.hasOwn(sections, requested) && requested !== (wid ? 'brand' : 'seats') ? requested : 'overview'
  const go = (key: string) => setParams({ ...(wid ? { workspace: wid } : {}), view: key })
  const { plans, plan, period, label, selectPlan } = useDemoPlan(user.id, wid)
  const reduceMotion = useReducedMotion()
  const usage = useQuery({
    queryKey: ['plan-usage', user.id, wid],
    queryFn: () => api<Usage>('GET', '/users/me/plan-usage' + (wid ? '?workspace=' + encodeURIComponent(wid) : '')),
    retry: false,
    refetchOnMount: 'always',
  })
  const ai = useAiCredits(!wid)
  const [comparisonPeriod, setComparisonPeriod] = useState<PlanPeriod>(period)
  const [order, checkout] = useState<Order>()
  const [failed, fail] = useState(false)
  const [history, record] = useState<Order[]>([])
  const [extra, addCredits] = useState(0)
  const [seats, addSeat] = useState(0)
  const [color, setColor] = useState('#242424')
  const [logo, setLogo] = useState('')
  const [scenario, simulate] = useState('')
  const price = (p: Plan) => planPrice(p, comparisonPeriod)
  const isSelected = (p: Plan) => p === plan && (!p.price || comparisonPeriod === period)
  const open = (next: Order) => {
    fail(false)
    checkout(next)
  }
  const confirm = () => {
    if (!order) return
    if (order.type === 'plan') {
      selectPlan(order.plan, order.period)
      setComparisonPeriod(order.period)
      addSeat(0)
    }
    if (order.type === 'credits') addCredits((value) => value + order.credits)
    if (order.type === 'seat') addSeat((value) => value + 1)
    record((orders) => [order, ...orders])
    checkout(undefined)
    simulate('')
    go('overview')
  }
  if (usage.isPending) return <p role="status">사용량을 확인하고 있어요…</p>
  if (usage.isError)
    return (
      <div role="alert" className="card">
        {wid && usage.error instanceof ApiError && usage.error.status === 404
          ? '작업 공간 소유자만 확인할 수 있어요.'
          : '사용량을 불러오지 못했어요.'}
        <button className="btn btn-secondary" onClick={() => void usage.refetch()}>
          다시 시도
        </button>
        <Link to={wid ? '/client/team?workspace=' + encodeURIComponent(wid) : '/settings'}>설정으로</Link>
      </div>
    )
  const data = usage.data
  const projects = scenario === 'projects' ? 21 : data.projects
  const size = scenario === 'storage' ? 35e9 : (data.used ?? 0)
  const seatsUsed = scenario === 'seats' ? 6 : (data.seats ?? 0)
  const warnings = (p: Plan) =>
    [
      projects >= p.projects &&
        `진행 ${projects}개 / 체험 한도 ${p.projects}개 · 기존 작업 완료 또는 상위 요금제를 검토하세요.`,
      size >= p.gb * 1e9 && `저장 공간 ${p.gb}GB 한도 도달 · 파일을 정리하거나 외부 링크를 사용하세요.`,
      p.seats &&
        seatsUsed > p.seats + (p === plan ? seats : 0) &&
        '내부 구성원이 포함 좌석보다 많아요. 좌석 수를 확인하세요.',
    ].filter(Boolean)
  const compare = (
    <button className="btn btn-secondary" onClick={() => go('compare')}>
      요금제 비교
    </button>
  )
  const previewBalance = (scenario === 'credits' ? 0 : plan.credits) + extra
  return (
    <div data-shadcn="" className="settings-page plans min-w-0 text-[var(--cb-text)]">
      <div className="page-head">
        <div>
          <Link className="link-strong small" to={wid ? '/client/team?workspace=' + encodeURIComponent(wid) : '/settings'}>
            {wid ? '팀 설정' : '내 정보와 설정'}
          </Link>
          <h1 className="page-title">{wid ? '기업' : '개인'} 요금제 및 사용량</h1>
        </div>
      </div>
      <aside className="plans-note">
        요금제를 선택하고 결제를 체험할 수 있어요. 실제 청구나 이용 권한 변경은 없어요.
        선택한 요금제와 결제 주기만 이 브라우저에 기억해요.
      </aside>
      <nav className="settings-tabs" aria-label="구독 설정">
        {Object.entries(sections)
          .filter(([k]) => k !== (wid ? 'brand' : 'seats'))
          .map(([key, label]) => (
            <Link
              key={key}
              className={view === key ? 'active' : ''}
              aria-current={view === key ? 'page' : undefined}
              to={'?' + new URLSearchParams({ ...(wid ? { workspace: wid } : {}), view: key })}
            >
              {label}
            </Link>
          ))}
      </nav>
      <motion.section
        key={view}
        className="card settings-section plan-content"
        initial={reduceMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.16 }}
      >
        {view === 'overview' && (
          <>
            <h2 className="card-title">
              {label}
            </h2>
            <p>
              {plan.price ? won(planPrice(plan, period)) + (period === 'year' ? ' / 년' : ' / 월') : '무료'}
              {seats > 0 && ' · 추가 좌석 월 ' + won(seats * 7900)}
            </p>
            <div className="plan-grid">
              <div>
                진행 프로젝트
                <strong>
                  {projects} / {count(plan.projects)}
                </strong>
              </div>
              <div>
                저장 공간
                <strong>
                  {wid ? '개인별 집계' : bytes(size)} · {plan.gb}GB 제공안
                </strong>
                {!wid && <small>현재 서버 한도 {bytes(data.limit!)}</small>}
              </div>
              <div>
                체험 크레딧
                <strong>{previewBalance}개</strong>
                {!wid && ai.data && <small>실제 개인 잔액 {ai.data.balance}개</small>}
              </div>
              {wid && (
                <div>
                  내부 좌석
                  <strong>
                    {seatsUsed} / {(plan.seats ?? 0) + seats}명
                  </strong>
                </div>
              )}
            </div>
            {warnings(plan).map((w) => (
              <p role="status" key={String(w)}>
                {w}
              </p>
            ))}
            {previewBalance === 0 && <p>체험 크레딧을 모두 사용했어요. 기본 일정과 정산은 계속 사용할 수 있어요.</p>}
            <div className="plan-row">
              {compare}
              <button className="btn btn-secondary" onClick={() => go('credits')}>
                충전 보기
              </button>
              {plan.price > 0 && (
                <button
                  className="btn btn-secondary"
                  onClick={() => open({ type: 'plan', label: '구독 해지 · 무료 전환', plan: plans[0], period: 'month', price: 0 })}
                >
                  해지 체험
                </button>
              )}
            </div>
            <label>
              한도 안내 체험
              <select className="input" value={scenario} onChange={(e) => simulate(e.target.value)}>
                <option value="">실제 사용량 기준</option>
                <option value="projects">프로젝트 21개</option>
                {!wid && <option value="storage">저장 용량 35GB</option>}
                <option value="credits">기본 크레딧 소진</option>
                {wid && <option value="seats">내부 구성원 6명</option>}
              </select>
            </label>
          </>
        )}
        {view === 'compare' && (
          <>
            <h2 className="card-title">요금제 비교</h2>
            <div className="plan-row" role="group" aria-label="결제 주기">
              <button type="button" className="btn btn-secondary" aria-pressed={comparisonPeriod === 'month'} onClick={() => setComparisonPeriod('month')}>
                월 결제
              </button>
              <button type="button" className="btn btn-secondary" aria-pressed={comparisonPeriod === 'year'} onClick={() => setComparisonPeriod('year')}>
                연 결제 · 2개월 할인
              </button>
            </div>
            <div className="plan-grid">
              {plans.map((p) => (
                <article key={p.name} data-selected={p === plan}>
                  <h3>{p.name}</h3>
                  <strong>{p.price ? won(price(p)) + (comparisonPeriod === 'year' ? ' / 년' : ' / 월') : '무료'}</strong>
                  <p>
                    매월 {p.credits}크레딧 · {p.gb}GB
                  </p>
                  <p>
                    진행 프로젝트 {count(p.projects)} {p.seats && '· 내부 ' + p.seats + '명'}
                  </p>
                  <p>{p.features}</p>
                  {p.name === 'Business Plus' ? (
                    <span>출시 예정</span>
                  ) : (
                    <button
                      className="btn btn-primary"
                      disabled={isSelected(p)}
                      onClick={() =>
                        open({
                          type: 'plan',
                          label: p.name + (p.price ? (comparisonPeriod === 'year' ? ' 연 결제' : ' 월 결제') : ' 전환'),
                          plan: p,
                          period: p.price ? comparisonPeriod : 'month',
                          price: price(p),
                        })
                      }
                    >
                      {isSelected(p) ? (p.price ? '체험 중' : '기본 플랜') : '변경 체험'}
                    </button>
                  )}
                </article>
              ))}
            </div>
            <p>모든 금액은 부가세 포함이에요. 완료된 프로젝트는 건수에서 제외하며 파일은 용량에 포함해요.</p>
            <p>
              {wid
                ? '외부 협업자 초대는 무료예요. 공식 승인은 지정된 로그인 승인자만 할 수 있어요.'
                : '일정·거래처·정산과 고객 검수는 기본 제공해요. AI 사용 시 크레딧을 차감해요.'}
            </p>
          </>
        )}
        {view === 'credits' && (
          <>
            <h2 className="card-title">AI 크레딧</h2>
            {!wid && (
              <>
                {ai.isError ? (
                  <button onClick={() => void ai.refetch()}>잔액 다시 불러오기</button>
                ) : (
                  <p>
                    현재 개인 잔액 {ai.data?.balance ?? '조회 중'} ·{' '}
                    <Link className="link-strong" to="/settings#ai">
                      실제 사용 내역
                    </Link>
                  </p>
                )}
              </>
            )}
            <p>
              체험 기본분 {plan.credits}개 / 월 · 이월 0개 · 추가 충전 {extra}개
            </p>
            <p>유료 기본분은 최대 절반까지 다음 달로 이월하고 구매분은 만료 없이 보관하는 조건이에요.</p>
            <div className="plan-row">
              {(
                [
                  [100, 3300],
                  [300, 8800],
                  [1000, 27500],
                ] as const
              ).map(([credits, cost]) => (
                <button
                  className="btn btn-secondary"
                  key={credits}
                  onClick={() => open({ type: 'credits', label: credits + '개 충전', credits, price: cost })}
                >
                  {credits}개 · {won(cost)}
                </button>
              ))}
            </div>
            <div>{compare}</div>
          </>
        )}
        {view === 'storage' && (
          <>
            <h2 className="card-title">저장 공간</h2>
            {wid ? (
              <p>
                현재 업로드한 계정별로 집계해요. 공유 파일은 중복으로 세지 않아요.{' '}
                <Link to="/plans?view=storage">내 파일 보기</Link>
              </p>
            ) : (
              <>
                <label>
                  현재 서버 사용량 {bytes(data.used!)} / {bytes(data.limit!)}
                  <progress value={data.used} max={data.limit} />
                </label>
                <p>용량이 부족하면 원본 프로젝트에서 파일을 정리하거나 외부 링크로 공유하세요.</p>
                <h3>용량이 큰 파일 10개</h3>
                {!data.files?.length ? (
                  <p>저장한 파일이 없어요.</p>
                ) : (
                  <div className="plan-scroll" tabIndex={0} role="region" aria-label="파일별 용량">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">파일명</th>
                          <th scope="col">크기</th>
                          <th scope="col">관리</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.files.map((f, i) => (
                          <tr key={i}>
                            <th scope="row">{f.name}</th>
                            <td>{bytes(f.size)}</td>
                            <td>
                              {f.project ? (
                                <Link className="link-strong" to={'/projects/' + f.project + '?section=files'}>
                                  프로젝트 열기
                                </Link>
                              ) : (
                                '원본에서 관리'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
            <div>{compare}</div>
          </>
        )}
        {view === 'history' && (
          <>
            <h2 className="card-title">결제 내역</h2>
            <p>실제 결제 내역이 없어요. 체험 내역은 영수증으로 사용할 수 없어요.</p>
            {!history.length && <p>아직 결제 체험 내역이 없어요.</p>}
            {history.map((o, i) => (
              <div key={i}>
                체험 · {o.label} · {won(o.price)}
              </div>
            ))}
          </>
        )}
        {view === 'seats' && wid && (
          <>
            <h2 className="card-title">내부 구성원 {data.seats}명</h2>
            <p>체험 좌석 {(plan.seats ?? 0) + seats}명 · 외부 협업자는 무료예요.</p>
            {plan.name === 'Business' ? (
              <button
                className="btn btn-secondary"
                onClick={() => open({ type: 'seat', label: '내부 좌석 1명 추가 · 매월', price: 7900 })}
              >
                좌석 추가 체험 · 월 7,900원
              </button>
            ) : (
              compare
            )}
            <Link to={'/client/team?workspace=' + encodeURIComponent(wid)} className="link-strong">
              팀원 관리
            </Link>
          </>
        )}
        {view === 'brand' && !wid && (
          <>
            <h2 className="card-title">고객 검수 화면 · Pro 미리보기</h2>
            {plan.name !== 'Pro' && (
              <div>로고와 색상을 실제 고객 화면에 적용하는 기능은 Pro 제공 예정이에요. {compare}</div>
            )}
            <label>
              로고 이미지 (PNG 또는 JPG, 최대 2MB)
              <input
                type="file"
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  if (file.size > 2000000 || !['image/png', 'image/jpeg'].includes(file.type)) {
                    setLogo('invalid')
                    return
                  }
                  const reader = new FileReader()
                  reader.onload = () => setLogo(String(reader.result))
                  reader.readAsDataURL(file)
                }}
              />
            </label>
            {logo === 'invalid' && <p role="alert">2MB 이하의 PNG 또는 JPG를 선택하세요.</p>}
            <label>
              브랜드 색상 <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
            </label>
            <div className="plans-note" style={{ borderTop: '6px solid ' + color }}>
              {logo && logo !== 'invalid' && (
                <img width={80} src={logo} alt="선택한 로고" onError={() => setLogo('invalid')} />
              )}
              <h3>{user.name}님의 결과물 검수</h3>전달한 결과물을 확인해 주세요.
            </div>
            <div>{compare}</div>
          </>
        )}
      </motion.section>
      {order && (
        <Dialog
          open
          title={failed ? '결제 실패 체험' : '변경 내용 확인'}
          onClose={() => checkout(undefined)}
          footer={
            <>
              <button className="btn btn-secondary" onClick={() => checkout(undefined)}>
                취소
              </button>
              {!!order.price && !failed && (
                <button className="btn btn-secondary" onClick={() => fail(true)}>
                  실패 체험
                </button>
              )}
              <button className="btn btn-primary" onClick={failed ? () => fail(false) : confirm}>
                {failed ? '결제수단 변경 후 재시도 체험' : '체험에 적용'}
              </button>
            </>
          }
        >
          {failed ? (
            <p role="alert">결제되지 않았어요. 기존 이용 상태는 유지돼요.</p>
          ) : (
            <>
              <h3>
                {order.label} · {won(order.price)}
              </h3>
              <p>
                부가세 포함 · {order.type === 'credits' ? '일회성 충전' : '변경 후 한 주기 기준'} · 실제 청구 없이 즉시 미리보기에
                반영해요.
              </p>
              {order.type === 'plan' && (
                <>
                  <p>예상 한도를 확인할 수 있어요. 실제 파일이나 프로젝트 등록에는 영향이 없어요.</p>
                  {warnings(order.plan).map((w) => (
                    <p key={String(w)}>{w}</p>
                  ))}
                </>
              )}
            </>
          )}
        </Dialog>
      )}
    </div>
  )
}
