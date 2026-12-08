import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier, Event
from time import monotonic, sleep
from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select, text

from app.analysis.llm import FakeProvider
from app.api.routes import analysis, contracts
from app.core.clock import now_utc, today
from app.core.config import get_settings
from app.core.upload_limit import MULTIPART_OVERHEAD
from app.db.models import AnalysisJob, User
from app.db.session import get_engine, get_sessionmaker
from app.extraction.fields import TextLine, find_fields
from app.worker import __main__ as worker
from app.worker import analyze_job, extract_job
from app.worker.queue import claim_job, reap_expired
from tests.conftest import register
from tests.pdfs import text_pdf
from tests.test_contracts import API, CONTRACT_LINES, run_worker_once, upload
from tests.test_invoices import confirmed_contract, key, project_from_contract, stage_invoice, term_ids
from tests.test_revision import revise, upload_version


class ConfiguredProvider(FakeProvider):
    provider = "openai"
    mode = "local"
    api_base = "https://inference.example.com/v1"
    calls = 0

    def generate_json(self, *args, **kwargs):
        self.calls += 1
        return super().generate_json(*args, **kwargs)


def _claim(kind: str):
    with get_sessionmaker()() as db:
        job = claim_job(db, [kind], 60)
    assert job is not None
    return job


def _credits(client: TestClient) -> int:
    return client.get(f"{API}/ai/credits").json()["balance"]


@pytest.mark.parametrize("guard", ["consent", "email"])
def test_remote_local_mode_checks_policy_at_registration_and_execution(client, monkeypatch, guard):
    owner_id = UUID(register(client)["id"])
    cid = confirmed_contract(client)
    provider = ConfiguredProvider()
    monkeypatch.setattr(analysis, "get_provider", lambda *_: provider)
    monkeypatch.setattr(analyze_job, "get_provider", lambda *_: provider)
    monkeypatch.setattr(get_settings(), "require_email_verification_for_new_grants", True)
    url = f"{API}/contracts/{cid}/analyze"
    body = {"llm_mode": "local", "consent_external": False}
    balance = _credits(client)

    no_consent = client.post(url, json=body)
    assert no_consent.status_code == 422 and no_consent.json()["error"]["code"] == "consent_required"
    body["consent_external"] = True
    no_email = client.post(url, json=body)
    assert no_email.status_code == 403 and no_email.json()["error"]["code"] == "email_verification_required"
    assert _credits(client) == balance

    with get_sessionmaker().begin() as db:
        db.execute(
            text("UPDATE users SET email_verified_at = now(), verified_email = email WHERE id = :id"),
            {"id": owner_id},
        )
    queued = client.post(url, json=body)
    assert queued.status_code == 202, queued.text
    assert _credits(client) == balance - 3
    job = _claim("analyze")
    with get_sessionmaker().begin() as db:
        if guard == "consent":
            db.get(AnalysisJob, job.id).external_send_consented_at = None
        else:
            db.get(User, owner_id).email_verified_at = None
    worker.process(job)
    state = client.get(f"{API}/jobs/{job.id}").json()
    assert state["status"] == "failed"
    assert state["error_code"] == (
        "consent_required" if guard == "consent" else "email_verification_required"
    )
    assert provider.calls == 0
    assert _credits(client) == balance


def test_loopback_local_analysis_needs_no_consent_or_credits(client, monkeypatch):
    register(client)
    cid = confirmed_contract(client)
    provider = ConfiguredProvider()
    provider.api_base = "http://127.0.0.1:11434/v1"
    monkeypatch.setattr(analysis, "get_provider", lambda *_: provider)
    monkeypatch.setattr(analyze_job, "get_provider", lambda *_: provider)
    monkeypatch.setattr(get_settings(), "require_email_verification_for_new_grants", True)
    balance = _credits(client)
    queued = client.post(f"{API}/contracts/{cid}/analyze", json={"llm_mode": "local"})
    assert queued.status_code == 202, queued.text
    job = _claim("analyze")
    worker.process(job)
    assert client.get(f"{API}/jobs/{job.id}").json()["status"] == "succeeded"
    assert provider.calls > 0
    assert _credits(client) == balance


