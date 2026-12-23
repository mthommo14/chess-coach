"""A stand-in for the parts of Supabase the hosted copy calls: private storage and email sign-in."""

import json

import httpx

OWNER = "owner@example.com"
CODE = "123456"


class Supabase:
    def __init__(self):
        self.buckets: dict[str, bool] = {}  # name -> public
        self.objects: dict[str, bytes] = {}
        self.uploads: list[str] = []
        self.made: list[dict] = []  # the codes asked for
        self.user = OWNER  # whom its answers name
        self.checked = 0  # codes it was asked about
        self.ended = 0  # its own sessions that were ended
        self.away = False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.away:
            raise httpx.ConnectError("away")
        assert request.headers["apikey"] == "sb_secret_test"
        path, body = request.url.path, request.content
        if path.startswith("/auth/v1/"):
            return self._auth(path.removeprefix("/auth/v1/"), request, json.loads(body or b"{}"))
        return self._storage(path.removeprefix("/storage/v1/"), request, body)

    def _storage(self, path: str, request: httpx.Request, body: bytes) -> httpx.Response:
        if path == "bucket":
            made = json.loads(body)
            self.buckets[made["id"]] = made["public"]
            return httpx.Response(200, json={"name": made["id"]})
        if path.startswith("bucket/"):
            name = path.removeprefix("bucket/")
            found = name in self.buckets
            return httpx.Response(200, json={"public": self.buckets[name]}) if found else self._missing()
        if path.startswith("object/authenticated/"):
            name = path.split("/", 3)[3]
            return httpx.Response(200, content=self.objects[name]) if name in self.objects else self._missing()
        if path.startswith("object/list/"):
            folder = json.loads(body)["prefix"] + "/"  # one folder is listed, by the names inside it
            return httpx.Response(
                200, json=[{"name": n.removeprefix(folder)} for n in self.objects if n.startswith(folder)]
            )
        if request.method == "DELETE":
            for name in json.loads(body)["prefixes"]:
                del self.objects[name]
            return httpx.Response(200, json=[])
        name = path.split("/", 2)[2]
        self.objects[name] = body
        self.uploads.append(name)
        return httpx.Response(200, json={"Key": name})

    def _missing(self) -> httpx.Response:
        return httpx.Response(400, json={"statusCode": "404", "error": "not_found", "message": "Object not found"})

    def _auth(self, path: str, request: httpx.Request, body: dict) -> httpx.Response:
        session = {"access_token": "theirs", "refresh_token": "r", "user": {"email": self.user}}
        if path == "admin/generate_link":
            self.made.append(body)
            return httpx.Response(200, json={"email_otp": CODE, "action_link": "https://a.link.example"})
        self.checked += path == "verify"
        if path == "verify" and body == {"type": "email", "email": OWNER, "token": CODE}:
            return httpx.Response(200, json=session)
        if path == "logout":
            assert request.headers["authorization"] == "Bearer theirs"
            self.ended += 1
            return httpx.Response(204)
        return httpx.Response(403, json={"error_code": "otp_expired", "msg": "Token has expired or is invalid"})
