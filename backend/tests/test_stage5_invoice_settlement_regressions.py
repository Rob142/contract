from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import BytesIO
from urllib.parse import unquote
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader
from sqlalchemy import select

from app.core.clock import today
from app.db.models import BillingEntitlement, PaymentTerm, ProjectObligation
from app.db.session import get_sessionmaker
from tests.conftest import register
from tests.test_client_service import P, attachment, connected, post
from tests.test_invoices import (
    API,
    approve_invoice_delivery,
    connect_invoice_customer,
    key,
    project_from_contract,
    stage_invoice,
    term_ids,
)
from tests.test_revision import V2_TERMS, revise, upload_version


def invoice_body(pid, *, items=None, **kwargs):
    return {
        "project_id": pid,
        "title": "5단계 청구 회귀",
        "due_date": (today() + timedelta(days=7)).isoformat(),
        "items": items or [{"kind": "extra", "description": "청구 항목", "unit_price": "1000"}],
        **kwargs,
    }


def create_draft(owner, body, **kwargs):
    response = owner.post(f"{API}/invoices", json=body, **kwargs)
    assert response.status_code == 201, response.text
    return response.json()


def issue(owner, draft, **body):
    return owner.post(f"{API}/invoices/{draft['id']}/issue", json=body, headers=key())


def test_zero_net_invoice_cannot_be_issued(client):
    owner, _, _, _, _, pid = connected(client)
    draft = create_draft(owner, invoice_body(pid, withholding_amount="1000"))
    response = issue(owner, draft)
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "zero_amount_invoice"


def test_create_invoice_replays_one_draft_per_key(client):
    owner, _, _, _, _, pid = connected(client)
    headers = key()
    body = invoice_body(pid)

    def submit():
        with TestClient(owner.app, cookies=owner.cookies) as other:
            return create_draft(other, body, headers=headers)

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = [future.result(10) for future in (pool.submit(submit), pool.submit(submit))]
    assert first["id"] == second["id"]
    invoices = owner.get(f"{API}/invoices").json()["items"]
    assert [invoice["id"] for invoice in invoices] == [first["id"]]
    mismatch = owner.post(f"{API}/invoices", json={**body, "title": "새 요청"}, headers=headers)
    assert mismatch.status_code == 409
    assert mismatch.json()["error"]["code"] == "idempotency_key_reused"


def test_cancelled_invoice_pdf_is_private_to_owner(client):
    owner, _, customer, _, _, pid = connected(client)
    items = [
        {
            "kind": "extra",
            "description": f"작업 {index}",
            "unit_price": "1000",
            "detail": "한글 상세 설명 " * 42,
        }
        for index in range(30)
    ]
    draft = create_draft(owner, invoice_body(pid, items=items))
    assert issue(owner, draft).status_code == 200
    assert customer.get(f"{P}/projects/{pid}/invoices/{draft['id']}/pdf").status_code == 200
    assert owner.post(f"{API}/invoices/{draft['id']}/cancel", json={"reason": "정정"}).status_code == 200
    assert customer.get(f"{P}/projects/{pid}/invoices/{draft['id']}/pdf").status_code == 404

    archived = owner.get(f"{API}/invoices/{draft['id']}/pdf", params={"download": True})
    assert archived.status_code == 200
    assert "-취소.pdf" in unquote(archived.headers["content-disposition"])
    pages = PdfReader(BytesIO(archived.content)).pages
    assert len(pages) > 1
    assert all("취소된 청구서 · 송금 금지" in page.extract_text() for page in pages)


