from io import BytesIO

from fastapi.testclient import TestClient
from PIL import Image

from tests.conftest import register

URL = "/api/v1/users/me/avatar"


def photo(fmt: str = "PNG", size: tuple[int, int] = (12, 12)) -> bytes:
    buffer = BytesIO()
    Image.new("RGB", size, "white").save(buffer, format=fmt)
    return buffer.getvalue()


def test_profile_photo_is_private_can_be_replaced_and_removed(client: TestClient) -> None:
    image = photo()
    assert client.get(URL).status_code == 401
    register(client, email="avatar-owner@example.com")
    assert client.get(URL).status_code == 404
    assert client.put(URL, files={"file": ("photo.png", image, "image/png")}).status_code == 204
    response = client.get(URL)
    assert response.content == image
    assert response.headers["content-type"] == "image/png"
    assert response.headers["cache-control"] == "private, no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    register(client, email="avatar-other@example.com")
    assert client.get(URL).status_code == 404
    login = {"email": "avatar-owner@example.com", "password": "password123"}
    assert client.post("/api/v1/auth/login", json=login).status_code == 200
    assert client.get(URL).content == image
    assert client.delete(URL).status_code == 204
    assert client.get(URL).status_code == 404


def test_profile_photo_missing_file_returns_404(client: TestClient, monkeypatch) -> None:
    register(client, email="avatar-missing@example.com")
    assert client.put(URL, files={"file": ("photo.png", photo(), "image/png")}).status_code == 204

    class VanishingFile:
        """존재 확인 뒤 다른 탭이 지운 파일을 흉내 낸다."""

        def open(self, *args: object, **kwargs: object) -> None:
            raise FileNotFoundError

    monkeypatch.setattr("app.api.routes.users._avatar_path", lambda user: VanishingFile())
    response = client.get(URL)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


def test_profile_photo_rejects_broken_unsupported_and_huge_files(client: TestClient) -> None:
    register(client, email="avatar-owner@example.com")
    png = photo()
    fake_png = b"\x89PNG\r\n\x1a\nthis is not really a png"
    truncated = png[: len(png) // 2]
    assert client.put(URL, files={"file": ("fake.png", fake_png, "image/png")}).status_code == 422
    assert client.put(URL, files={"file": ("truncated.png", truncated, "image/png")}).status_code == 422
    assert client.put(URL, files={"file": ("photo.gif", photo("GIF"), "image/gif")}).status_code == 422
    oversized = png + b"x" * (2 * 1024 * 1024)
    assert client.put(URL, files={"file": ("huge.png", oversized, "image/png")}).status_code == 413
    # 거부된 사진은 저장되지 않고, 기존 사진도 지워지지 않는다
    assert client.get(URL).status_code == 404
    assert client.put(URL, files={"file": ("photo.jpg", photo("JPEG"), "image/jpeg")}).status_code == 204
    assert client.get(URL).headers["content-type"] == "image/jpeg"
    assert client.put(URL, files={"file": ("bad.png", fake_png, "image/png")}).status_code == 422
    assert client.get(URL).headers["content-type"] == "image/jpeg"
