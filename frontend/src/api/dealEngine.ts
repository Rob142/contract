import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { meKey } from './auth'
import { api, ApiError } from './client'
import { actionQueueKey, clientServiceKey, cs, invalidateActionQueues, type InvitePreview } from './clientService'
import { invoiceKeys } from './invoices'
import { keys } from './projects'
import { sharingKeys } from './sharing'
import type { components } from './schema'

export interface BlockReason {
  code: string
  message: string
  actor_side: 'client' | 'freelancer' | 'both'
  target_id: string | null
}

export interface ScopeVersionItem {
  id: string
  seq: number
  source_kind: string
  source_id: string | null
  status: string
  total_amount: string | null
  included_revisions: number | null
  due_date: string | null
  client_due_date: string | null
  scope_summary: string
  exclusions: string
  payment_summary: string
  rate_plan: Record<string, unknown>
  external_source_ref: string | null
  accepted_by: string | null
  accepted_at: string | null
  created_at: string
}

export interface ObligationItem {
  id: string
  seq: number
  kind: 'deliverable' | 'material' | 'session' | 'handover' | string
  title: string
  acceptance_criteria: string
  due_date: string | null
  status: string
  material_note: string
  submitted_at: string | null
  decided_at: string | null
  approved_delivery_version_id: string | null
}

export interface ChangeProposalItem {
  id: string
  seq: number
  base_scope_version_id: string
  title: string
  reason: string
  before_scope: string
  after_scope: string
  amount_delta: string | null
  due_date_delta_days: number
  counts_as_revision: boolean
  work_started_before_agreement: boolean
  source_kind: string
  source_id: string | null
  extra_quote_id: string | null
  status: 'proposed' | 'accepted' | 'rejected' | 'withdrawn' | string
  proposed_by: string
  decided_by: string | null
  decided_at: string | null
  applied_scope_version_id: string | null
  applied_at: string | null
  created_at: string
}

export interface EntitlementItem {
  id: string
  seq: number
  kind: string
  label: string
  amount: string
  due_date: string | null
  obligation_id: string | null
  payment_term_id: string | null
  extra_quote_id: string | null
  change_proposal_id: string | null
  professional_record_id: string | null
  conflict_status: string
  conflict_note: string
  external_conflict_amount: string | null
  billed_amount: string
  drafted_amount: string
  remaining_amount: string
  eligibility_status: 'eligible' | 'blocked' | 'partially_billed' | 'exhausted'
  block_reasons: BlockReason[]
  created_at: string
}

export interface EngineMemberItem {
  user_id: string
  name: string
  email: string
  workspace_role: string
  approver: boolean
  can_comment: boolean
  can_review: boolean
  can_terms: boolean
  can_finance: boolean
}

export interface AdvisoryLedger {
  allowance_sessions: number
  used_sessions: number
  remaining_sessions: number
  overage_sessions: number
  allowance_minutes: number
  used_minutes: number
  remaining_minutes: number
}

export interface DealEngineSummary {
  project_id: string
  project_name: string
  job_type: string
  specialty: string | null
  advisory_ledger?: AdvisoryLedger | null
  viewer_permissions: {
    is_owner: boolean
    can_manage?: boolean
    can_review: boolean
    can_terms: boolean
    can_finance: boolean
  }
  active_scope_version_id: string | null
  scope_versions: ScopeVersionItem[]
  obligations: ObligationItem[]
  change_proposals: ChangeProposalItem[]
  entitlements: EntitlementItem[]
  states: {
    lifecycle: string
    work_closed_at: string | null
    settlement_closed_at: string | null
    closure_reason: string | null
    closure_note: string
    derived_flags: {
      materials_missing: boolean
      awaiting_review: boolean
      pending_changes: boolean
      external_conflict: boolean
      unbilled: boolean
      receivable_outstanding: boolean
      overdue_review: boolean
    }
    closure_readiness?: {
      can_close_work: boolean
      can_close_settlement: boolean
    }
    money_summary: {
      contract_total: string
      eligible_to_bill_total: string
      blocked_total: string
      paid_total: string
      receivable_total: string
    } | null
  }
  members: EngineMemberItem[]
}