def test_payment_stages_share_entitlement_requirements_and_limits(client):
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    customer = connect_invoice_customer(client, pid)
    url = f"{API}/projects/{pid}/engine"
    deposit, milestone = client.get(url).json()["entitlements"]
    terms = term_ids(client, pid)
    deposit_draft = stage_invoice(client, pid, terms["선금 50%"], "500000", "선금")
    assert issue(client, deposit_draft).status_code == 200
    draft = stage_invoice(client, pid, terms["잔금 50%"], "300000", "잔금")
    right_url = f"{url}/entitlements/{milestone['id']}/draft-invoice"
    for blocked in (issue(client, draft), client.post(right_url, json={})):
        assert blocked.status_code == 409, blocked.text
        assert blocked.json()["error"]["code"] == "entitlement_blocked"
    approve_invoice_delivery(client, customer, pid, milestone["obligation_id"])
    conflict = client.post(
        f"{url}/external-conflicts",
        json={
            "entitlement_id": milestone["id"],
            "external_source_ref": "발주서",
            "external_amount": "250000",
        },
    )
    assert conflict.status_code == 201, conflict.text
    blocked = issue(client, draft)
    assert blocked.status_code == 409, blocked.text
    assert blocked.json()["error"]["details"]["block_reasons"][0]["code"] == "external_conflict"
    resolved = client.post(
        f"{url}/entitlements/{milestone['id']}/resolve-conflict", json={"resolution": "adopt_external"}
    )
    assert resolved.status_code == 200, resolved.text
    limited = issue(client, draft)
    assert limited.status_code == 409 and limited.json()["error"]["code"] == "over_billed"
    smaller = stage_invoice(client, pid, terms["잔금 50%"], "200000", "잔금 일부")
    response = issue(client, smaller)
    assert response.status_code == 200, response.text
    rights = client.get(url).json()["entitlements"]
    assert rights[0]["id"] == deposit["id"] and rights[0]["remaining_amount"] == "0"
    assert rights[1]["remaining_amount"] == "50000"


def test_general_invoice_resolves_entitlement_through_term_lineage(client):
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    old = term_ids(client, pid)
    stage_invoice(client, pid, old["잔금 50%"], "1000", "기존 지급 단계 초안")
    version = upload_version(client, project["contract_id"])
    changed = revise(
        client,
        project,
        version,
        carry=[
            {"from_term_id": old["잔금 50%"], "to_key": "c"},
        ],
    )
    assert changed.status_code == 200, changed.text
    term = term_ids(client, pid)["잔금"]
    rights = client.get(f"{API}/projects/{pid}/engine").json()["entitlements"]
    right = next(e for e in rights if e["payment_term_id"] == term)
    with get_sessionmaker().begin() as db:
        # Existing entitlement-only invoice items can retain their original payment-term reference.
        db.get_one(BillingEntitlement, UUID(right["id"])).payment_term_id = UUID(old["잔금 50%"])
    draft = stage_invoice(client, pid, term, "1000", "승계 단계")
    blocked = issue(client, draft)
    assert blocked.status_code == 409, blocked.text
    assert blocked.json()["error"]["code"] == "entitlement_blocked"
    customer = connect_invoice_customer(client, pid)
    approve_invoice_delivery(client, customer, pid, right["obligation_id"])
    assert issue(client, draft).status_code == 200


def test_unconditional_contract_stage_bills_with_legacy_entitlement(client):
    register(client)
    project, _ = project_from_contract(client, terms="선금 50%, 잔금 50%")
    pid = project["id"]
    tid = term_ids(client, pid)["잔금 50%"]
    right = next(
        entitlement for entitlement in client.get(f"{API}/projects/{pid}/engine").json()["entitlements"]
        if entitlement["payment_term_id"] == tid
    )
    assert right["kind"] == "manual" and right["obligation_id"] is None
    with get_sessionmaker().begin() as db:
        legacy = db.get_one(BillingEntitlement, UUID(right["id"]))
        legacy.kind = "milestone_approval"
        legacy.obligation_id = db.scalar(
            select(ProjectObligation.id).where(ProjectObligation.project_id == UUID(pid)).limit(1)
        )
    draft = stage_invoice(client, pid, tid, "500000", "조건 없는 잔금", confirm=False)
    issued = issue(client, draft)
    assert issued.status_code == 200, issued.text


def test_draft_version_guards_line_item_only_updates(client):
    owner, _, _, _, _, pid = connected(client)
    body = invoice_body(pid)
    original = create_draft(owner, body)
    body["items"][0]["description"] = "다른 탭에서 수정"
    changed = owner.put(f"{API}/invoices/{original['id']}", json={**body, "version": original["version"]})
    assert changed.status_code == 200, changed.text
    stale = issue(owner, original, version=original["issue_version"])
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "version_conflict"
    assert owner.get(f"{API}/invoices/{original['id']}").json()["status"] == "draft"
    assert issue(owner, original, version=changed.json()["issue_version"]).status_code == 200