@pytest.mark.parametrize("delete_version", [False, True])
@pytest.mark.parametrize("first", ["analyze", "delete"])
def test_deletion_and_analysis_share_the_contract_lock(client, monkeypatch, delete_version, first):
    register(client)
    cid = confirmed_contract(client)
    if delete_version:
        upload_version(client, cid)
    provider = ConfiguredProvider()
    held = Event()
    release = Event()
    waiting = Event()

    def wait_under_lock():
        held.set()
        assert release.wait(10)

    def resolve_provider(*_args):
        if first == "analyze":
            wait_under_lock()
        return provider

    record_audit = contracts.record_audit

    def audit_deletion(*args, **kwargs):
        if first == "delete" and kwargs["action"] in {"contract.delete", "contract.version_delete"}:
            wait_under_lock()
        return record_audit(*args, **kwargs)

    def observe_lock(_conn, _cursor, statement, _params, _context, _many):
        if held.is_set() and "FROM contracts" in statement and "FOR UPDATE" in statement:
            waiting.set()

    monkeypatch.setattr(analysis, "get_provider", resolve_provider)
    monkeypatch.setattr(contracts, "record_audit", audit_deletion)
    url = f"{API}/contracts/{cid}"
    balance = _credits(client)

    def request(action):
        with TestClient(client.app, cookies=client.cookies) as concurrent:
            if action == "analyze":
                return concurrent.post(f"{url}/analyze", json={"llm_mode": "local", "consent_external": True})
            return concurrent.delete(f"{url}/versions/2" if delete_version else url)

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", observe_lock)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            initial = pool.submit(request, first)
            try:
                assert held.wait(10)
                concurrent = pool.submit(request, "delete" if first == "analyze" else "analyze")
                assert waiting.wait(10)
            finally:
                release.set()
            before, after = initial.result(10), concurrent.result(10)
    finally:
        event.remove(engine, "before_cursor_execute", observe_lock)

    if first == "analyze":
        assert before.status_code == 202, before.text
        assert after.status_code == 409 and after.json()["error"]["code"] == "contract_busy"
        assert _credits(client) == balance - 3
        job_id = before.json()["job"]["id"]
        assert client.get(f"{API}/jobs/{job_id}").json()["status"] == "queued"
        assert client.post(f"{API}/jobs/{job_id}/cancel").json()["status"] == "cancelled"
    else:
        assert before.status_code == (200 if delete_version else 204), before.text
        assert after.status_code == 404, after.text
    assert _credits(client) == balance


@pytest.mark.parametrize("kind", ["extract", "analyze"])
@pytest.mark.parametrize("failure", ["transient", "expired"])
def test_cancelled_jobs_end_instead_of_requeueing(client, monkeypatch, kind, failure):
    register(client)
    if kind == "extract":
        cid = upload(client, text_pdf([CONTRACT_LINES])).json()["contract"]["id"]
        target = "run_extract"
    else:
        cid = confirmed_contract(client)
        provider = ConfiguredProvider()
        monkeypatch.setattr(analysis, "get_provider", lambda *_: provider)
        queued = client.post(
            f"{API}/contracts/{cid}/analyze", json={"llm_mode": "local", "consent_external": True}
        )
        assert queued.status_code == 202, queued.text
        target = "run_analyze"

    balance = _credits(client)
    job = _claim(kind)
    assert client.post(f"{API}/jobs/{job.id}/cancel").json()["cancel_requested"]
    if failure == "expired":
        with get_sessionmaker().begin() as db:
            db.get(AnalysisJob, job.id).lease_expires_at = now_utc() - timedelta(seconds=1)
        with get_sessionmaker()() as db:
            assert reap_expired(db) == 1
    else:

        def temporary_error(*_args):
            raise TimeoutError

        monkeypatch.setattr(worker, target, temporary_error)
        worker.process(job)

    assert client.get(f"{API}/jobs/{job.id}").json()["status"] == "cancelled"
    assert client.get(f"{API}/contracts/{cid}").json()["status"] == (
        "failed" if kind == "extract" else "ready"
    )
    if kind == "extract":
        assert client.post(f"{API}/contracts/{cid}/extract").status_code == 202
    else:
        assert _credits(client) == balance + 3


def test_concurrent_extract_retries_create_one_job_and_leave_successful_version_intact(client):
    register(client)
    item = upload(client, text_pdf([CONTRACT_LINES])).json()
    cid = item["contract"]["id"]
    assert client.post(f"{API}/jobs/{item['job']['id']}/cancel").status_code == 200
    url = f"{API}/contracts/{cid}/extract"
    barrier = Barrier(2)

    def retry():
        with TestClient(client.app, cookies=client.cookies) as concurrent:
            barrier.wait(timeout=10)
            return concurrent.post(url)

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = [pool.submit(retry), pool.submit(retry)]
        assert sorted(future.result(10).status_code for future in outcomes) == [202, 409]
    run_worker_once()
    assert client.get(f"{API}/contracts/{cid}").json()["status"] == "needs_review"
    assert client.post(url).status_code == 409
    with get_sessionmaker()() as db:
        jobs = db.scalars(select(AnalysisJob.status).where(AnalysisJob.kind == "extract")).all()
    assert sorted(jobs) == ["cancelled", "succeeded"]


