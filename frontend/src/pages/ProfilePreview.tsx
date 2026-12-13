import { useId, useState } from 'react'
import { ArrowUpRight, ChevronDown, ImageIcon } from 'lucide-react'
import type { Portfolio } from '../api/sharing'
import type { Work } from '../api/clientService'
import { formatExpertPrice, formatFullDate } from '../lib/format'
import { publicWorkUrl } from './ProfileWorkEditor'

export const PROFILE_VAT = {
  excluded: '부가세 별도',
  included: '부가세 포함',
  not_applicable: '부가세 해당 없음',
}

export function isProfilePrice(value: string) {
  return /^\d{1,14}$/.test(value.trim())
}

export function previewPrice(priceType: string, price: string) {
  return formatExpertPrice({ price_type: priceType, price: isProfilePrice(price) ? price.trim() : null })
}

const contourLines = Array.from({ length: 37 }, (_, index) => {
  const k = index / 36
  const points = Array.from({ length: 101 }, (_, point) => {
    const angle = 2 * Math.PI * point / 100
    const shape = 1 + .16 * Math.cos(3 * angle + k * 2.5) + .11 * Math.sin(5 * angle - .3) + .033 * Math.cos(8 * angle)
    const x = 375 - 85 * k + (28 + 305 * k) * Math.cos(angle) * shape + (22 + 35 * k) * Math.sin(angle)
    const y = 97 + 17 * Math.sin(k * 5) + (11 + 82 * k) * Math.sin(angle) * shape - (12 + 62 * k) * Math.cos(angle)
    return `${point ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
  })
  return <path key={index} d={points.join('') + 'Z'} opacity={.79 - k * .48} strokeWidth={index % 6 === 0 ? 1.05 : .64} />
})

function ContourCover() {
  const gradient = useId()
  return (
    <div className="profile-cover" aria-hidden="true">
      <svg viewBox="0 0 540 170" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false">
        <defs>
          <linearGradient id={gradient} x1="0" y1="1" x2="1" y2="0">
            <stop stopColor="#51514a" />
            <stop offset=".32" stopColor="#c1c1b4" />
            <stop offset=".61" stopColor="#828278" />
            <stop offset=".82" stopColor="#eeeee4" />
            <stop offset="1" stopColor="#74746c" />
          </linearGradient>
        </defs>
        <g stroke={`url(#${gradient})`}>{contourLines}</g>
        <g stroke="#e6e6dc" strokeWidth=".7" opacity=".6">
          <path d="M114 124h12m-6-6v12m315-98h12m-6-6v12m54 104h10m-5-5v10" />
          <circle cx="349" cy="97" r="2" />
        </g>
      </svg>
    </div>
  )
}

function WorkThumbnail({ src }: { src?: string | null }) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span className="profile-work-thumbnail" aria-hidden="true">
      {src && src !== failed
        ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
        : <ImageIcon size={24} />}
    </span>
  )
}

type PreviewService = { id: string; name: string; scope: string; price: string; revisions: string; days: string }

export function ProfilePreview({
  name, job, headline, bio, services, priceType, vat, exclusions, availableFrom, originals, rights, verifiedCards, portfolio,
}: {
  name: string
  job: string
  headline: string
  bio: string
  services: PreviewService[]
  priceType: string
  vat: string
  exclusions: string
  availableFrom: string
  originals: string
  rights: string
  verifiedCards: Portfolio[]
  portfolio: Work[]
}) {
  const publicServices = services.filter((item) => item.name.trim())
  const publicWorks = portfolio.filter((work) => work.assets_consent && publicWorkUrl(work.url))
  return (
    <article className="profile-preview-card" aria-label="공개 프로필 고객 화면">
      <ContourCover />
      <div className="profile-identity">
        {name && <span className="profile-avatar" aria-hidden="true">{Array.from(name.trim())[0]?.toLocaleUpperCase('ko-KR')}</span>}
        <div className="profile-byline">
          {name && <strong>{name}</strong>}
          {job && <span>{job}</span>}
        </div>
        <h3>{headline.trim() || '한 줄 소개를 작성해 주세요.'}</h3>
        {bio.trim() && <p>{bio.trim()}</p>}
      </div>
      <section className="profile-preview-section">
        <h3>제공 업무</h3>
        {publicServices.map((item) => {
          const terms = [
            /^[1-9]\d*$/.test(item.days) && `약 ${item.days}일`,
            /^\d+$/.test(item.revisions) && `포함 수정 ${item.revisions}회`,
            PROFILE_VAT[vat as keyof typeof PROFILE_VAT],
          ].filter(Boolean).join(' · ')
          return (
            <details className="profile-preview-service" key={item.id}>
              <summary>
                <b>{item.name.trim()}</b>
                <strong>{previewPrice(priceType, item.price)}</strong>
                <ChevronDown className="profile-chevron" size={14} aria-hidden="true" />
              </summary>
              <div className="profile-preview-detail">
                {item.scope.trim() && <p>{item.scope.trim()}</p>}
                {terms && <p>{terms}</p>}
                {exclusions.trim() && <p>별도 비용 · {exclusions.trim()}</p>}
                {availableFrom && <p>{formatFullDate(availableFrom)}부터 작업 가능</p>}
                {originals.trim() && <p>원본 파일 · {originals.trim()}</p>}
                {rights.trim() && <p>사용 권한 · {rights.trim()}</p>}
              </div>
            </details>
          )
        })}
        {!publicServices.length && <p className="profile-muted">공개할 업무가 없어요.</p>}
      </section>
      <section className="profile-preview-section">
        <h3>대표 작업</h3>
        {verifiedCards.length + publicWorks.length === 0 && <p className="profile-muted">공개할 작업이 없어요.</p>}
        <div className="profile-work-grid">
          {verifiedCards.map((card) => {
            const photos = card.assets.filter((asset) => asset.is_photo)
            const cover = photos.find((photo) => photo.attachment_id === card.cover_attachment_id) ?? photos[0]
            const slug = encodeURIComponent(card.share_slug ?? '')
            const image = cover && `/api/v1/public/portfolio/${slug}/assets/${encodeURIComponent(cover.attachment_id)}/file`
            return (
              <details className="profile-work-card" key={card.id}>
                <summary>
                  <WorkThumbnail src={image} />
                  <span><b>{card.title}</b><small>검증 포트폴리오 · 상세 보기</small></span>
                </summary>
                <div className="profile-preview-detail">
                  {card.description && <p>{card.description}</p>}
                  <p>사진 {photos.length}장 · 전체 공개</p>
                  <a href={`/p/${slug}`} target="_blank" rel="noopener noreferrer">공개 카드 열기 <ArrowUpRight size={12} aria-hidden="true" /></a>
                </div>
              </details>
            )
          })}
          {publicWorks.map((work, index) => (
            <details className="profile-work-card" key={`external-${index}`}>
              <summary>
                <WorkThumbnail src={publicWorkUrl(work.image_url)} />
                <span><b>{work.title}</b><small>외부 작업 · 상세 보기</small></span>
              </summary>
              <div className="profile-preview-detail">
                <p>{work.description}</p>
                <p>맡은 범위 · {work.contribution}</p>
                {work.client_name_consent && work.client_name && <p>고객 · {work.client_name}</p>}
                {work.feedback_consent && work.feedback && <p>피드백 · {work.feedback}</p>}
                <a href={publicWorkUrl(work.url) ?? undefined} target="_blank" rel="noopener noreferrer">작업 열기 <ArrowUpRight size={12} aria-hidden="true" /></a>
              </div>
            </details>
          ))}
        </div>
      </section>
    </article>
  )
}