export interface ActionQueueItem {
  key: string
  side: 'freelancer' | 'client'
  category: string
  priority: number
  project_id: string | null
  project_name: string
  counterparty_name: string
  title: string
  detail: string
  target_id: string
  payment_term_id?: string | null
  version_ref: string
  required_action: string
  is_overdue: boolean
  href: string
}

export interface AiDraftItem {
  id: string
  title: string
  classification: string
  rationale: string
  source_ref: string
  selected: boolean
  deadline?: string | null
}

export interface AiCitation {
  source_type: string
  source_id: string
  label: string
  excerpt: string
}

export type AiEventKind =
  | 'inquiry_questions'
  | 'feedback_scope_triage'
  | 'schedule_status_report'
  | 'billing_readiness_explain'
  | 'quote_draft'
  | 'material_gap_check'
  | 'meeting_notes_summary'
  | 'requirements_to_tasks'

export interface AiDraft {
  id: string
  project_id: string
  event_kind: AiEventKind
  source_scope_version_id: string | null
  source_delivery_version_id: string | null
  status: 'suggested' | 'edited' | 'applied' | 'dismissed' | 'stale'
  mode: 'llm' | 'rule_fallback'
  model_id?: string | null
  input_tokens?: number | null
  output_tokens?: number | null
  estimated_cost_krw?: string | null
  summary: string
  items: AiDraftItem[]
  citations: AiCitation[]
  created_at: string
}

export interface AiDraftsResponse {
  ai_external_enabled: boolean
  ai_call_budget: number
  ai_calls_used: number
  drafts: AiDraft[]
  usage_summary?: {
    total_drafts: number
    llm_calls: number
    fallback_calls: number
    total_input_tokens: number
    total_output_tokens: number
    total_estimated_cost_krw: string
  } | null
}

export interface AiCreditLedgerItem {
  id: string
  delta: number
  balance_after: number
  action_kind: string
  label: string
  project_id: string | null
  note: string
  created_at: string
}

export interface AiCreditSummary {
  balance: number
  initial_grant: number
  costs: Record<string, number>
  has_server_ai: boolean
  active_model: string | null
  using_personal_key: boolean
  ledger: AiCreditLedgerItem[]
}

export interface AiChatLink {
  label: string
  href: string
}

export type AiChatExecutedAction = components['schemas']['AiChatActionOut']
export type AiProjectDraft = components['schemas']['AiProjectDraftOut']
export type AiProjectDraftTask = components['schemas']['AiProjectDraftTaskOut']
export type AiProjectDraftApplyIn = components['schemas']['AiProjectDraftApplyIn']
export type AiProjectDraftApplyOut = components['schemas']['AiProjectDraftApplyOut']

export interface AiChatResponse {
  reply: string
  mode: 'llm' | 'rule_fallback'
  model_id: string
  credits_used: number
  credits_remaining: number
  links: AiChatLink[]
  executed_actions?: AiChatExecutedAction[]
}

export const aiCreditsKey = ['ai-credits'] as const

export interface EmailVerificationStatus {
  email: string
  email_verified: boolean
  email_verified_at: string | null
  verified_email: string | null
  require_for_new_grants: boolean
}

export interface WorkspaceRecoveryResponse {
  projects: { project_id: string; project_name: string; vacant: boolean; active_member_count: number }[]
  requests: {
    id: string
    project_id: string
    project_name: string
    requested_by_name: string
    proposed_manager_id: string
    proposed_manager_name: string
    reason: string
    status: string
    created_at: string
  }[]
}

export function useDealEngine(projectId: string, enabled = true) {
  return useQuery({
    queryKey: ['deal-engine', projectId],
    queryFn: () => api<DealEngineSummary>('GET', `/projects/${projectId}/engine`),
    enabled: Boolean(projectId) && enabled,
  })
}

export function useActionQueue(enabled = true) {
  return useQuery({
    queryKey: actionQueueKey,
    queryFn: () => cs<ActionQueueItem[]>('GET', '/action-queue'),
    enabled,
    staleTime: 15_000,
  })
}