def _hanging_parser(*_args, **_kwargs):
    while True:
        sleep(1)


def test_worker_terminates_hung_parser_and_processes_the_next_job(client, monkeypatch):
    register(client)
    first = upload(client, text_pdf([CONTRACT_LINES])).json()
    second = upload(client, text_pdf([CONTRACT_LINES])).json()
    with monkeypatch.context() as patch:
        patch.setattr(get_settings(), "job_timeout_seconds", 1)
        patch.setattr(extract_job, "extract_pdf", _hanging_parser)
        started = monotonic()
        run_worker_once()
        assert monotonic() - started < 5
    failed = client.get(f"{API}/jobs/{first['job']['id']}").json()
    assert (failed["status"], failed["error_code"]) == ("failed", "timeout")
    assert client.get(f"{API}/contracts/{first['contract']['id']}").json()["status"] == "failed"
    run_worker_once()
    assert client.get(f"{API}/jobs/{second['job']['id']}").json()["status"] == "succeeded"


@pytest.mark.parametrize("version_upload", [False, True])
@pytest.mark.parametrize("declared_length", [False, True])
def test_upload_limit_stops_reading_before_multipart_finishes(
    client, monkeypatch, version_upload, declared_length
):
    register(client)
    url = f"{API}/contracts"
    if version_upload:
        url += f"/{confirmed_contract(client)}/versions"
    monkeypatch.setattr(get_settings(), "max_upload_mb", 0)
    header = b'--limit\r\nContent-Disposition: form-data; name="file"; filename="test.pdf"\r\n\r\n'
    chunks = [
        header + b"%PDF-1.7\n" + b"a" * (MULTIPART_OVERHEAD - len(header) - 9),
        b"overflow",
    ]
    consumed = []

    def stream():
        for chunk in chunks:
            consumed.append(len(chunk))
            yield chunk
        pytest.fail("the server tried to read past the request limit")

    headers = {"content-type": "multipart/form-data; boundary=limit"}
    if declared_length:
        headers["content-length"] = str(MULTIPART_OVERHEAD + 8)

    # ASGITransport streams each chunk. TestClient normally joins the full body in its adapter.
    async def request():
        async def body():
            for chunk in stream():
                yield chunk

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=client.app),
            base_url="http://testserver",
            cookies=dict(client.cookies),
        ) as streaming:
            return await streaming.post(url, headers=headers, content=body())

    response = asyncio.run(request())
    assert response.status_code == 413, response.text
    assert response.json()["error"]["code"] == "file_too_large"
    assert consumed == ([] if declared_length else [len(chunk) for chunk in chunks])


@pytest.mark.parametrize("condition", ["선금 -20%, 잔금 100%", "선금 0%, 잔금 100%", "선금 40%, 잔금 50%"])
def test_invalid_extracted_ratios_do_not_become_draft_stages(client, condition):
    register(client)
    extracted = next(f.value for f in find_fields([TextLine("p1", condition)]) if f.key == "payment_terms")
    if "-" in condition:
        assert "-20%" in extracted
    cid = confirmed_contract(client, terms=extracted)
    draft = client.post(f"{API}/contracts/{cid}/project-draft").json()
    assert [t["label"] for t in draft["payment_terms"]] == ["일시불 100%"]


@pytest.mark.parametrize("requirement", ["착수 전", "최종 검수 완료 후"])
def test_full_payment_preset_preserves_requirement_in_both_drafts(client, requirement):
    register(client)
    condition = f"{requirement} 전액 지급"
    cid = confirmed_contract(client, terms=condition)
    draft = client.post(f"{API}/contracts/{cid}/project-draft").json()
    assert [(t["ratio"], t["amount"], t["requirement"]) for t in draft["payment_terms"]] == [
        ("100", "1000000", requirement),
    ]
    project = client.post(
        f"{API}/contracts/{cid}/project",
        json={
            "name": draft["name"],
            "new_client_name": "테스트 고객",
            "job_type": draft["job_type"],
            "contract_amount": draft["contract_amount"],
            "payment_terms": [
                {k: v for k, v in term.items() if k != "seq"} for term in draft["payment_terms"]
            ],
        },
        headers=key(),
    )
    assert project.status_code == 201, project.text
    target = upload_version(client, cid, confirm=False)
    fields = client.patch(
        f"{API}/contracts/{cid}/fields",
        json={
            "values": {
                "contract_amount": "1200000",
                "final_due_date": (today() + timedelta(days=30)).isoformat(),
                "payment_terms": condition,
            },
            "confirm": True,
        },
    )
    assert fields.status_code == 200, fields.text
    revision = client.post(
        f"{API}/projects/{project.json()['id']}/revision-draft", json={"contract_version_id": target}
    )
    assert revision.status_code == 200, revision.text
    assert [(t["ratio"], t["amount"], t["requirement"]) for t in revision.json()["new_terms"]] == [
        ("100", "1200000", requirement),
    ]


