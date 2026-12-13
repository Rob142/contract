import { lazy, Suspense, type ComponentType } from 'react'
import { Navigate, Route, Routes, useParams } from 'react-router'

import { EntryPage, GuestOnly, RequireAuth } from './components/RouteGuards'

function lazyPage<T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K,
) {
  return lazy(async () => {
    const mod = await loader()
    return { default: mod[exportName] as ComponentType }
  })
}

const LoginPage = lazyPage(() => import('./pages/LoginPage'), 'LoginPage')
const RegisterPage = lazyPage(() => import('./pages/RegisterPage'), 'RegisterPage')
const DashboardPage = lazyPage(() => import('./pages/DashboardPage'), 'DashboardPage')
const CorbelMockupPage = lazyPage(() => import('./pages/CorbelMockupPage'), 'CorbelMockupPage')
const ClientSharePage = lazyPage(() => import('./pages/ClientSharePage'), 'ClientSharePage')
const PlansPage = lazyPage(() => import('./pages/PlansPage'), 'PlansPage')
const PublicPortfolioPage = lazyPage(() => import('./pages/PublicPortfolioPage'), 'PublicPortfolioPage')
const PortfolioPage = lazyPage(() => import('./pages/PortfolioPage'), 'PortfolioPage')
const SettlementPage = lazyPage(() => import('./pages/SettlementPage'), 'SettlementPage')
const ContractProjectPage = lazyPage(() => import('./pages/ContractProjectPage'), 'ContractProjectPage')
const ContractDetailPage = lazyPage(() => import('./pages/ContractDetailPage'), 'ContractDetailPage')
const ContractsPage = lazyPage(() => import('./pages/ContractsPage'), 'ContractsPage')
const InvoiceDetailPage = lazyPage(() => import('./pages/InvoiceDetailPage'), 'InvoiceDetailPage')
const InvoiceFormPage = lazyPage(() => import('./pages/InvoiceFormPage'), 'InvoiceFormPage')
const InvoicesPage = lazyPage(() => import('./pages/InvoicesPage'), 'InvoicesPage')
const NotFoundPage = lazyPage(() => import('./pages/NotFoundPage'), 'NotFoundPage')
const RevisionPage = lazyPage(() => import('./pages/RevisionPage'), 'RevisionPage')
const ProjectDetailPage = lazyPage(() => import('./pages/ProjectDetailPage'), 'ProjectDetailPage')
const ProjectsPage = lazyPage(() => import('./pages/ProjectsPage'), 'ProjectsPage')
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'), 'SettingsPage')
const VerifyEmailPage = lazyPage(() => import('./pages/VerifyEmailPage'), 'VerifyEmailPage')
const FreelancerInquiriesPage = lazyPage(() => import('./pages/InquiriesView'), 'FreelancerInquiriesPage')
const ClientServicePage = lazyPage(() => import('./pages/ClientServicePage'), 'ClientServicePage')
const ClientInvitePage = lazyPage(() => import('./pages/ClientServicePage'), 'ClientInvitePage')
const ClientHome = lazyPage(() => import('./pages/ClientServicePage'), 'ClientHome')
const ProfileEditor = lazyPage(() => import('./pages/ClientServicePage'), 'ProfileEditor')

function ContractAnalysisRedirect() {
  const { contractId = '' } = useParams()
  return <Navigate to={contractId ? `/contracts/${contractId}` : '/contracts'} replace />
}

function RouteFallback() {
  return (
    <div className="center-screen" role="status">
      <div className="spinner" />
      <span className="visually-hidden">화면을 불러오는 중</span>
    </div>
  )
}

export function App() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="share/:token" element={<ClientSharePage />} />
        <Route path="p/:slug" element={<PublicPortfolioPage />} />
        <Route path="mockup/corbel" element={<CorbelMockupPage />} />

        <Route element={<GuestOnly />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="signup" element={<RegisterPage />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route index element={<EntryPage />} />
          <Route path="client" element={<ClientHome />} />
          <Route path="client/invite" element={<ClientInvitePage />} />
          <Route path="client/:section" element={<ClientServicePage />} />
          <Route path="client/projects/:projectId" element={<ClientServicePage />} />
          <Route path="client-profile" element={<ProfileEditor />} />
          <Route path="client-requests" element={<FreelancerInquiriesPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="contracts" element={<ContractsPage />} />
          <Route path="contracts/:contractId" element={<ContractDetailPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="projects/:projectId" element={<ProjectDetailPage />} />
          <Route path="projects/:projectId/revise" element={<RevisionPage />} />
          <Route path="contracts/:contractId/project" element={<ContractProjectPage />} />
          <Route path="contracts/:contractId/analysis" element={<ContractAnalysisRedirect />} />
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="invoices/new" element={<InvoiceFormPage />} />
          <Route path="invoices/:invoiceId" element={<InvoiceDetailPage />} />
          <Route path="invoices/:invoiceId/edit" element={<InvoiceFormPage />} />
          <Route path="settlement" element={<SettlementPage />} />
          <Route path="portfolio" element={<PortfolioPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="plans" element={<PlansPage />} />
          <Route path="verify-email" element={<VerifyEmailPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  )
}