def test_basis_flag_matches_issuance_and_legacy_without_entitlements(client):
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    terms = term_ids(client, pid)
    term_id = terms["잔금 50%"]
    requiring = stage_invoice(client, pid, term_id, "1000", "지급 조건 확인", confirm=False)
    assert requiring["items"][0]["basis_confirmation_required"] is True
    assert issue(client, requiring).json()["error"]["code"] == "requirement_unconfirmed"
    entitlements = client.get(f"{API}/projects/{pid}/engine").json()["entitlements"]
    with get_sessionmaker().begin() as db:
        db.get_one(PaymentTerm, UUID(term_id)).requirement = "  "
        for entitlement in entitlements:
            db.delete(db.get_one(BillingEntitlement, UUID(entitlement["id"])))
    detail = client.get(f"{API}/invoices/{requiring['id']}").json()
    assert detail["items"][0]["basis_confirmation_required"] is False
    assert issue(client, detail).status_code == 200


def test_reissue_keeps_review_evidence_and_requires_changed_basis(client):
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    customer = connect_invoice_customer(client, pid)
    version = approve_invoice_delivery(client, customer, pid)
    stage_id = term_ids(client, pid)["선금 50%"]
    item = {
        "kind": "payment_stage",
        "description": "선금",
        "unit_price": "1000",
        "payment_term_id": stage_id,
        "basis_confirmed": True,
        "approval_version_id": version["id"],
        "external_exception_reason": "외부 합의",
    }
    draft = create_draft(client, invoice_body(pid, items=[item]))
    assert issue(client, draft).status_code == 200
    v2 = upload_version(client, project["contract_id"])
    changed_terms = [{**V2_TERMS[0], "requirement": "수정 계약 서명 후"}, *V2_TERMS[1:]]
    changed = revise(client, project, v2, payment_terms=changed_terms)
    assert changed.status_code == 200, changed.text
    url = f"{API}/invoices/{draft['id']}"
    assert client.post(f"{url}/cancel", json={"reason": "계약 변경"}).status_code == 200
    copied = client.post(f"{url}/reissue")
    assert copied.status_code == 201, copied.text
    new_draft = copied.json()
    new_item = new_draft["items"][0]
    assert new_item["payment_term_id"] == changed.json()["payment_terms"][0]["id"]
    assert new_item["approval_version_id"] == version["id"]
    assert new_item["external_exception_reason"] == "외부 합의"
    assert new_item["basis_confirmation_required"] and new_item["basis_confirmed_at"] is None
    assert issue(client, new_draft).json()["error"]["code"] == "requirement_unconfirmed"
    post(
        client,
        f"/projects/{pid}/deliveries",
        {
            "title": "작업 검수",
            "delivery_id": version["delivery_id"],
            "attachment_ids": [attachment(client, pid)],
        },
    )
    blocked = issue(client, new_draft)
    assert blocked.status_code == 422, blocked.text
    assert blocked.json()["error"]["code"] == "approval_outdated"


def test_void_payment_requires_reopening_settlement(client):
    owner, _, _, _, _, pid = connected(client)
    draft = create_draft(owner, invoice_body(pid))
    assert issue(owner, draft).status_code == 200
    payment = owner.post(
        f"{API}/invoices/{draft['id']}/payments",
        json={"amount": "1000", "paid_on": today().isoformat()},
        headers=key(),
    )
    assert payment.status_code == 201, payment.text
    payment_id = payment.json()["payments"][0]["id"]
    engine = f"{API}/projects/{pid}/engine"
    assert owner.post(f"{engine}/close-work", json={}).status_code == 200
    closed = owner.post(f"{engine}/close-settlement", json={})
    assert closed.status_code == 200, closed.text
    url = f"{API}/payments/{payment_id}/void"
    response = owner.post(url, json={"reason": "입금 취소"})
    assert response.status_code == 409, response.text
    assert owner.get(f"{API}/invoices/{draft['id']}").json()["balance"] == "0"
    assert owner.patch(f"{API}/projects/{pid}", json={"status": "active"}).status_code == 200
    reopened = owner.post(url, json={"reason": "입금 취소"})
    assert reopened.status_code == 200, reopened.text
    assert reopened.json()["balance"] == "1000"