def test_revision_counts_legacy_entitlement_items_and_requires_new_confirmation(client):
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    tid = term_ids(client, pid)["선금 50%"]
    engine = f"{API}/projects/{pid}/engine"
    eid = next(e["id"] for e in client.get(engine).json()["entitlements"] if e["payment_term_id"] == tid)
    due = (today() + timedelta(days=8)).isoformat()

    def body(amount, confirmed=True):
        return {
            "project_id": pid,
            "title": "선금",
            "due_date": due,
            "items": [
                {
                    "kind": "extra",
                    "description": "선금",
                    "entitlement_id": eid,
                    "unit_price": amount,
                    "basis_confirmed": confirmed,
                }
            ],
        }

    issued_draft = client.post(f"{API}/invoices", json=body("100000"))
    assert issued_draft.status_code == 201, issued_draft.text
    issued_id = issued_draft.json()["id"]
    issued = client.post(f"{API}/invoices/{issued_id}/issue", json={}, headers=key())
    assert issued.status_code == 200, issued.text
    draft = client.post(f"{API}/invoices", json=body("200000")).json()
    regular = stage_invoice(client, pid, tid, "50000", "일반 선금")
    assert client.post(f"{API}/invoices/{regular['id']}/issue", json={}, headers=key()).status_code == 200
    # Simulate rows predating term allocations, leaving the regular invoice as a control.
    with get_engine().begin() as conn:
        conn.execute(text("ALTER TABLE billing_allocations DISABLE TRIGGER USER"))
        conn.execute(
            text(
                "DELETE FROM billing_allocations WHERE invoice_item_id IN "
                "(SELECT id FROM invoice_items WHERE invoice_id IN (:issued, :draft))"
            ),
            {"issued": issued_id, "draft": draft["id"]},
        )
        conn.execute(text("ALTER TABLE billing_allocations ENABLE TRIGGER USER"))

    target = upload_version(client, project["contract_id"])
    revision = client.post(
        f"{API}/projects/{pid}/revision-draft", json={"contract_version_id": target}
    ).json()
    old = next(t for t in revision["old_terms"] if t["term_id"] == tid)
    assert (old["billed"], old["drafted"], old["must_carry"]) == ("150000", "200000", True)
    assert {i["id"] for i in old["invoices"]} == {issued_id, draft["id"], regular["id"]}
    missing = revise(client, project, target, carry=[])
    assert missing.status_code == 422 and missing.json()["error"]["code"] == "carry_missing"

    revised = revise(client, project, target)
    assert revised.status_code == 200, revised.text
    stage = next(t for t in revised.json()["payment_terms"] if t["label"] == "선금")
    assert stage["carried_amount"] == "150000"
    stale_terms = [
        e
        for e in client.get(engine).json()["entitlements"]
        if any(reason["code"] == "stale_payment_term" for reason in e["block_reasons"])
    ]
    assert stale_terms and all(e["remaining_amount"] == "0" for e in stale_terms)
    invoice_url = f"{API}/invoices/{draft['id']}"
    blocked = client.post(f"{invoice_url}/issue", json={}, headers=key())
    assert blocked.status_code == 422 and blocked.json()["error"]["code"] == "requirement_unconfirmed"

    stale = client.put(invoice_url, json={**body("200000"), "version": draft["version"]})
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "version_conflict"
    updated = client.put(
        invoice_url, json={**body("200000"), "version": client.get(invoice_url).json()["version"]}
    )
    assert updated.status_code == 200, updated.text
    published = client.post(f"{invoice_url}/issue", json={}, headers=key())
    assert published.status_code == 200, published.text
    assert published.json()["snapshot"]["items"][0]["payment_term"]["label"] == "선금"
    assert client.get(f"{API}/invoices/{issued_id}").json()["snapshot"] == issued.json()["snapshot"]