export function useCreateObligation(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      kind: 'deliverable' | 'material' | 'session' | 'handover'
      title: string
      acceptance_criteria?: string
      due_date?: string | null
      create_entitlement_amount?: string | null
      entitlement_kind?: 'deposit' | 'milestone_approval' | 'extra_change' | 'overtime_verified' | 'manual'
    }) => api<DealEngineSummary>('POST', `/projects/${projectId}/engine/obligations`, body),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      void invalidateActionQueues(qc)
    },
  })
}

export function useSubmitMaterial(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ obligationId, note }: { obligationId: string; note: string }) =>
      api<DealEngineSummary>('POST', `/projects/${projectId}/engine/obligations/${obligationId}/submit-material`, {
        note,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      void invalidateActionQueues(qc)
    },
  })
}

export function useConfirmMaterial(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      obligationId,
      decision,
      note,
    }: {
      obligationId: string
      decision: 'sufficient' | 'needs_more'
      note: string
    }) =>
      api<DealEngineSummary>('POST', `/projects/${projectId}/engine/obligations/${obligationId}/confirm-material`, {
        decision,
        note,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      void invalidateActionQueues(qc)
    },
  })
}

export function useCreateChangeProposal(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      title: string
      reason: string
      before_scope: string
      after_scope: string
      amount_delta: string
      due_date_delta_days: number
    }) => api<DealEngineSummary>('POST', `/projects/${projectId}/engine/change-proposals`, body),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      void invalidateActionQueues(qc)
    },
  })
}

export function useDecideChangeProposal(projectId: string) {
  const qc = useQueryClient()
  const summaryKey = ['deal-engine', projectId]
  return useMutation({
    mutationFn: ({ proposalId, decision }: { proposalId: string; decision: 'accepted' | 'rejected' | 'withdrawn' }) =>
      api<DealEngineSummary>('POST', `/projects/${projectId}/engine/change-proposals/${proposalId}/decide`, {
        decision,
      }),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        return qc.invalidateQueries({ queryKey: summaryKey })
      }
    },
    onSuccess: async (data) => {
      qc.setQueryData(summaryKey, data)
      await Promise.all([
        qc.invalidateQueries({ queryKey: summaryKey }),
        qc.invalidateQueries({ queryKey: keys.projects }),
        qc.invalidateQueries({ queryKey: keys.dashboard }),
        qc.invalidateQueries({ queryKey: clientServiceKey(`/projects/${projectId}`) }),
        qc.invalidateQueries({ queryKey: sharingKeys.revisions(projectId) }),
        qc.invalidateQueries({ queryKey: ['public'] }),
        qc.invalidateQueries({ queryKey: invoiceKeys.all }),
        qc.invalidateQueries({ queryKey: ['ai-drafts', projectId] }),
        invalidateActionQueues(qc),
      ])
    },
  })
}

export function useDraftEntitlementInvoice(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (entitlementId: string) =>
      api<{ id: string }>('POST', `/projects/${projectId}/engine/entitlements/${entitlementId}/draft-invoice`, {}),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['deal-engine', projectId] })
      void qc.invalidateQueries({ queryKey: ['invoices'] })
      void invalidateActionQueues(qc)
    },
  })
}

export function useCloseWork(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { reason: 'normal' | 'cancelled' | 'disputed'; note: string }) =>
      api<DealEngineSummary>('POST', `/projects/${projectId}/engine/close-work`, body),
    onSuccess: async (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.projects }),
        qc.invalidateQueries({ queryKey: keys.dashboard }),
        qc.invalidateQueries({ queryKey: clientServiceKey(`/projects/${projectId}`) }),
        invalidateActionQueues(qc),
      ])
    },
  })
}

export function useCloseSettlement(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { reason: 'normal' | 'cancelled' | 'disputed'; note: string }) =>
      api<DealEngineSummary>('POST', `/projects/${projectId}/engine/close-settlement`, body),
    onSuccess: async (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.projects }),
        qc.invalidateQueries({ queryKey: keys.dashboard }),
        qc.invalidateQueries({ queryKey: clientServiceKey(`/projects/${projectId}`) }),
        invalidateActionQueues(qc),
      ])
    },
  })
}

