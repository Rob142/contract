from fastapi.testclient import TestClient

from tests.conftest import register


def test_profile_photo_is_private_and_can_be_removed(client: TestClient) -> None:
    url = "/api/v1/users/me/avatar"
    image = b"\x89PNG\r\n\x1a\nexample"
    assert client.get(url).status_code == 401
    register(client, email="avatar-owner@example.com")
    assert client.get(url).status_code == 404
    assert client.put(url, files={"file": ("photo.png", image, "image/png")}).status_code == 204
    response = client.get(url)
    assert response.content == image
    assert response.headers["content-type"] == "image/png"
    register(client, email="avatar-other@example.com")
    assert client.get(url).status_code == 404
    assert client.put(url, files={"file": ("bad.png", b"not an image", "image/png")}).status_code == 422
    large_image = image + b"x" * (2 * 1024 * 1024)
    assert client.put(url, files={"file": ("large.png", large_image, "image/png")}).status_code == 413
    login = {"email": "avatar-owner@example.com", "password": "password123"}
    assert client.post("/api/v1/auth/login", json=login).status_code == 200
    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404
