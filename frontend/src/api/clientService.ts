import { useQuery, type QueryClient } from '@tanstack/react-query'
import { api } from './client'

export const actionQueueKey = ['action-queue'] as const
export const clientServiceKey = (path: string) => ['client-service', path] as const
export const inquiryActionsKey = clientServiceKey('/inquiry-actions')

export function invalidateActionQueues(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: actionQueueKey }),
    qc.invalidateQueries({ queryKey: inquiryActionsKey }),
  ])
}

export const cs = <T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
  api<T>(method, `/client-service${path}`, body)
export async function uploadInquiryFiles(inquiryId: string, files: File[], onUploaded?: (file: File) => void): Promise<void> {
  if (files.length > 10) throw new Error('참고 파일은 최대 10개까지 첨부할 수 있어요.')
  for (const file of files) {
    const upload = new FormData()
    upload.append('file', file)
    await cs('POST', `/inquiries/${inquiryId}/files`, upload)
    onUploaded?.(file)
  }
}
export const useCS = <T>(path: string, enabled = true) =>
  useQuery({
    queryKey: clientServiceKey(path),
    queryFn: () => cs<T>('GET', path),
    enabled,
    retry: false,
    refetchInterval: path === '/inbox' || path === '/inquiry-actions' || /\/(projects|inquiries)(\/|\?|$)/.test(path) ? 10_000 : false,
  })
export type Workspace = { id: string; name: string; role: string }
export type Member = { id: string; name: string; email: string; role: string }
export type Grant = {
  id: string
  name: string
  can_finance: boolean
  can_review?: boolean
  can_terms?: boolean
  approver: boolean
}
export type Work = {
  title: string
  description: string
  contribution: string
  url: string
  image_url?: string | null
  client_name: string
  feedback: string
  assets_consent: boolean
  client_name_consent: boolean
  feedback_consent: boolean
  verified?: boolean
}
export type ProfileService = {
  name: string
  scope: string
  price: string | null
  revisions: number | null
  days: number | null
}

export type Profile = {
  id: string
  name: string
  published?: boolean
  search_visible?: boolean
  headline: string
  bio: string
  job_type: string
  services: string[]
  service_items?: ProfileService[] | null
  scope: string
  price: string | null
  price_type: string
  vat: string
  exclusions: string
  revisions: number | null
  days: number | null
  available_from: string | null
  originals: string
  rights: string
  portfolio: Work[]
  reasons?: string[]
}
export type Review = {
  id: string
  kind: string
  body: string
  target_screen: string | null
  target_page: number | null
  target_seconds: number | null
  device: string | null
  browser: string | null
  attachment_id: string | null
  actor_name: string
  workspace_name: string
  created_at: string
}
export type Delivery = {
  id: string
  delivery_id: string
  title: string
  seq: number
  current: boolean
  state: string
  due_date: string | null
  created_at: string
  payload: {
    note: string
    attachments: {
      id: string
      title: string
      url: string | null
      has_file: boolean
    }[]
    professional_records?: {
      id: string
      kind: string
      title: string
      revision: number
      payload: Record<string, string>
    }[]
    tasks?: { id: string; title: string; status: string; due_date: string | null }[]
  }
  events: Review[]
}
export type ClientTask = {
  id: string
  title: string
  depends_on_task_id: string | null
  due_date: string | null
  status: 'todo' | 'doing' | 'done'
  client_visible: boolean
  label?: string | null
}
export type ClientProject = {
  id: string
  name: string
  status: string
  due_date: string | null
  owner: boolean
  workspace_id: string | null
  workspace_name: string | null
  open_requests: number
  pending_chat: { topic: string; requested_by_me: boolean; can_respond: boolean } | null
  approver_id: string | null
  can_manage: boolean
  can_write: boolean
  can_approve: boolean
  can_review?: boolean
  can_terms?: boolean
  can_finance: boolean
  contract_amount: string | null
  freelancer_name: string
  tasks: ClientTask[]
  deliveries: Delivery[]
  revisions: {
    included: number | null
    used: number
    remaining: number | null
  }
  invoices: {
    id: string
    number: string | null
    title: string
    status: string
    due_date: string | null
    total: string
    paid_amount: string
    balance: string
  }[]
  extra_quotes: {
    id: string
    title: string
    description: string | null
    amount: string
    accepted: boolean
  }[]
  agreement?: {
    seq: number
    payload: QuotePayload
    accepted_at: string
  } | null
}
export type QuotePayload = {
  amount: string
  vat: string
  scope: string
  deliverables: string
  exclusions: string
  revisions: number | null
  revision_policy?: 'unspecified' | 'rounds' | 'per_request'
  due_date: string
  client_due_date: string
  payment: string
  rights: string
  originals: string
}
export type QuotePreparation = {
  state: 'contracted' | 'superseded' | 'ready' | 'requested' | 'required'
  job_type: string | null
  source: 'user_default' | 'accepted_snapshot' | 'unknown'
  readiness_revision: string
  requested_at: string | null
  confirmed_at: string | null
  confirmed_job_type: string | null
  can_request: boolean
  can_confirm: boolean
  can_accept: boolean
  profile_job_type_hint?: string | null
}
export type InquiryAction = {
  inquiry_id: string
  quote_id: string
  quote_seq: number
  title: string
  counterparty_name: string
  workspace_id: string
  side: 'freelancer' | 'client'
  preparation_state: 'requested' | 'ready'
  next_action: string
  view_url: string
}
export type Inquiry = {
  id: string
  workspace_id: string
  freelancer_id: string
  freelancer_name: string
  creator_id: string
  client_name: string
  status: string
  project_id: string | null
  latest_quote_id?: string | null
  view_url?: string | null
  payload: {
    title: string
    purpose: string
    scope: string
    deliverables: string
    budget: string | null
    due_date: string | null
    references: string
  }
  reference_files: { id: string; name: string; size: number; url: string }[]
  quotes: {
    id: string
    seq: number
    payload: QuotePayload
    accepted_at: string | null
    accepted_by?: string | null
    preparation?: QuotePreparation
  }[]
  messages: {
    id: string
    actor_name: string
    body: string
    created_at: string
  }[]
}
export type InviteKind = 'workspace_membership' | 'project_connection' | 'project_review'

export type InvitePreview = {
  status: 'pending' | 'already_accepted'
  invite_kind: InviteKind
  role?: string
  inviter_name?: string
  target_workspace_id?: string | null
  target_workspace_name?: string | null
  target_project_id?: string | null
  target_project_name?: string | null
  workspace_id?: string | null
  project_id?: string | null
  expires_at?: string
  email_matches: boolean
  requires_email_verification: boolean
  preview_revision?: string
  eligible_workspaces?: { id: string; name: string; role: string }[]
  selection_required?: boolean
  granted_permissions?: {
    can_comment: boolean
    can_review: boolean
    can_terms: boolean
    can_finance: boolean
  }
}

export type InviteAcceptance = {
  workspace_id: string
  project_id: string | null
  invite_kind?: InviteKind
  already_accepted?: boolean
}

export type Invitation = {
  id: string
  email: string
  role: string
  invite_kind: InviteKind
  project_id: string | null
  grant_can_review: boolean
  expires_at: string
  used_at: string | null
  revoked_at: string | null
  mail_status: string
  token?: string
}