export function useUpdateMemberPermissions(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      userId,
      can_finance,
      can_review,
      can_terms,
      approver,
    }: {
      userId: string
      can_finance: boolean
      can_review: boolean
      can_terms: boolean
      approver: boolean
    }) =>
      api<DealEngineSummary>('PATCH', `/projects/${projectId}/engine/members/${userId}/permissions`, {
        can_finance,
        can_review,
        can_terms,
        approver,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      void invalidateActionQueues(qc)
    },
  })
}

export function useAiDrafts(projectId: string, enabled = true) {
  return useQuery({
    queryKey: ['ai-drafts', projectId],
    queryFn: () => api<AiDraftsResponse>('GET', `/projects/${projectId}/ai/drafts`),
    enabled: Boolean(projectId) && enabled,
  })
}

export function useUpdateAiSettings(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { ai_external_enabled: boolean; ai_call_budget: number }) =>
      api('PUT', `/projects/${projectId}/ai/settings`, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ai-drafts', projectId] }),
  })
}

export function useAiCredits(enabled = true) {
  return useQuery({
    queryKey: aiCreditsKey,
    queryFn: () => api<AiCreditSummary>('GET', '/ai/credits'),
    enabled,
    staleTime: 15_000,
  })
}

export function useAiChat() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      message: string
      project_id?: string | null
      history?: { role: 'user' | 'assistant'; content: string }[]
    }) => api<AiChatResponse>('POST', '/ai/chat', body),
    onSuccess: (data) => {
      void qc.invalidateQueries({ queryKey: aiCreditsKey })
      if (data.executed_actions && data.executed_actions.length > 0) {
        void qc.invalidateQueries({ queryKey: ['personal-calendar'] })
        void qc.invalidateQueries({ queryKey: ['project-calendar'] })
        void qc.invalidateQueries({ queryKey: keys.dashboard })
        void qc.invalidateQueries({ queryKey: keys.projects })
        for (const act of data.executed_actions) {
          if (act.project_id) {
            void qc.invalidateQueries({ queryKey: keys.tasks(act.project_id) })
          }
        }
      }
    },
  })
}

export function useGenerateAiDraft(defaultProjectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId = defaultProjectId, ...body }: {
      projectId?: string
      event_kind: AiEventKind
      source_text?: string | null
    }) =>
      api<AiDraft>('POST', `/projects/${projectId}/ai/drafts/generate`, body),
    onSuccess: (_, { projectId = defaultProjectId }) => {
      void qc.invalidateQueries({ queryKey: ['ai-drafts', projectId] })
      void qc.invalidateQueries({ queryKey: aiCreditsKey })
    },
  })
}

export function useCreateProjectDraft() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ file, sourceText }: { file?: File | null; sourceText?: string }) => {
      const form = new FormData()
      if (file) form.append('file', file)
      const text = sourceText?.trim()
      if (text) form.append('source_text', text)
      return api<AiProjectDraft>('POST', '/ai/project-draft', form)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: aiCreditsKey })
    },
  })
}

export function useApplyProjectDraft() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AiProjectDraftApplyIn) =>
      api<AiProjectDraftApplyOut>('POST', '/ai/project-draft/apply', body),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: keys.projects }),
      qc.invalidateQueries({ queryKey: keys.clients }),
      qc.invalidateQueries({ queryKey: keys.dashboard }),
      qc.invalidateQueries({ queryKey: ['personal-calendar'] }),
      qc.invalidateQueries({ queryKey: ['project-calendar'] }),
      qc.invalidateQueries({ queryKey: ['client-service'] }),
      invalidateActionQueues(qc),
    ]),
  })
}

