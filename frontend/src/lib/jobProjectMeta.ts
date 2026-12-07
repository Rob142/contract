import type { JobType } from '../api/auth'
import type { components } from '../api/schema'

export type ProjectJobDetailsInput = components['schemas']['ProjectJobDetails-Input']
export type ProjectJobDetailsOutput = components['schemas']['ProjectJobDetails-Output']

export const WRITING_TYPE_OPTIONS = [
  { value: '', label: '선택 안 함' },
  { value: 'blog_social', label: '블로그·SNS 콘텐츠' },
  { value: 'article', label: '기사·칼럼' },
  { value: 'copywriting', label: '광고 카피라이팅' },
  { value: 'script', label: '대본·시나리오' },
  { value: 'other', label: '기타' },
] as const

export const WRITING_TYPE_LABELS: Record<string, string> = {
  blog_social: '블로그·SNS 콘텐츠',
  article: '기사·칼럼',
  copywriting: '광고 카피라이팅',
  script: '대본·시나리오',
  other: '기타',
}

export const COLLABORATION_OPTIONS = [
  { value: '', label: '선택 안 함' },
  { value: 'branded', label: '브랜디드 콘텐츠' },
  { value: 'ppl', label: 'PPL' },
] as const

export const COLLABORATION_LABELS: Record<string, string> = {
  branded: '브랜디드 콘텐츠',
  ppl: 'PPL',
}

export const MARKETING_TYPE_OPTIONS = [
  { value: '', label: '선택 안 함' },
  { value: 'social', label: 'SNS 채널 운영' },
  { value: 'performance', label: '퍼포먼스 마케팅' },
  { value: 'content', label: '콘텐츠 마케팅' },
  { value: 'brand', label: '브랜드 마케팅' },
  { value: 'seo', label: '검색·SEO 마케팅' },
  { value: 'influencer', label: '인플루언서 마케팅' },
  { value: 'other', label: '기타' },
] as const

export const MARKETING_TYPE_LABELS: Record<string, string> = {
  social: 'SNS 채널 운영',
  performance: '퍼포먼스 마케팅',
  content: '콘텐츠 마케팅',
  brand: '브랜드 마케팅',
  seo: '검색·SEO 마케팅',
  influencer: '인플루언서 마케팅',
  other: '기타',
}

export const AD_COST_OPTIONS = [
  { value: '', label: '선택 안 함' },
  { value: 'client', label: '거래처 직접 결제' },
  { value: 'reimbursed', label: '마케터 선결제 후 거래처 정산' },
  { value: 'included', label: '계약 금액에 광고비 포함' },
  { value: 'unknown', label: '미확인' },
] as const

export const AD_COST_LABELS: Record<string, string> = {
  client: '거래처 직접 결제',
  reimbursed: '마케터 선결제 후 거래처 정산',
  included: '계약 금액에 광고비 포함',
  unknown: '미확인',
}

export const PERF_OBLIGATION_OPTIONS = [
  { value: 'none', label: '성과 보장 의무 없음' },
  { value: 'required', label: '계약상 성과 달성 의무 있음' },
  { value: 'unknown', label: '미확인 / 계약서 확인 필요' },
] as const

export const PERF_OBLIGATION_LABELS: Record<string, string> = {
  none: '성과 보장 의무 없음',
  required: '계약상 성과 달성 의무 있음',
  unknown: '미확인 / 계약서 확인 필요',
}

export function dueLabelForJob(jobType: JobType | '' | null | undefined): string {
  if (jobType === 'video') return '최종 업로드일'
  if (jobType === 'writing') return '최종 원고 납품일'
  if (jobType === 'marketing') return '업무 종료일'
  return '최종 납기'
}

export function deliverablesLabelForJob(jobType: JobType | '' | null | undefined): string {
  if (jobType === 'video') return '영상 형식·개수 (선택)'
  if (jobType === 'writing') return '원고 분량·수량 (선택)'
  if (jobType === 'marketing') return '업무 범위 및 산출물 (선택)'
  return '산출물 요약 (선택)'
}

export function deliverablesPlaceholderForJob(jobType: JobType | '' | null | undefined): string {
  if (jobType === 'video') return '예: 롱폼 1편, 숏폼 2편'
  if (jobType === 'writing') return '예: 2,000자 × 3편'
  if (jobType === 'marketing') return '예: 메타 광고 운영, 주간 리포트 4회'
  return '예: 주요 산출물 종류·수량'
}

export function usageScopeLabelForJob(jobType: JobType | '' | null | undefined): string {
  if (jobType === 'video') return '영상 활용 범위 (선택)'
  if (jobType === 'writing') return '원고 활용 범위 (선택)'
  return '제작물 활용 범위 (선택)'
}

export function usageScopePlaceholderForJob(jobType: JobType | '' | null | undefined): string {
  if (jobType === 'video') return '예: 자사 채널 1년, 광고 2차 활용 별도 협의'
  if (jobType === 'writing') return '예: 기업 공식 블로그 게시, 2차 활용 불가'
  return '예: 사용 매체·기간·2차 활용 여부'
}
