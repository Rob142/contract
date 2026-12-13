import { useRef, useState, type ReactNode } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight, Box, BriefcaseBusiness, Check, ChevronRight, Coins, CreditCard,
  FileText, HardDrive, Info, Layers, LayoutTemplate, Receipt, Sparkles, Users, type LucideIcon,
} from 'lucide-react'
import type { User } from '../api/auth'
import { api, ApiError } from '../api/client'
import { useAiCredits } from '../api/dealEngine'
import { Dialog } from '../components/Dialog'
import { planPrice, useDemoPlan, type Plan, type PlanPeriod } from '../lib/demoPlan'
import { PlansArt } from './PlansArt'
import { PlansBrand } from './PlansBrand'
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

const number = (n: number) => n.toLocaleString('ko-KR')
const won = (n: number) => number(n) + '원'
const count = (n: number) => Number.isFinite(n) ? number(n) + '개' : '무제한'
function sizeParts(n: number): [string, string] {
  if (n < 1048576) return [number(Math.ceil(n / 1024)), 'KB']
  if (n < 1073741824) return [number(Math.round(n / 104857.6) / 10), 'MB']
  return [number(Math.round(n / 107374182.4) / 10), 'GB']
}
const bytes = (n: number) => sizeParts(n).join(' ')
const periodUnit = (period: PlanPeriod) => period === 'year' ? '년' : '월'
const periodName = (period: PlanPeriod) => period === 'year' ? '연 결제' : '월 결제'
const sections = {
  overview: { label: '내 구독', icon: CreditCard },
  compare: { label: '요금제 비교', icon: Layers },
  credits: { label: 'AI 크레딧', icon: Sparkles },
  storage: { label: '저장 공간', icon: HardDrive },
  history: { label: '결제 내역', icon: Receipt },
  brand: { label: '고객 화면', icon: LayoutTemplate },
  seats: { label: '팀 좌석', icon: Users },
}
const planDetails = {
  Free: { icon: CreditCard, description: '가볍게 시작하는 프리랜서' },
  Starter: { icon: Box, description: '여러 의뢰를 관리하는 프리랜서' },
  Pro: { icon: Sparkles, description: '고객에게 내 브랜드를 보여주는 프리랜서' },
  'Client Free': { icon: CreditCard, description: '외주 업무를 시작하는 팀' },
  Business: { icon: Users, description: '여러 외주와 예산을 관리하는 팀' },
  'Business Plus': { icon: Layers, description: '부서별로 예산과 승인을 관리하는 팀' },
}
const firstProduct = { credits: 100, price: 3300 }
const products = [
  firstProduct,
  { credits: 300, price: 8800 },
  { credits: 1000, price: 27500 },
]
const historyDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium' })
const teamPage = (wid: string) => '/client/team?workspace=' + encodeURIComponent(wid)

function Tile({ icon: Icon }: { icon: LucideIcon }) {
  return <span className="plan-tile"><Icon /></span>
}

function SectionHead({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <header className="plan-section-head">
      <div><h2>{title}</h2>{detail && <p className="plan-meta">{detail}</p>}</div>
      {children}
    </header>
  )
}

function Metric({ title, icon, detail, to, children }: {
  title: string
  icon: LucideIcon
  detail: ReactNode
  to?: string
  children: ReactNode
}) {
  return (
    <article className="plan-panel plan-metric">
      <div className="plan-inline plan-metric-label">
        <Tile icon={icon} /><h3>{title}</h3>
        {to && <Link className="plan-jump" aria-label={title + ' 자세히'} to={to}><ArrowRight /></Link>}
      </div>
      {children}
      <div className="plan-meta plan-metric-detail">{detail}</div>
    </article>
  )
}

function StorageValue({ used, limit }: { used: number; limit: number }) {
  const [amount, unit] = sizeParts(used)
  return <strong className="plan-value">{amount}<span>{unit}</span> <small>/ {bytes(limit)}</small></strong>
}

