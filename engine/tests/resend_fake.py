"""A stand-in for Resend, as far as `mail.py` uses it."""

import json

import httpx


class Resend:
    def __init__(self):
        self.sent: list[dict] = []
        self.keys: list[str] = []  # the idempotency key of every request
        self.answers: list[int | None] = []  # what the next requests get instead of 200; None: no answer at all

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert (request.method, str(request.url)) == ("POST", "https://api.resend.com/emails")
        assert request.headers["authorization"] == "Bearer re_test"
        self.keys.append(request.headers["idempotency-key"])
        email = json.loads(request.content)
        status = self.answers.pop(0) if self.answers else 200
        if status is None:
            raise httpx.ReadTimeout("slow")
        if status != 200:
            return httpx.Response(status, json={"name": "error", "message": f"No: {email['subject']} re_test"})
        self.sent.append(email)
        return httpx.Response(200, json={"id": "1"})