@pytest.mark.parametrize(
    ("prices", "quantity", "tax"),
    [
        (["99999999999999"], "2", "0"),
        (["50000000000000", "50000000000000"], "1", "0"),
        (["99999999999999"], "1", "1"),
    ],
)
def test_general_invoice_overflow_is_422(client, prices, quantity, tax):
    owner, _, _, _, _, pid = connected(client)
    body = invoice_body(
        pid,
        items=[
            {"kind": "extra", "description": "청구", "unit_price": price, "quantity": quantity}
            for price in prices
        ],
        tax_amount=tax,
    )
    response = owner.post(f"{API}/invoices", json=body)
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "invoice_amount_out_of_range"


def test_entitlement_invoice_bounds_and_zero_net(client):
    owner, _, _, _, _, pid = connected(client)
    url = f"{API}/projects/{pid}/engine"
    created = owner.post(
        f"{url}/obligations",
        json={
            "kind": "material",
            "title": "선금",
            "create_entitlement_amount": "99999999999999",
            "entitlement_kind": "deposit",
        },
    )
    assert created.status_code == 201, created.text
    entitlement_id = created.json()["entitlements"][0]["id"]
    draft_url = f"{url}/entitlements/{entitlement_id}/draft-invoice"
    overflow = owner.post(draft_url, json={"tax_amount": "1"})
    assert overflow.status_code == 422, overflow.text
    assert overflow.json()["error"]["code"] == "invoice_amount_out_of_range"
    zero = owner.post(draft_url, json={"withholding_amount": "99999999999999"})
    assert zero.status_code == 201, zero.text
    assert issue(owner, zero.json()).json()["error"]["code"] == "zero_amount_invoice"


def test_settlement_uses_invoice_figures_independent_of_partial_payments(client):
    owner, _, customer, _, _, pid = connected(client)
    body = invoice_body(pid, tax_amount="100", withholding_amount="33")
    issued = create_draft(owner, body)
    assert issue(owner, issued).status_code == 200
    cancel = create_draft(owner, body)
    assert issue(owner, cancel).status_code == 200
    assert owner.post(f"{API}/invoices/{cancel['id']}/cancel", json={"reason": "정정"}).status_code == 200
    create_draft(owner, body)
    for amount in ("200", "100"):
        response = owner.post(
            f"{API}/invoices/{issued['id']}/payments",
            json={"amount": amount, "paid_on": today().isoformat()},
            headers=key(),
        )
        assert response.status_code == 201, response.text
    month = today().strftime("%Y-%m")
    url = f"{API}/settlement/monthly-income"
    summary = owner.get(url, params={"months": 2}).json()
    detail = owner.get(f"{url}/{month}").json()
    expected = {"paid_total": "300", "subtotal_total": "1000", "tax_total": "100", "withholding_total": "33"}
    for item in (summary, summary["months"][-1], detail):
        assert {field: item[field] for field in expected} == expected
    assert summary["received_total"] == "300" and summary["billed_total"] == "1067"
    for item in (summary["months"][0], customer.get(f"{url}/{month}").json()):
        assert all(item[field] == "0" for field in expected)


@pytest.mark.parametrize("operation", ["cancel", "payments"])
def test_review_audit_closed_settlement_blocks_invoice_cancellation_and_payment(client, operation):
    owner, _, _, _, _, pid = connected(client)
    draft = create_draft(owner, invoice_body(pid))
    assert issue(owner, draft).status_code == 200
    base = f"{API}/invoices/{draft['id']}"
    close = owner.post(f"{API}/projects/{pid}/engine/close-settlement", json={"reason": "disputed"})
    assert close.status_code == 200, close.text
    body = (
        {"reason": "취소"} if operation == "cancel"
        else {"amount": "1000", "paid_on": today().isoformat()}
    )
    response = owner.post(f"{base}/{operation}", json=body, headers=key())
    assert response.status_code == 409 and response.json()["error"]["code"] == "billing_closed"
    unchanged = owner.get(base).json()
    assert unchanged["status"] == "issued" and unchanged["payments"] == []
    assert owner.patch(f"{API}/projects/{pid}", json={"status": "active"}).status_code == 200
    retry = owner.post(f"{base}/{operation}", json=body, headers=key())
    assert retry.status_code == (200 if operation == "cancel" else 201), retry.text
