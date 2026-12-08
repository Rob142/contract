import { Download, ExternalLink, ZoomIn } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { ApiError } from '../api/client'

import { usePublicPortfolio } from '../api/sharing'
import { ImageLightbox, isImagePath } from '../components/ImageLightbox'
import { Loading } from '../components/ui'
import { avatarInitial, formatFullDate, JOB_TYPE_LABELS } from '../lib/format'
import { useNoIndex } from '../lib/useNoIndex'

/** 로그인 없이 보는 공개 포트폴리오 카드 (/p/:slug) */
export function PublicPortfolioPage() {
  const { slug = '' } = useParams()
  useNoIndex()
  const card = usePublicPortfolio(slug)
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null)

  if (card.isPending) return <Loading />
  if (card.isError) {
    const gone = card.error instanceof ApiError && card.error.status === 404
    return (
      <div className="pub-shell">
        <header className="pub-topbar">
          <div className="pub-topbar-inner">
            <span className="pub-brand">Freelance Hub</span>
          </div>
        </header>
        <main className="app-main client-page pub-main">
          <div className="card">
            <h1 className="page-title">{gone ? '볼 수 없는 포트폴리오예요' : '불러오지 못했어요'}</h1>
            <p className="muted">{gone ? '비공개로 바뀌었거나 주소가 올바르지 않아요.' : '포트폴리오를 잠시 불러올 수 없어요.'}</p>
            {!gone && <button type="button" className="btn btn-secondary" disabled={card.isFetching} onClick={() => void card.refetch()}>다시 시도</button>}
          </div>
        </main>
      </div>
    )
  }

  const c = card.data
  const assets = c.assets.map((asset) => ({
    ...asset,
    href: asset.url ?? `/api/v1/public/portfolio/${slug}/assets/${asset.attachment_id}/file`,
    photo: asset.is_photo || isImagePath(asset.url),
  }))
  const photos = assets.filter((asset) => asset.photo)
  const photoIndex = photos.findIndex((asset) => asset.attachment_id === selectedPhoto)
  const clientVerified = c.quotes.length > 0
  const periodLabel =
    c.period_start || c.period_end
      ? `${c.period_start ? formatFullDate(c.period_start) : '미정'} ~ ${c.period_end ? formatFullDate(c.period_end) : '진행 중'}`
      : '기간 미기재'

  return (
    <div className="pub-shell">
      <header className="pub-topbar">
        <div className="pub-topbar-inner">
          <span className="pub-brand">Freelance Hub</span>
          <span className={clientVerified ? 'badge badge-green pub-verify-pill' : 'badge badge-info pub-verify-pill'}>
            {clientVerified ? '고객 확인 이력' : '프로젝트 기록 연결'}
          </span>
        </div>
      </header>

      <main className="app-main client-page pub-main">
        <section className="card pub-hero-card">
          <div className="pub-author-row">
            <span className="avatar">{avatarInitial(c.freelancer_name)}</span>
            <div className="pub-author-meta">
              <strong>{c.freelancer_name}</strong>
              <span className="badge badge-gray">{JOB_TYPE_LABELS[c.job_type]}</span>
            </div>
          </div>

          <h1 className="page-title pub-title">{c.title}</h1>

          {c.expert_profile_id && (
            <Link to={`/client/experts?expert=${encodeURIComponent(c.expert_profile_id)}`} className="btn btn-primary">
              이 전문가에게 의뢰하기
            </Link>
          )}

          {c.description && <p className="pub-desc">{c.description}</p>}

          <div className="pub-meta-grid">
            <div className="pub-meta-box">
              <span>진행 기간</span>
              <strong>{periodLabel}</strong>
            </div>
            {c.client_name && (
              <div className="pub-meta-box">
                <span>클라이언트</span>
                <strong>{c.client_name}</strong>
              </div>
            )}
          </div>
        </section>

        {c.assets.length > 0 && (
          <section className="card" aria-labelledby="assets-title">
            <h2 id="assets-title" className="card-title">
              결과물 ({c.assets.length})
            </h2>
            <ul className="pub-asset-grid">
              {assets.map((a) => (
                <li key={a.attachment_id}>
                  {a.photo ? (
                    <button
                      type="button"
                      className="pub-asset-card pub-asset-card-photo w-full cursor-zoom-in text-left"
                      aria-label={`${a.title} 확대`}
                      aria-describedby={a.is_photo && a.caption ? `asset-caption-${a.attachment_id}` : undefined}
                      onClick={() => setSelectedPhoto(a.attachment_id)}
                    >
                      <img className="pub-asset-photo" src={a.href} alt={a.title} loading="lazy" referrerPolicy="no-referrer" />
                      <span className="pub-asset-name">{a.title}</span>
                      {a.is_photo && a.caption && (
                        <span
                          id={`asset-caption-${a.attachment_id}`}
                          className="mx-3.5 -mt-1 line-clamp-1 text-xs text-[var(--cb-muted)] [overflow-wrap:anywhere]"
                        >
                          {a.caption}
                        </span>
                      )}
                      <span className="pub-asset-action">
                        사진 보기 <ZoomIn size={13} aria-hidden="true" />
                      </span>
                    </button>
                  ) : (
                    <a
                      href={a.href}
                      className="pub-asset-card"
                      {...(a.url ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    >
                      <span className="pub-asset-name">{a.title}</span>
                      <span className="pub-asset-action">
                        {a.url ? (
                          <>
                            <span>열기</span>
                            <ExternalLink size={13} strokeWidth={2} aria-hidden="true" />
                          </>
                        ) : (
                          <>
                            <span>받기</span>
                            <Download size={13} strokeWidth={2} aria-hidden="true" />
                          </>
                        )}
                      </span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {c.quotes.length > 0 && (
          <section className="card" aria-labelledby="quotes-title">
            <h2 id="quotes-title" className="card-title">
              클라이언트 한마디
            </h2>
            <div className="stack-sm">
              {c.quotes.map((q, idx) => (
                <blockquote key={`${idx}-${q.quote}`} className="pub-quote">
                  <p>{q.quote}</p>
                  <footer className="pub-quote-author">{q.author}</footer>
                </blockquote>
              ))}
            </div>
          </section>
        )}

        <footer className="pub-footer">
          Freelance Hub에서 실제 계약·납품 기록을 바탕으로 발행된 포트폴리오입니다.
        </footer>
      </main>
      {photoIndex >= 0 && (
        <ImageLightbox
          images={photos.map((a) => ({ src: a.href, title: a.title, caption: a.caption ?? undefined, downloadUrl: a.href }))}
          initialIndex={photoIndex}
          onClose={() => setSelectedPhoto(null)}
        />
      )}
    </div>
  )
}