function StorageBar({ used, limit, compact = false }: { used: number; limit: number; compact?: boolean }) {
  const percent = limit > 0 ? used / limit * 100 : 0
  const bar = (
    <div className="plan-storage-bar" aria-hidden="true">
      <span style={{ width: Math.min(100, percent) + '%' }} data-used={used > 0} />
    </div>
  )
  if (compact) return bar

  return (
    <div className="plan-storage-meter">
      <div role="meter" aria-label="저장 공간 사용량" aria-valuemin={0} aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)} aria-valuetext={bytes(used) + ' / ' + bytes(limit)}>
        {bar}
      </div>
      <div className="plan-between plan-meta"><span>0</span><b>{percent.toFixed(2)}% 사용</b><span>{bytes(limit)}</span></div>
    </div>
  )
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
  const hiddenSection = wid ? 'brand' : 'seats'
  const view = Object.hasOwn(sections, requested) && requested !== hiddenSection ? requested : 'overview'
  const viewParams = (key: string) => ({ ...(wid ? { workspace: wid } : {}), view: key })
  const href = (key: string) => '?' + new URLSearchParams(viewParams(key))
  const { plans, plan, period, label, selectPlan } = useDemoPlan(user.id, wid)
  const usage = useQuery({
    queryKey: ['plan-usage', user.id, wid],
    queryFn: () => api<Usage>('GET', '/users/me/plan-usage' + (wid ? '?workspace=' + encodeURIComponent(wid) : '')),
    retry: false,
    refetchOnMount: 'always',
  })
  const ai = useAiCredits(!wid)
  const [comparisonPeriod, setComparisonPeriod] = useState<PlanPeriod>(period)
  const [sort, setSort] = useState('asc')
  const [product, setProduct] = useState(firstProduct)
  const [order, checkout] = useState<Order>()
  const [receipt, showReceipt] = useState<{ order: Order; date: Date }>()
  const [failed, fail] = useState(false)
  const [history, record] = useState<{ order: Order; date: Date }[]>([])
  const [extra, addCredits] = useState(0)
  const [seats, addSeat] = useState(0)
  const [scenario, simulate] = useState('')
  const [notice, setNotice] = useState('')
  const checkoutAction = useRef<HTMLButtonElement>(null)

  function open(next: Order) {
    fail(false)
    checkout(next)
  }

  function confirm() {
    if (!order) return
    if (order.type === 'plan') {
      selectPlan(order.plan, order.period)
      setComparisonPeriod(order.period)
      addSeat(0)
    }
    if (order.type === 'credits') addCredits((value) => value + order.credits)
    if (order.type === 'seat') addSeat((value) => value + 1)
    const date = new Date()
    record((orders) => [{ order, date }, ...orders])
    setNotice('체험에 적용했어요 · ' + order.label)
    checkout(undefined)
    simulate('')
    setParams(viewParams('overview'))
  }

  const data = usage.data
  const used = data?.used ?? 0
  const limit = data?.limit ?? 0
  const seatsUsed = data?.seats ?? 0
  const totalSeats = (plan.seats ?? 0) + seats
  const planBalance = (scenario === 'credits' ? 0 : plan.credits) + extra
  const settings = wid ? teamPage(wid) : '/settings'
  const PlanIcon = planDetails[plan.name].icon
  const compareLink = <Link className="plan-btn" to={href('compare')}>요금제 비교 <ArrowRight /></Link>

  function warnings(next: Plan) {
    const projects = scenario === 'projects' ? 21 : (data?.projects ?? 0)
    const storage = scenario === 'storage' ? 35e9 : used
    const members = scenario === 'seats' ? 6 : seatsUsed
    const messages: string[] = []
    if (projects >= next.projects) {
      messages.push(`진행 ${projects}개 / 체험 한도 ${next.projects}개 · 작업을 완료하거나 상위 요금제를 검토하세요.`)
    }
    if (storage >= next.gb * 1e9) {
      messages.push(`저장 공간 ${next.gb}GB 한도 도달 · 파일을 정리하거나 외부 링크를 사용하세요.`)
    }
    if (next.seats && members > next.seats + (next === plan ? seats : 0)) {
      messages.push('내부 구성원이 포함 좌석보다 많아요. 좌석 수를 확인하세요.')
    }
    return messages
  }

  const aiValue = ai.isError ? (
    <span className="plan-meta" role="status">잔액을 불러오지 못했어요.</span>
  ) : ai.data ? (
    <strong className="plan-value">{number(ai.data.balance)}<span>개</span></strong>
  ) : (
    <span className="plan-meta" role="status">잔액 조회 중…</span>
  )
  const aiRetry = (
    <button className="plan-btn plan-btn-small" type="button" disabled={ai.isFetching} onClick={() => void ai.refetch()}>
      잔액 다시 불러오기
    </button>
  )

  const overviewWarnings = data && view === 'overview' ? warnings(plan) : []

  return (
    <div data-shadcn="" className="plans">
      <header className="plan-page-head">
        <div>
          <div className="plan-inline plan-meta plan-crumb">
            <Link to={settings}>{wid ? '팀 설정' : '내 정보와 설정'}</Link>
            <ChevronRight />
            <span>{wid ? '기업 구독' : '개인 구독'}</span>
          </div>
          <h1>요금제 및 사용량</h1>
        </div>
        <p className="plan-inline plan-meta"><Info /> 모의 결제 · 실제 청구 없음</p>
      </header>
      <nav className="plan-tabs" aria-label="구독 설정">
        {Object.entries(sections).filter(([key]) => key !== hiddenSection).map(([key, { label: tab, icon: Icon }]) => (
          <Link key={key} to={href(key)} aria-current={view === key ? 'page' : undefined}><Icon />{tab}</Link>
        ))}
      </nav>
      <div role="status" className="plan-sr">{notice}</div>
      <div className="plan-content">
        {usage.isPending && <div className="plan-panel plan-empty" role="status">사용량을 확인하고 있어요…</div>}
        {usage.isError && (
          <div className="plan-panel plan-empty" role="alert">
            <Tile icon={Info} />
            <h2>{wid && usage.error instanceof ApiError && usage.error.status === 404
              ? '작업 공간 소유자만 확인할 수 있어요.' : '사용량을 불러오지 못했어요.'}</h2>
            <div className="plan-actions">
              <button className="plan-btn" type="button" disabled={usage.isFetching} onClick={() => void usage.refetch()}>다시 시도</button>
              <Link className="plan-btn" to={settings}>설정으로</Link>
            </div>
          </div>
        )}
        {data && !usage.isError && (
          <>
            {view === 'overview' && (
              <div className="plan-stack">
                <article className="plan-member" aria-label="내 멤버십">
                  <PlansArt />
                  <div className="plan-inline plan-member-label"><PlanIcon />내 멤버십</div>
                  <div className="plan-inline plan-member-name">
                    <h2>{plan.name}</h2>{' '}
                    <span className="plan-chip plan-chip-dot">{label.slice(plan.name.length + 1)}</span>
                  </div>
                  <p className="plan-member-price">
                    <strong>{plan.price ? won(planPrice(plan, period)) + ' / ' + periodUnit(period) : '무료'}</strong>
                    {seats > 0 && ' · 추가 좌석 월 ' + won(seats * 7900)}
                  </p>
                  <div className="plan-actions">
                    {compareLink}
                    {plan.price > 0 && (
                      <button className="plan-btn plan-btn-member-quiet" type="button" onClick={() =>
                        open({ type: 'plan', label: '구독 해지 · 무료 전환', plan: plans[0], period: 'month', price: 0 })
                      }>해지 체험</button>
                    )}
                  </div>
                </article>
                <section>
                  <SectionHead title="실제 사용량" />
                  <div className="plan-tiles plan-metrics">
                    <Metric title="진행 프로젝트" icon={BriefcaseBusiness} detail="현재 진행 중">
                      <strong className="plan-value">{number(data.projects)}<span>개</span></strong>
                    </Metric>
                    <Metric title="저장 공간" icon={HardDrive} to={href('storage')} detail={wid ? '업로드한 계정 기준으로 집계해요.' : (
                      <div className="plan-between">
                        <span>한도의 {limit > 0 ? (used / limit * 100).toFixed(2) : '0.00'}% 사용</span>
                        <StorageBar used={used} limit={limit} compact />
                      </div>
                    )}>
                      {wid ? <strong className="plan-value plan-value-text">개인별 집계</strong> : <StorageValue used={used} limit={limit} />}
                    </Metric>
                    {wid ? (
                      <Metric title="내부 좌석" icon={Users} to={href('seats')} detail="현재 내부 구성원">
                        <strong className="plan-value">{number(seatsUsed)}<span>명</span></strong>
                      </Metric>
                    ) : (
                      <Metric title="개인 AI 잔액" icon={Sparkles} to={href('credits')} detail={ai.isError ? aiRetry : '사용 가능한 크레딧'}>
                        {aiValue}
                      </Metric>
                    )}
                  </div>
                </section>
                <aside className="plan-panel plan-conditions">
                  <div className="plan-inline"><Layers /><strong>체험 제공 조건</strong></div>
                  <dl>
                    <div><dt>진행 프로젝트</dt><dd>{count(plan.projects)}</dd></div>
                    <div><dt>저장 공간</dt><dd>{plan.gb}GB</dd></div>
                    <div><dt>AI 크레딧</dt><dd>월 {count(plan.credits)}</dd></div>
                    {wid && <div><dt>내부 좌석</dt><dd>{totalSeats}명</dd></div>}
                  </dl>
                  <Link className="plan-jump" to={href('credits')} aria-label="충전 보기"><ArrowRight /></Link>
                </aside>
                {!scenario && overviewWarnings.length > 0 && (
                  <div className="plan-panel plan-conditions plan-warning" role="status">
                    <Info />
                    <div>{overviewWarnings.map((warning) => <p key={warning}>{warning}</p>)}</div>
                  </div>
                )}
                <details className="plan-scenario">
                  <summary>한도 안내 체험</summary>
                  <div className="plan-stack">
                    <div className="plan-inline">
                      <label htmlFor="plan-scenario">체험 상황</label>
                      <select id="plan-scenario" className="plan-select" value={scenario} onChange={(e) => simulate(e.target.value)}>
                        <option value="">실제 사용량 기준</option>
                        <option value="projects">프로젝트 21개</option>
                        {!wid && <option value="storage">저장 용량 35GB</option>}
                        <option value="credits">기본 크레딧 소진</option>
                        {!!wid && <option value="seats">내부 구성원 6명</option>}
                      </select>
                    </div>
                    <div role="status" className="plan-meta">
                      <p>체험 크레딧 {count(planBalance)}</p>
                      {scenario && overviewWarnings.map((warning) => <p key={warning}>{warning}</p>)}
                      {planBalance === 0 && <p>체험 크레딧을 모두 사용했어요. 기본 일정과 정산은 계속 사용할 수 있어요.</p>}
                    </div>
                  </div>
                </details>
              </div>
            )}
            {view === 'compare' && (
              <>
                <SectionHead title="요금제 비교" detail="진행하는 일의 규모에 맞춰 선택하세요.">
                  <div className="plan-actions">
                    <div className="plan-segment" role="group" aria-label="결제 주기">
                      <button type="button" aria-pressed={comparisonPeriod === 'month'} onClick={() => setComparisonPeriod('month')}>월 결제</button>
                      <button type="button" aria-pressed={comparisonPeriod === 'year'} onClick={() => setComparisonPeriod('year')}>연 결제 · 2개월 할인</button>
                    </div>
                    <select className="plan-select" aria-label="요금제 가격 정렬" value={sort} onChange={(e) => setSort(e.target.value)}>
                      <option value="asc">낮은 가격순</option><option value="desc">높은 가격순</option>
                    </select>
                  </div>
                </SectionHead>
                <div className="plan-tiles plan-compare">
                  {(sort === 'asc' ? plans : [...plans].reverse()).map((p) => {
                    const current = p === plan
                    const sameCycle = current && (!p.price || comparisonPeriod === period)
                    const price = planPrice(p, comparisonPeriod)
                    const features = [
                      ['진행 프로젝트', count(p.projects)],
                      ['저장 공간', p.gb + 'GB'],
                      ['월 AI 크레딧', count(p.credits)],
                    ]
                    if (p.seats) features.push(['내부 좌석', p.seats + '명'])
                    for (const feature of p.features.split(' · ')) {
                      features.push(feature.startsWith('템플릿 ') ? ['템플릿', feature.slice(4)] : [feature, ''])
                    }
                    return (
                      <article key={p.name} className="plan-panel plan-option" data-current={current} data-featured={p.name === 'Pro' || p.name === 'Business Plus'}>
                        <header className="plan-inline">
                          <Tile icon={planDetails[p.name].icon} /><h3>{p.name}</h3>
                          {current && <span className="plan-chip plan-chip-dot">현재 플랜</span>}
                        </header>
                        <p className="plan-meta">{planDetails[p.name].description}</p>
                        <div className="plan-price-box">
                          <strong className="plan-value">
                            {p.price ? <>{number(price)}<span>원</span> <small>/ {periodUnit(comparisonPeriod)}</small></> : '무료'}
                          </strong>
                          {comparisonPeriod === 'year' && p.price > 0 && <p className="plan-saving">월 결제보다 {won(p.price * 2)} 절약</p>}
                        </div>
                        <ul>
                          {features.map(([key, value]) => <li key={key}><Check /><span>{key}</span>{value && <b>{value}</b>}</li>)}
                        </ul>
                        {p.name === 'Business Plus' ? (
                          <span className="plan-coming">출시 예정</span>
                        ) : (
                          <button type="button" className={'plan-btn' + (current ? '' : ' plan-btn-primary')} disabled={sameCycle}
                            onClick={() => open({
                              type: 'plan', price, plan: p, period: p.price ? comparisonPeriod : 'month',
                              label: p.name + (p.price ? ' ' + periodName(comparisonPeriod) : ' 전환'),
                            })}>
                            {sameCycle ? '현재 이용 중' : current ? periodName(comparisonPeriod) + '로 변경' : p.name + '로 변경'}
                          </button>
                        )}
                      </article>
                    )
                  })}
                </div>
                <p className="plan-inline plan-meta plan-caption"><Info />부가세 포함 · 완료한 프로젝트는 건수에서 제외하고, 첨부 파일은 저장 공간에 포함해요.</p>
                <p className="plan-meta plan-caption">{wid
                  ? '외부 협업자 초대는 무료예요. 공식 승인은 지정된 로그인 승인자만 할 수 있어요.'
                  : '일정·거래처·정산과 고객 검수는 기본 제공해요. AI 기능을 사용하면 크레딧을 차감해요.'}</p>
              </>
            )}
            {view === 'credits' && (
              <div className="plan-stack">
                <SectionHead title="AI 크레딧" />
                <section className="plan-panel plan-pad plan-credit-balance">
                  <div className="plan-credit-value">
                    <div className="plan-inline"><Tile icon={Sparkles} /><strong>{wid ? '체험 크레딧 잔액' : '실제 개인 잔액'}</strong></div>
                    {wid ? <strong className="plan-value">{number(plan.credits + extra)}<span>개</span></strong> : aiValue}
                    {!wid && (ai.isError ? aiRetry : <Link className="plan-meta plan-text-link" to="/settings#ai">실제 사용 내역</Link>)}
                  </div>
                  <dl className="plan-credit-aside">
                    <div className="plan-between"><dt>체험 제공량</dt><dd>월 {count(plan.credits)}</dd></div>
                    <div className="plan-between"><dt>이월</dt><dd>0개</dd></div>
                    <div className="plan-between"><dt>가상 충전량</dt><dd>{count(extra)}</dd></div>
                  </dl>
                </section>
                <section>
                  <SectionHead title="크레딧 충전" detail="충전 효과를 모의 결제로 확인해 보세요." />
                  <div className="plan-tiles plan-products" role="radiogroup" aria-label="충전량">
                    {products.map((option) => (
                      <div key={option.credits} className="plan-product">
                        <input id={'plan-pack-' + option.credits} type="radio" name="plan-pack" checked={product === option}
                          aria-label={count(option.credits) + ' · ' + won(option.price)} onChange={() => setProduct(option)} />
                        <label htmlFor={'plan-pack-' + option.credits}>
                          <Tile icon={Coins} /><strong>{count(option.credits)}</strong><small>일회성 · {won(option.price)}</small>
                        </label>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="plan-panel plan-purchase plan-between">
                  <div><strong>{count(product.credits)} · {won(product.price)}</strong><p className="plan-meta">부가세 포함</p></div>
                  <button type="button" className="plan-btn plan-btn-primary" onClick={() =>
                    open({ ...product, type: 'credits', label: count(product.credits) + ' 충전' })
                  }>충전 적용 <ArrowRight /></button>
                </section>
                <p className="plan-meta">체험 조건상 유료 기본분의 최대 절반을 다음 달로 이월할 수 있고, 구매분에는 만료일이 없어요.</p>
              </div>
            )}
            {view === 'storage' && (
              <div className="plan-stack">
                <SectionHead title="저장 공간" />
                {wid ? (
                  <div className="plan-panel plan-pad plan-stack">
                    <div className="plan-inline"><Tile icon={HardDrive} /><h3>계정별 저장 공간</h3></div>
                    <p className="plan-meta">업로드한 계정의 사용량으로 집계해요. 공유 파일은 중복으로 세지 않아요.</p>
                    <div className="plan-actions"><Link className="plan-btn" to="/plans?view=storage">내 파일 보기 <ArrowRight /></Link></div>
                  </div>
                ) : (
                  <>
                    <section className="plan-panel plan-pad plan-storage">
                      <div className="plan-inline"><Tile icon={HardDrive} /><strong>실제 저장 공간</strong></div>
                      <StorageValue used={used} limit={limit} />
                      <StorageBar used={used} limit={limit} />
                    </section>
                    <section className="plan-panel">
                      <header className="plan-table-head"><h2>파일 목록</h2><p className="plan-meta">용량이 큰 파일 10개</p></header>
                      {!data.files?.length ? (
                        <div className="plan-empty plan-table-empty"><Tile icon={FileText} /><p>저장한 파일이 없어요.</p></div>
                      ) : (
                        <div className="plan-scroll" tabIndex={0} role="region" aria-label="파일별 용량">
                          <table className="plan-table">
                            <thead><tr><th scope="col">파일명</th><th scope="col">관리</th><th scope="col">크기</th></tr></thead>
                            <tbody>
                              {data.files.map((file, index) => (
                                <tr key={index}>
                                  <th scope="row"><div className="plan-inline plan-file"><FileText /><span>{file.name}</span></div></th>
                                  <td>{file.project ? (
                                    <Link className="plan-text-link" to={'/projects/' + file.project + '?section=files'}>프로젝트 열기</Link>
                                  ) : '원본에서 관리'}</td>
                                  <td><strong>{bytes(file.size)}</strong></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                    <p className="plan-meta">용량이 부족하면 원본 프로젝트에서 파일을 정리하거나 외부 링크로 공유하세요.</p>
                  </>
                )}
              </div>
            )}
            {view === 'history' && (
              <>
                <SectionHead title="결제 내역" detail="이 화면에서 완료한 모의 결제 내역을 볼 수 있어요." />
                {history.length ? (
                  <div className="plan-panel plan-scroll" role="region" aria-label="결제 체험 내역" tabIndex={0}>
                    <table className="plan-table">
                      <thead><tr><th scope="col">항목</th><th scope="col">날짜</th><th scope="col" className="plan-optional">상태</th><th scope="col">금액</th></tr></thead>
                      <tbody>{history.map((entry, index) => (
                        <tr key={index}>
                          <th scope="row"><button type="button" className="plan-btn plan-btn-quiet" onClick={() => showReceipt(entry)}>{entry.order.label}</button></th>
                          <td>{historyDate.format(entry.date)}</td>
                          <td className="plan-optional"><span className="plan-chip plan-chip-dot">체험 완료</span></td>
                          <td><strong>{won(entry.order.price)}</strong></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : (
                  <div className="plan-panel plan-empty">
                    <Tile icon={Receipt} /><h3>아직 결제 체험 내역이 없어요</h3>
                    <p className="plan-meta">요금제 변경이나 가상 충전을 완료하면 여기에 표시돼요.</p>
                    {compareLink}
                  </div>
                )}
              </>
            )}
            {view === 'seats' && wid && (
              <div className="plan-stack">
                <SectionHead title="팀 좌석" detail="내부 구성원의 좌석 수를 확인하고 추가를 체험해 보세요." />
                <section className="plan-panel plan-pad plan-credit-balance">
                  <div className="plan-credit-value">
                    <div className="plan-inline"><Tile icon={Users} /><h3>내부 구성원</h3></div>
                    <strong className="plan-value">{number(seatsUsed)}<span>명</span></strong>
                    <p className="plan-meta">외부 협업자는 무료로 초대할 수 있어요.</p>
                  </div>
                  <dl className="plan-credit-aside">
                    <div className="plan-between"><dt>체험 포함 좌석</dt><dd>{plan.seats ?? 0}명</dd></div>
                    <div className="plan-between"><dt>체험 추가 좌석</dt><dd>{seats}명</dd></div>
                    <div className="plan-between"><dt>체험 좌석 합계</dt><dd>{totalSeats}명</dd></div>
                  </dl>
                </section>
                <div className="plan-panel plan-pad plan-between plan-seat-actions">
                  <div><h3>좌석 추가</h3><p className="plan-meta">Business에서 내부 좌석을 추가할 수 있어요.</p></div>
                  {plan.name === 'Business' ? (
                    <button type="button" className="plan-btn plan-btn-primary" onClick={() =>
                      open({ type: 'seat', label: '내부 좌석 1명 추가 · 매월', price: 7900 })
                    }>좌석 추가 체험 · 월 7,900원</button>
                  ) : compareLink}
                </div>
                <div className="plan-actions">
                  <Link className="plan-btn" to={settings}>팀원 관리 <ArrowRight /></Link>
                </div>
              </div>
            )}
            {!wid && (
              <section hidden={view !== 'brand'}>
                <SectionHead title="고객 화면" detail="로고와 색상을 미리 볼 수 있어요. 실제 고객 화면에는 적용되지 않아요.">
                  <span className="plan-chip">Pro 미리보기</span>
                </SectionHead>
                <PlansBrand />
              </section>
            )}
          </>
        )}
      </div>
      <footer className="plan-meta plan-footer"><span>{wid ? '기업 구독' : '개인 구독'}</span><span>새로고침하면 요금제와 결제 주기만 유지돼요.</span></footer>
      {order && (
        <Dialog open title={failed ? '결제 실패 체험' : '변경 내용 확인'} onClose={() => checkout(undefined)}
          footer={
            <>
              <button type="button" className="plan-btn" onClick={() => checkout(undefined)}>취소</button>
              {!!order.price && !failed && <button type="button" className="plan-btn plan-btn-quiet" onClick={() => {
                checkoutAction.current?.focus()
                fail(true)
              }}>실패 체험</button>}
              <button ref={checkoutAction} type="button" className="plan-btn plan-btn-primary" onClick={failed ? () => fail(false) : confirm}>
                {failed ? '결제수단 변경 후 재시도 체험' : '체험에 적용'}
              </button>
            </>
          }>
          {failed ? <p className="plan-error" role="alert">결제되지 않았어요. 기존 이용 상태는 유지돼요.</p> : (
            <>
              <div className="plan-dialog-total plan-between"><strong>{order.label}</strong><strong>{won(order.price)}</strong></div>
              <p className="plan-meta">부가세 포함 · {order.type === 'credits' ? '일회성 충전' : '변경 후 한 주기 기준'} · 체험에만 반영돼요.</p>
              {order.type === 'plan' && warnings(order.plan).map((warning) => <p key={warning} className="plan-meta">{warning}</p>)}
            </>
          )}
        </Dialog>
      )}
      {receipt && (
        <Dialog open title="결제 상세" onClose={() => showReceipt(undefined)} footer={
          <button type="button" className="plan-btn plan-btn-primary" onClick={() => showReceipt(undefined)}>확인</button>
        }>
          <div className="plan-dialog-total plan-between"><strong>{receipt.order.label}</strong><strong>{won(receipt.order.price)}</strong></div>
          <p className="plan-meta">체험 내역 · {historyDate.format(receipt.date)} · 실제 영수증으로 사용할 수 없어요.</p>
        </Dialog>
      )}
    </div>
  )
}
