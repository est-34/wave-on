def test_browser_write_origins(client):
    origin_url = str(client.base_url).rstrip("/")
    path = "/api/v1/demo/bootstrap"
    for origin in (origin_url, "https://ui.example"):
        response = client.post(path, headers={"Origin": origin})
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"

    for origin in ("null", "https://other.example"):
        response = client.post("/api/v1/demo/reset", headers={"Origin": origin})
        assert response.status_code == 403
        assert response.headers["cache-control"] == "no-store"

    duplicate = [("Origin", origin_url), ("Origin", "https://other.example")]
    assert client.post(path, headers=duplicate).status_code == 403
    users = client.get("/api/v1/users")
    assert users.headers["cache-control"] == "no-store"
    assert users.headers["x-frame-options"] == "SAMEORIGIN"