export function useExtractBrief(defaultProjectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ projectId = defaultProjectId, file, sourceText, fromContract }: {
      projectId?: string
      file?: File | null
      sourceText?: string
      fromContract?: boolean
    }) => {
      const form = new FormData()
      if (file) form.append('file', file)
      if (sourceText?.trim()) form.append('source_text', sourceText.trim())
      if (fromContract) form.append('from_contract', 'true')
      const res = await fetch(`/api/v1/projects/${projectId}/ai/extract-brief`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        body: form,
      })
      const data: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        const error = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error
        throw new ApiError(res.status, error?.code ?? 'http_error', error?.message ?? res.statusText, error?.details)
      }
      return data as AiDraft
    },
    onSuccess: (_, { projectId = defaultProjectId }) => {
      void qc.invalidateQueries({ queryKey: ['ai-drafts', projectId] })
      void qc.invalidateQueries({ queryKey: aiCreditsKey })
    },
  })
}

export function useUpdateAiDraft(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      draftId,
      status,
      summary,
      items,
    }: {
      draftId: string
      status?: 'edited' | 'dismissed'
      summary?: string
      items?: AiDraftItem[]
    }) =>
      api<AiDraft>('PATCH', `/projects/${projectId}/ai/drafts/${draftId}`, {
        ...(status !== undefined ? { status } : {}),
        ...(summary !== undefined ? { summary } : {}),
        ...(items !== undefined ? { items } : {}),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ai-drafts', projectId] }),
  })
}

export function useApplyAiDraft(defaultProjectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ draftId, projectId = defaultProjectId, selected_item_ids }: {
      draftId: string
      projectId?: string
      selected_item_ids?: string[]
    }) =>
      api<{ created_task_ids: string[] }>(
        'POST', `/projects/${projectId}/ai/drafts/${draftId}/apply`, { selected_item_ids },
      ),
    onSuccess: (_, { projectId = defaultProjectId }) => Promise.all([
      qc.invalidateQueries({ queryKey: ['ai-drafts', projectId] }),
      qc.invalidateQueries({ queryKey: ['deal-engine', projectId] }),
      // The projects prefix below refetches active task queries as well.
      qc.invalidateQueries({ queryKey: keys.tasks(projectId), refetchType: 'none' }),
      qc.invalidateQueries({ queryKey: keys.projects }),
      qc.invalidateQueries({ queryKey: keys.dashboard }),
      qc.invalidateQueries({ queryKey: ['personal-calendar'] }),
      qc.invalidateQueries({ queryKey: ['project-calendar'] }),
      qc.invalidateQueries({ queryKey: clientServiceKey(`/projects/${projectId}/conversation`) }),
      qc.invalidateQueries({ queryKey: clientServiceKey(`/projects/${projectId}`) }),
      invalidateActionQueues(qc),
    ]),
  })
}

export function useInvitePreview(token: string) {
  return useQuery({
    queryKey: ['invite-preview', token],
    queryFn: () => cs<InvitePreview>('POST', '/invitations/preview', { token }),
    enabled: token.length >= 8,
    retry: false,
  })
}

export function useEmailVerificationStatus(enabled = true) {
  return useQuery({
    queryKey: ['email-verification-status'],
    queryFn: () => api<EmailVerificationStatus>('GET', '/auth/email-verification/status'),
    enabled,
  })
}

export function useRequestEmailVerification() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<{
        challenge_id?: string
        email: string
        already_verified?: boolean
        verification_token?: string
        verification_path?: string
      }>('POST', '/auth/email-verification/requests'),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['email-verification-status'] }),
  })
}

export function useConfirmEmailVerification() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (token: string) =>
      api<{ email: string; email_verified: boolean }>('POST', '/auth/email-verification/confirm', { token }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['email-verification-status'] })
      void qc.invalidateQueries({ queryKey: meKey })
    },
  })
}

export interface ProjectRecoveryRequest {
  id: string
  project_id: string
  workspace_id: string
  requested_by_name: string
  proposed_manager_id: string
  proposed_manager_name: string
  reason: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | string
  decided_at: string | null
  created_at: string
}

export function useWorkspaceRecovery(workspaceId: string, enabled = true) {
  return useQuery({
    queryKey: ['workspace-recovery', workspaceId],
    queryFn: () => cs<WorkspaceRecoveryResponse>('GET', `/workspaces/${workspaceId}/manager-recovery`),
    enabled: Boolean(workspaceId) && enabled,
  })
}

