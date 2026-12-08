from fastapi import APIRouter

from app.api.routes import (
    ai_assist,
    analysis,
    attachments,
    auth,
    client_service,
    clients,
    contracts,
    conversations,
    dashboard,
    deal_engine,
    health,
    invoices,
    jobs,
    personal_calendar,
    portfolio,
    professional_workflows,
    project_calendar,
    projects,
    public,
    settlement,
    sharing,
    tasks,
    users,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(dashboard.router)
api_router.include_router(project_calendar.router)
api_router.include_router(clients.router)
api_router.include_router(projects.router)
api_router.include_router(tasks.router)
api_router.include_router(contracts.router)
api_router.include_router(jobs.router)
api_router.include_router(invoices.router)
api_router.include_router(analysis.router)
api_router.include_router(attachments.router)
api_router.include_router(sharing.router)
api_router.include_router(public.router)
api_router.include_router(portfolio.router)
api_router.include_router(portfolio.public_router)
api_router.include_router(settlement.router)
api_router.include_router(client_service.router)
api_router.include_router(conversations.router)
api_router.include_router(personal_calendar.router)

api_router.include_router(professional_workflows.router)
api_router.include_router(deal_engine.router)
api_router.include_router(ai_assist.router)
api_router.include_router(ai_assist.ai_router)
