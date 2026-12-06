from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import User
from app.db.session import get_engine
from tests.conftest import register

API = "/api/v1"


def test_resident_number_encrypted_masked_and_owner_only(client: TestClient) -> None:
    register(client)
    initial = client.get(f"{API}/users/me").json()
    profile = {**initial["profiles"][0], "resident_number": "0000001000000"}
    response = client.patch(f"{API}/users/me", json={
        "profiles": [profile], "primary_profile_id": profile["id"], "profiles_version": initial["updated_at"]
    })
    assert response.status_code == 200
    saved = response.json()
    assert saved["profiles"][0]["has_resident_number"] is True
    assert saved["profiles"][0]["resident_first_six"] == "000000"
    assert saved["profiles"][0]["resident_seventh"] == "1"
    assert "0000001000000" not in response.text
    with Session(get_engine()) as db:
        user = db.execute(select(User).where(User.id == initial["id"])).scalar_one()
        assert user.resident_number_encrypted is not None
        assert user.resident_number_encrypted.startswith("enc:v1:")
        assert "0000001000000" not in str(user.profiles)
        assert "0000001000000" not in user.resident_number_encrypted

    url = f"{API}/users/me/profiles/{profile['id']}/resident-number"
    revealed = client.get(url)
    assert revealed.status_code == 200
    assert revealed.json()["resident_number"] == "0000001000000"
    assert "no-store" in revealed.headers["cache-control"]
    legacy = client.patch(f"{API}/users/me", json={
        "profiles": saved["profiles"], "primary_profile_id": profile["id"],
        "profiles_version": saved["updated_at"],
    })
    assert legacy.status_code == 200
    assert client.get(url).json()["resident_number"] == "0000001000000"
    first = legacy.json()["profiles"][0]
    second = {**first, "id": "other-profile", "label": "프로필 2", "job_type": "video"}
    added = client.patch(f"{API}/users/me", json={
        "profiles": [first, second], "primary_profile_id": first["id"],
        "profiles_version": legacy.json()["updated_at"],
    })
    assert added.status_code == 200
    assert all(item["resident_first_six"] == "000000" for item in added.json()["profiles"])
    second_url = f"{API}/users/me/profiles/other-profile/resident-number"
    assert client.get(second_url).json()["resident_number"] == "0000001000000"
    second = {**added.json()["profiles"][1], "resident_number": "1111112000000"}
    changed = client.patch(f"{API}/users/me", json={
        "profiles": [added.json()["profiles"][0], second], "primary_profile_id": first["id"],
        "profiles_version": added.json()["updated_at"],
    })
    assert changed.status_code == 200
    assert all(item["resident_first_six"] == "111111" for item in changed.json()["profiles"])
    assert client.get(url).json()["resident_number"] == "1111112000000"
    assert client.get(second_url).json()["resident_number"] == "1111112000000"
    conflicting = [
        {**changed.json()["profiles"][0], "resident_number": "0000001000000"},
        {**changed.json()["profiles"][1], "resident_number": "1111112000000"},
    ]
    rejected = client.patch(f"{API}/users/me", json={
        "profiles": conflicting, "primary_profile_id": first["id"],
        "profiles_version": changed.json()["updated_at"],
    })
    assert rejected.status_code == 422
    assert client.get(url).json()["resident_number"] == "1111112000000"
    client.cookies.clear()
    register(client, email="other@example.com")
    assert client.get(url).status_code == 404


def test_resident_number_requires_ascii_digits_and_exact_length(client: TestClient) -> None:
    register(client)
    user = client.get(f"{API}/users/me").json()
    for number in ("000000100000", "000000-1000000", "１２３４５６１２３４５６７"):
        profile = {**user["profiles"][0], "resident_number": number}
        result = client.patch(f"{API}/users/me", json={
            "profiles": [profile], "primary_profile_id": profile["id"], "profiles_version": user["updated_at"]
        })
        assert result.status_code == 422
        assert number not in result.text


