import { useCallback, useRef, useState, type ChangeEvent, type CSSProperties } from 'react'
import { ArrowUpFromLine, Check, LayoutTemplate } from 'lucide-react'

const swatches = [
  ['#242424', '차콜'],
  ['#3b5262', '블루 그레이'],
  ['#3e5548', '포레스트'],
  ['#65505f', '모브'],
  ['#ab8965', '샌드'],
] as const
const validColor = /^#[0-9a-f]{6}$/i

function contrast(hex: string) {
  const linearChannel = (start: number) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4
  }
  return .2126 * linearChannel(1) + .7152 * linearChannel(3) + .0722 * linearChannel(5) > .179 ? '#111' : '#fff'
}

export function PlansBrand() {
  const [logo, setLogo] = useState<{ src: string; name: string }>()
  const [logoError, setLogoError] = useState('')
  const [color, setColor] = useState<string>(swatches[0][0])
  const [colorText, setColorText] = useState<string>(swatches[0][0].toUpperCase())
  const [review, setReview] = useState<'idle' | 'editing' | 'approved' | 'sent'>('idle')
  const [feedback, setFeedback] = useState('')
  const [feedbackError, setFeedbackError] = useState(false)
  const uploadVersion = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const requestButton = useRef<HTMLButtonElement>(null)
  const focusFeedback = useCallback((textarea: HTMLTextAreaElement | null) => { textarea?.focus() }, [])

  function applyColor(value: string) {
    setColor(value.toLowerCase())
    setColorText(value.toUpperCase())
  }

  function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    event.target.value = ''
    const version = ++uploadVersion.current
    setLogoError('')
    if (file.size > 2000000 || !['image/png', 'image/jpeg'].includes(file.type)) {
      setLogoError('2MB 이하의 PNG 또는 JPG를 선택하세요.')
      return
    }
    const reader = new FileReader()
    reader.onerror = () => {
      if (version === uploadVersion.current) setLogoError('이미지를 읽을 수 없어요.')
    }
    reader.onload = () => {
      if (version !== uploadVersion.current || typeof reader.result !== 'string') return
      const src = reader.result
      const image = new Image()
      image.onload = () => {
        if (version === uploadVersion.current) setLogo({ src, name: file.name })
      }
      image.onerror = () => {
        if (version === uploadVersion.current) setLogoError('이미지를 열 수 없어요.')
      }
      image.src = src
    }
    reader.readAsDataURL(file)
  }

  return (
    <div className="plan-brand-grid">
      <section className="plan-panel plan-pad plan-brand-form">
        <h3>브랜드 설정</h3>
        <fieldset>
          <legend>로고 이미지</legend>
          <label className="plan-upload">
            <input
              ref={fileInput}
              className="plan-sr"
              type="file"
              accept="image/png,image/jpeg"
              aria-label="로고 이미지 (PNG 또는 JPG, 최대 2MB)"
              onChange={upload}
            />
            {logo ? <img src={logo.src} alt="" /> : <ArrowUpFromLine />}
            <strong>{logo?.name ?? '이미지 선택'}</strong>
            <small>PNG, JPG · 최대 2MB</small>
          </label>
          {logoError && <p className="plan-error" role="alert">{logoError}</p>}
          {logo && (
            <button type="button" className="plan-btn plan-btn-quiet" onClick={() => {
              ++uploadVersion.current
              setLogo(undefined)
              setLogoError('')
              fileInput.current?.focus()
            }}>
              로고 제거
            </button>
          )}
        </fieldset>
        <fieldset>
          <legend>브랜드 색상</legend>
          <div className="plan-swatches">
            {swatches.map(([value, name]) => (
              <button
                key={value}
                type="button"
                style={{ backgroundColor: value }}
                aria-label={name}
                title={name}
                aria-pressed={color === value}
                onClick={() => applyColor(value)}
              />
            ))}
          </div>
          <div className="plan-inline">
            <label className="plan-meta" htmlFor="plan-brand-color">직접 선택</label>
            <input id="plan-brand-color" type="color" aria-label="브랜드 색상" value={color} onChange={(e) => applyColor(e.target.value)} />
            <input
              className="plan-color-text"
              aria-label="색상 코드"
              aria-invalid={!validColor.test(colorText)}
              value={colorText}
              maxLength={7}
              spellCheck={false}
              onChange={(e) => {
                const value = e.target.value
                if (validColor.test(value)) applyColor(value)
                else setColorText(value)
              }}
              onBlur={() => setColorText(color.toUpperCase())}
            />
          </div>
        </fieldset>
      </section>
      <section className="plan-panel plan-preview-frame" aria-label="고객 검수 페이지 미리보기">
        <div className="plan-preview-bar">
          <i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" /> 고객 검수 페이지
        </div>
        <div className="plan-preview-wrap">
          <article className="plan-preview" style={{ '--plan-brand': color, '--plan-brand-ink': contrast(color) } as CSSProperties}>
            <header className="plan-between">
              <div className="plan-inline plan-preview-logo">
                {logo ? <img src={logo.src} alt="선택한 로고" /> : <><span className="plan-preview-mark"><LayoutTemplate /></span>스튜디오 온</>}
              </div>
              <span className="plan-chip plan-chip-dot">{review === 'approved' ? '승인 완료' : review === 'sent' ? '수정 요청' : '검수 요청'}</span>
            </header>
            <div>
              <p className="plan-meta">스튜디오 온 리뉴얼 · 예시</p>
              <h3>브랜드 시안을 확인해 주세요</h3>
              <p className="plan-meta">시안을 보시고 승인하거나 수정할 부분을 남겨 주세요.</p>
            </div>
            <div className="plan-preview-cover">
              <svg viewBox="0 0 240 84" fill="none" stroke="currentColor" aria-hidden="true">
                {[102, 84, 66, 48].map((x, index) => (
                  <ellipse key={x} cx="170" cy="50" rx={x} ry={42 - index * 8} transform="rotate(-23 170 50)" />
                ))}
              </svg>
              <span>IDENTITY DESIGN</span><b>Studio On</b>
            </div>
            <div className="plan-actions">
              <button type="button" className="plan-btn plan-brand-action" onClick={() => {
                setReview('approved')
                setFeedback('')
                setFeedbackError(false)
              }}>
                시안 승인 <Check />
              </button>
              <button type="button" className="plan-btn" ref={requestButton} onClick={() => setReview('editing')}>수정 요청</button>
            </div>
            {review === 'editing' && (
              <form className="plan-feedback" onSubmit={(e) => {
                e.preventDefault()
                if (!feedback.trim()) {
                  setFeedbackError(true)
                  e.currentTarget.querySelector('textarea')?.focus()
                  return
                }
                setReview('sent')
                setFeedback('')
                setFeedbackError(false)
                requestButton.current?.focus()
              }}>
                <label htmlFor="plan-feedback">수정 요청 내용</label>
                <textarea
                  id="plan-feedback"
                  ref={focusFeedback}
                  value={feedback}
                  aria-invalid={feedbackError}
                  aria-describedby={feedbackError ? 'plan-feedback-error' : undefined}
                  placeholder="수정이 필요한 부분을 적어 주세요."
                  onChange={(e) => {
                    setFeedback(e.target.value)
                    setFeedbackError(false)
                  }}
                />
                {feedbackError && <p id="plan-feedback-error" className="plan-error" role="alert">수정 요청 내용을 적어 주세요.</p>}
                <button type="submit" className="plan-btn">수정 요청 보내기</button>
              </form>
            )}
            <div role="status" className="plan-feedback-result">
              {review === 'approved' && '미리보기에서 시안을 승인했어요.'}
              {review === 'sent' && '미리보기에서 수정 요청을 남겼어요.'}
            </div>
          </article>
        </div>
      </section>
    </div>
  )
}