export function useProjectRecovery(projectId: string, enabled = true) {
  return useQuery({
    queryKey: ['project-recovery', projectId],
    queryFn: () => cs<ProjectRecoveryRequest[]>('GET', `/projects/${projectId}/manager-recovery`),
    enabled: Boolean(projectId) && enabled,
  })
}

export function useDecideManagerRecovery(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ requestId, decision }: { requestId: string; decision: 'approved' | 'rejected' }) =>
      cs<{ id: string; status: string; approver_id: string | null }>(
        'POST',
        `/projects/${projectId}/manager-recovery/${requestId}/decide`,
        { decision },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['project-recovery', projectId] })
      void qc.invalidateQueries({ queryKey: ['deal-engine', projectId] })
      void qc.invalidateQueries({ queryKey: ['client-service', `/projects/${projectId}`] })
      void invalidateActionQueues(qc)
    },
  })
}

export function useRecordExternalConflict(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      entitlement_id: string
      external_source_ref: string
      external_amount: string
      note?: string
    }) => api<DealEngineSummary>('POST', `/projects/${projectId}/engine/external-conflicts`, body),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      void invalidateActionQueues(qc)
    },
  })
}

export function useResolveExternalConflict(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      entitlementId,
      resolution,
      note = '',
    }: {
      entitlementId: string
      resolution: 'keep_current' | 'adopt_external'
      note?: string
    }) =>
      api<DealEngineSummary>('POST', `/projects/${projectId}/engine/entitlements/${entitlementId}/resolve-conflict`, {
        resolution,
        note,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
      void invalidateActionQueues(qc)
      void qc.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}

export function useClassifyReview(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      eventId,
      classification,
      title,
      amount_delta = '0',
      due_date_delta_days = 0,
      reason = '',
    }: {
      eventId: string
      classification: 'in_scope_bug' | 'out_of_scope_change'
      title: string
      amount_delta?: string
      due_date_delta_days?: number
      reason?: string
    }) =>
      api<{
        classification: string
        task_id?: string
        change_proposal_id?: string
        engine: DealEngineSummary
      }>('POST', `/projects/${projectId}/engine/reviews/${eventId}/classify`, {
        classification,
        title,
        amount_delta,
        due_date_delta_days,
        reason,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data.engine)
      void qc.invalidateQueries({ queryKey: ['projects', 'tasks', projectId] })
      void qc.invalidateQueries({ queryKey: ['client-service', `/projects/${projectId}`] })
      void invalidateActionQueues(qc)
    },
  })
}

export function useProposeRevisionChange(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      revisionId,
      title,
      amount_delta,
      due_date_delta_days = 0,
      reason = '',
    }: {
      revisionId: string
      title: string
      amount_delta: string
      due_date_delta_days?: number
      reason?: string
    }) =>
      api<{ change_proposal_id: string; engine: DealEngineSummary }>(
        'POST',
        `/projects/${projectId}/engine/revisions/${revisionId}/propose-change`,
        { title, amount_delta, due_date_delta_days, reason },
      ),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data.engine)
      void invalidateActionQueues(qc)
    },
  })
}

export function useProposePhotoOverage(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      selectionId,
      unit_price,
      due_date_delta_days = 0,
      reason = '',
    }: {
      selectionId: string
      unit_price?: string | null
      due_date_delta_days?: number
      reason?: string
    }) =>
      api<{
        change_proposal_id: string
        overage_cuts: number
        amount_delta: string
        engine: DealEngineSummary
      }>('POST', `/projects/${projectId}/engine/photo-selections/${selectionId}/propose-overage`, {
        ...(unit_price ? { unit_price } : {}),
        due_date_delta_days,
        reason,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data.engine)
      void invalidateActionQueues(qc)
    },
  })
}

export function useUpdateRatePlan(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (rate_plan: Record<string, unknown>) =>
      api<DealEngineSummary>('PUT', `/projects/${projectId}/engine/rate-plan`, { rate_plan }),
    onSuccess: (data) => {
      qc.setQueryData(['deal-engine', projectId], data)
    },
  })
}
