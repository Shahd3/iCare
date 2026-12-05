import pytest
from fastapi.testclient import TestClient

from server import create_app


@pytest.fixture
def client():
    return TestClient(create_app())


class FakeResponse:
    """Stands in for requests.Response."""

    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self._payload = payload if payload is not None else {}
        self.ok = status_code < 400

    def json(self):
        return self._payload

    def raise_for_status(self):
        import requests

        if not self.ok:
            raise requests.HTTPError(f"{self.status_code}")