@pytest.mark.parametrize("deposit_amount", ["500000", "700000"])
def test_revision_projects_new_and_increased_payment_rights(client, deposit_amount):
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    tid = term_ids(client, pid)["선금 50%"]
    original = stage_invoice(client, pid, tid, "500000", "선금")
    issued = client.post(f"{API}/invoices/{original['id']}/issue", json={}, headers=key())
    assert issued.status_code == 200, issued.text
    v2 = upload_version(client, project["contract_id"])
    terms = [
        {"key": "a", "stage": "deposit", "label": "선금", "amount": deposit_amount},
        {"key": "b", "stage": "balance", "label": "잔금", "amount": "1000000"},
    ]
    revised = revise(
        client, project, v2, payment_terms=terms, contract_amount=str(int(deposit_amount) + 1000000)
    )
    assert revised.status_code == 200, revised.text
    current = {term["id"] for term in revised.json()["payment_terms"]}
    engine = client.get(f"{API}/projects/{pid}/engine").json()
    assert engine["scope_versions"][0]["source_id"] == v2
    rights = {e["label"]: e for e in engine["entitlements"] if e["payment_term_id"] in current}
    assert rights["잔금"]["remaining_amount"] == "1000000"
    assert rights["선금"]["remaining_amount"] == str(int(deposit_amount) - 500000)
    assert engine["states"]["closure_readiness"]["unbilled_amount"] == str(int(deposit_amount) + 500000)
    assert client.get(f"{API}/invoices/{original['id']}").json()["snapshot"] == issued.json()["snapshot"]
    if deposit_amount == "700000":
        draft = client.post(
            f"{API}/projects/{pid}/engine/entitlements/{rights['선금']['id']}/draft-invoice", json={}
        )
        assert draft.status_code == 201, draft.text
        assert (
            client.post(f"{API}/invoices/{draft.json()['id']}/issue", json={}, headers=key()).status_code
            == 200
        )


def test_quote_credit_applies_to_initial_link_and_revision_suggestions(client):
    from tests.test_stage1_core_engine import _setup_quote_project

    owner, _, _, _, _, pid, _ = _setup_quote_project(client)
    engine_url = f"{API}/projects/{pid}/engine"
    deposit = owner.get(engine_url).json()["entitlements"][0]
    draft = owner.post(f"{engine_url}/entitlements/{deposit['id']}/draft-invoice", json={}).json()
    assert owner.post(f"{API}/invoices/{draft['id']}/issue", json={}, headers=key()).status_code == 200

    def link(cid):
        url = f"{API}/contracts/{cid}"
        data = owner.post(f"{url}/project-draft").json()
        change = {
            key: data[key] for key in ("name", "job_type", "start_date", "due_date", "contract_amount")
        }
        change["payment_terms"] = [
            {k: t[k] for k in ("stage", "label", "ratio", "amount", "requirement")}
            for t in data["payment_terms"]
        ]
        return owner.post(f"{url}/project", json={**change, "project_id": pid}, headers=key())

    low = confirmed_contract(owner, amount="2000000", terms="선금 50%, 잔금 50%")
    blocked = link(low)
    assert blocked.status_code == 422 and blocked.json()["error"]["code"] == "amount_below_billed"
    cid = confirmed_contract(owner, amount="6000000", terms="선금 50%, 잔금 50%")
    project = link(cid)
    assert project.status_code == 200, project.text
    current = term_ids(owner, pid)
    stage_invoice(owner, pid, current["선금 50%"], "600000", "선금 차액 초안")
    v2 = upload_version(owner, cid, amount="3600000")
    revision = owner.post(f"{API}/projects/{pid}/revision-draft", json={"contract_version_id": v2}).json()
    assert revision["proposed_carry"] == [{"from_term_id": current["선금 50%"], "to_key": "t2"}]
    applied = revise(
        owner, project.json(), v2, contract_amount="3600000",
        payment_terms=revision["new_terms"], carry=revision["proposed_carry"],
    )
    assert applied.status_code == 200, applied.text


@pytest.mark.parametrize(
    ("text", "valid"),
    [
        ("선금 - 계약 체결 후 50%, 잔금 - 검수 후 50%", True),
        ("선금 - 50%, 잔금 - 50%", True),
        ("선금 -20%, 잔금 80%", False),
    ],
)
def test_payment_ratio_hyphen_separator_and_signed_percentage(text, valid):
    from decimal import Decimal

    from app.services.payment_terms import parse_payment_terms

    parsed = parse_payment_terms(text, Decimal(1000000))
    assert [t.amount for t in parsed] == ([Decimal(500000), Decimal(500000)] if valid else [])
    extracted = find_fields([TextLine("p1", text)])
    value = next((field.value for field in extracted if field.key == "payment_terms"), None)
    if valid:
        assert value and [t.amount for t in parse_payment_terms(value, Decimal(1000000))] == [
            Decimal(500000), Decimal(500000)
        ]
    else:
        assert value and parse_payment_terms(value, Decimal(1000000)) == []