def test_health(client: TestClient) -> None:
    res = client.get(f"{API}/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}
    assert res.headers["X-Request-ID"]


def test_register_logs_in_and_returns_profile(client: TestClient) -> None:
    user = register(client, email="Jiyoon@Example.com")
    assert user["email"] == "jiyoon@example.com"
    assert user["job_type"] == "design"
    assert user["issuer_name"] == "김지윤"
    assert "password_hash" not in user

    cookie = client.cookies.get("fh_session")
    assert cookie

    me = client.get(f"{API}/users/me")
    assert me.status_code == 200
    assert me.json()["id"] == user["id"]


def test_multiple_profiles_and_primary_defaults(client: TestClient) -> None:
    register(client)
    initial = client.get(f"{API}/users/me").json()
    assert initial["legal_name"] is None
    assert initial["personal_phone"] is None
    personal = client.patch(
        f"{API}/users/me", json={"legal_name": "김본명", "personal_phone": "010-0000-0000"}
    )
    assert personal.status_code == 200
    assert personal.json()["name"] == initial["name"]
    initial = personal.json()
    first = initial["profiles"][0]
    second = {**first, "id": "second", "label": "프로필 2", "name": "영상 이름", "job_type": "video",
              "issuer_name": "영상 스튜디오", "bank_account_holder": "영상 예금주",
              "issuer_email": "video@example.com", "issuer_phone": "010-1234-5678"}
    result = client.patch(f"{API}/users/me", json={
        "profiles": [first, second], "primary_profile_id": "second", "profiles_version": initial["updated_at"]
    })
    assert result.status_code == 200, result.text
    data = result.json()
    assert data["job_type"] == "video"
    assert data["name"] == "영상 이름"
    assert data["legal_name"] == "김본명"
    assert data["personal_phone"] == "010-0000-0000"
    assert data["issuer_phone"] == "010-1234-5678"
    assert data["issuer_name"] == "영상 스튜디오"
    assert data["bank_account_holder"] == "영상 예금주"
    assert data["issuer_email"] == "video@example.com"
    assert data["issuer_phone"] == "010-1234-5678"
    assert data["profiles"][1]["bank_account_holder"] == "영상 예금주"
    assert data["profiles"][0]["name"] == first["name"]
    assert client.get(f"{API}/users/me").json()["profiles"] == data["profiles"]
    stale = client.patch(f"{API}/users/me", json={
        "profiles": [first], "primary_profile_id": first["id"], "profiles_version": initial["updated_at"]
    })
    assert stale.status_code == 409


def test_profile_urls_are_independent_and_survive_legacy_updates(client: TestClient) -> None:
    register(client)
    user = client.get(f"{API}/users/me").json()
    first = {**user["profiles"][0], "profile_urls": ["https://example.com/portfolio", "https://example.org/video"]}
    second = {**user["profiles"][0], "id": "video", "label": "영상", "job_type": "video", "profile_urls": []}
    result = client.patch(f"{API}/users/me", json={
        "profiles": [first, second], "primary_profile_id": first["id"], "profiles_version": user["updated_at"]
    })
    assert result.status_code == 200
    saved = result.json()
    assert saved["profiles"][0]["profile_urls"] == first["profile_urls"]
    assert saved["profiles"][1]["profile_urls"] == []

    legacy_profiles = [dict(profile) for profile in saved["profiles"]]
    for profile in legacy_profiles:
        del profile["profile_urls"]
    legacy = client.patch(f"{API}/users/me", json={
        "profiles": legacy_profiles, "primary_profile_id": first["id"],
        "profiles_version": saved["updated_at"],
    })
    assert legacy.status_code == 200
    assert legacy.json()["profiles"][0]["profile_urls"] == first["profile_urls"]

    invalid = {**legacy.json()["profiles"][1], "profile_urls": ["javascript:alert(1)"]}
    rejected = client.patch(f"{API}/users/me", json={
        "profiles": [legacy.json()["profiles"][0], invalid], "primary_profile_id": first["id"],
        "profiles_version": legacy.json()["updated_at"],
    })
    assert rejected.status_code == 422


def test_profile_photo_round_trip_and_legacy_update(client: TestClient) -> None:
    register(client)
    user = client.get(f"{API}/users/me").json()
    profile = user["profiles"][0]
    photo = "data:image/jpeg;base64,/9j/2Q=="
    profile["photo_data_url"] = photo
    response = client.patch(f"{API}/users/me", json={
        "profiles": [profile], "primary_profile_id": profile["id"], "profiles_version": user["updated_at"]
    })
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved["profiles"][0]["photo_data_url"] == photo
    assert client.get(f"{API}/users/me").json()["profiles"][0]["photo_data_url"] == photo

    legacy_profile = dict(saved["profiles"][0])
    del legacy_profile["photo_data_url"]
    legacy = client.patch(f"{API}/users/me", json={
        "profiles": [legacy_profile], "primary_profile_id": profile["id"],
        "profiles_version": saved["updated_at"],
    })
    assert legacy.status_code == 200
    assert legacy.json()["profiles"][0]["photo_data_url"] == photo

    profile["photo_data_url"] = "data:image/jpeg;base64,SGVsbG8="
    invalid = client.patch(f"{API}/users/me", json={
        "profiles": [profile], "primary_profile_id": profile["id"],
        "profiles_version": legacy.json()["updated_at"],
    })
    assert invalid.status_code == 422


def test_profile_display_name_auto_setting_is_preserved(client: TestClient) -> None:
    register(client)
    user = client.get(f"{API}/users/me").json()
    profile = {**user["profiles"][0], "issuer_display_name": "지윤", "issuer_display_name_auto": True}
    saved = client.patch(f"{API}/users/me", json={
        "profiles": [profile], "primary_profile_id": profile["id"], "profiles_version": user["updated_at"]
    })
    assert saved.status_code == 200
    assert saved.json()["profiles"][0]["issuer_display_name_auto"] is True

    legacy_profile = dict(saved.json()["profiles"][0])
    del legacy_profile["issuer_display_name_auto"]
    legacy_profile["issuer_display_name"] = "내 상호"
    edited = client.patch(f"{API}/users/me", json={
        "profiles": [legacy_profile], "primary_profile_id": profile["id"],
        "profiles_version": saved.json()["updated_at"],
    })
    assert edited.status_code == 200
    assert edited.json()["profiles"][0]["issuer_display_name_auto"] is False
    assert edited.json()["profiles"][0]["issuer_display_name"] == "내 상호"


def test_main_profile_must_be_changed_before_deleting_it(client: TestClient) -> None:
    register(client)
    initial = client.get(f"{API}/users/me").json()
    main = initial["profiles"][0]
    other = {**main, "id": "other", "label": "프로필 2", "job_type": "video"}
    attempted = client.patch(f"{API}/users/me", json={
        "profiles": [other], "primary_profile_id": "other", "profiles_version": initial["updated_at"]
    })
    assert attempted.status_code == 422
    changed = client.patch(f"{API}/users/me", json={
        "profiles": [main, other], "primary_profile_id": "other", "profiles_version": initial["updated_at"]
    })
    assert changed.status_code == 200
    deleted = client.patch(f"{API}/users/me", json={
        "profiles": [other], "primary_profile_id": "other", "profiles_version": changed.json()["updated_at"]
    })
    assert deleted.status_code == 200
    assert [profile["id"] for profile in deleted.json()["profiles"]] == ["other"]


def test_session_cookie_flags(client: TestClient) -> None:
    res = client.post(
        f"{API}/auth/register",
        json={
            "name": "A",
            "email": "a@example.com",
            "password": "password123",
            "job_type": "dev",
            "agree_terms": True,
        },
    )
    set_cookie = res.headers["set-cookie"].lower()
    assert "httponly" in set_cookie
    assert "samesite=lax" in set_cookie
    assert "max-age" not in set_cookie  # 로그인 유지 미선택 → 세션 쿠키


def test_register_rejects_duplicate_email_case_insensitive(client: TestClient) -> None:
    register(client, email="dup@example.com")
    res = client.post(
        f"{API}/auth/register",
        json={
            "name": "B",
            "email": "DUP@example.com",
            "password": "password123",
            "job_type": "dev",
            "agree_terms": True,
        },
    )
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "email_taken"


def test_register_requires_terms_and_valid_input(client: TestClient) -> None:
    res = client.post(
        f"{API}/auth/register",
        json={
            "name": "A",
            "email": "a@example.com",
            "password": "password123",
            "job_type": "dev",
            "agree_terms": False,
        },
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "terms_not_agreed"

    res = client.post(
        f"{API}/auth/register",
        json={
            "name": "A",
            "email": "not-an-email",
            "password": "short",
            "job_type": "chef",
            "agree_terms": True,
        },
    )
    assert res.status_code == 422
    body = res.json()["error"]
    assert body["code"] == "validation_error"
    assert {tuple(d["loc"])[-1] for d in body["details"]} == {"email", "password", "job_type"}


def test_login_logout_flow(client: TestClient) -> None:
    register(client)
    client.cookies.clear()

    assert client.get(f"{API}/users/me").status_code == 401

    res = client.post(
        f"{API}/auth/login", json={"email": "jiyoon@example.com", "password": "password123", "remember": True}
    )
    assert res.status_code == 200
    assert "max-age" in res.headers["set-cookie"].lower()
    old_token = client.cookies.get("fh_session")
    assert client.get(f"{API}/users/me").status_code == 200

    assert client.post(f"{API}/auth/logout").status_code == 204
    # 로그아웃한 토큰은 서버에서 무효
    client.cookies.set("fh_session", old_token)
    assert client.get(f"{API}/users/me").status_code == 401


def test_login_wrong_password_and_unknown_email_look_the_same(client: TestClient) -> None:
    register(client)
    client.cookies.clear()
    wrong = client.post(f"{API}/auth/login", json={"email": "jiyoon@example.com", "password": "nope-nope"})
    unknown = client.post(f"{API}/auth/login", json={"email": "ghost@example.com", "password": "nope-nope"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_login_rate_limited_after_repeated_failures(client: TestClient) -> None:
    register(client)
    client.cookies.clear()
    for _ in range(5):
        res = client.post(f"{API}/auth/login", json={"email": "jiyoon@example.com", "password": "wrong-pass"})
        assert res.status_code == 401
    res = client.post(f"{API}/auth/login", json={"email": "jiyoon@example.com", "password": "password123"})
    assert res.status_code == 429
    assert res.json()["error"]["code"] == "too_many_attempts"


def test_update_me(client: TestClient) -> None:
    register(client)
    res = client.patch(
        f"{API}/users/me",
        json={
            "issuer_display_name": "지윤 디자인 스튜디오",
            "bank_name": "가상 은행",
            "default_llm_mode": "local",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["issuer_display_name"] == "지윤 디자인 스튜디오"
    assert body["default_llm_mode"] == "local"

    # 이메일은 바꿀 수 없고, 필수 값은 비울 수 없다
    assert client.patch(f"{API}/users/me", json={"email": "x@example.com"}).status_code == 422
    res = client.patch(f"{API}/users/me", json={"name": None})
    assert res.status_code == 422
    assert res.json()["error"]["details"] == {"fields": ["name"]}


def test_csrf_rejects_foreign_origin(client: TestClient) -> None:
    register(client)
    res = client.post(f"{API}/auth/logout", headers={"Origin": "https://evil.example"})
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "csrf_rejected"

    res = client.patch(
        f"{API}/users/me", json={"name": "B"}, headers={"Referer": "https://evil.example/page"}
    )
    assert res.status_code == 403

    res = client.patch(f"{API}/users/me", json={"name": "B"}, headers={"Origin": "http://localhost:5173"})
    assert res.status_code == 200


def test_unknown_route_uses_error_format(client: TestClient) -> None:
    res = client.get(f"{API}/nope")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "not_found"


def test_csrf_allows_same_origin_on_any_host(client: TestClient) -> None:
    # LAN IP로 접속하면 Origin과 Host가 같은 주소다 (허용 목록에 없어도 같은 출처면 통과)
    register(client)
    lan = {"Origin": "http://192.168.0.150:5173", "Host": "192.168.0.150:5173"}
    assert client.patch(f"{API}/users/me", json={"name": "B"}, headers=lan).status_code == 200

    # Host만 맞춘 다른 사이트의 요청은 거절
    spoofed = {"Origin": "http://192.168.0.99:5173", "Host": "192.168.0.150:5173"}
    assert client.patch(f"{API}/users/me", json={"name": "C"}, headers=spoofed).status_code == 403


def test_change_password_and_login_with_new_one(client: TestClient) -> None:
    register(client)
    res = client.patch(
        f"{API}/users/me/password", json={"current_password": "password123", "new_password": "new-pass-456"}
    )
    assert res.status_code == 204

    client.cookies.clear()
    assert (
        client.post(
            f"{API}/auth/login", json={"email": "jiyoon@example.com", "password": "new-pass-456"}
        ).status_code
        == 200
    )
    client.cookies.clear()
    assert (
        client.post(
            f"{API}/auth/login", json={"email": "jiyoon@example.com", "password": "password123"}
        ).status_code
        == 401
    )


def test_change_password_rejects_wrong_current_and_same_password(client: TestClient) -> None:
    register(client)
    res = client.patch(
        f"{API}/users/me/password", json={"current_password": "wrong-pass", "new_password": "new-pass-456"}
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "wrong_password"

    res = client.patch(
        f"{API}/users/me/password", json={"current_password": "password123", "new_password": "password123"}
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "same_password"

    res = client.patch(
        f"{API}/users/me/password", json={"current_password": "password123", "new_password": "짧음"}
    )
    assert res.status_code == 422


def test_change_password_revokes_other_sessions(client: TestClient) -> None:
    register(client)
    first_session = client.cookies.get("fh_session")

    client.cookies.clear()
    res = client.post(f"{API}/auth/login", json={"email": "jiyoon@example.com", "password": "password123"})
    assert res.status_code == 200
    second_session = client.cookies.get("fh_session")

    client.cookies.clear()
    client.cookies.set("fh_session", second_session)
    res = client.patch(
        f"{API}/users/me/password", json={"current_password": "password123", "new_password": "new-pass-456"}
    )
    assert res.status_code == 204

    # 변경에 쓴 세션은 유지되고, 다른 세션은 무효가 된다
    client.cookies.clear()
    client.cookies.set("fh_session", second_session)
    assert client.get(f"{API}/users/me").status_code == 200
    client.cookies.clear()
    client.cookies.set("fh_session", first_session)
    assert client.get(f"{API}/users/me").status_code == 401
