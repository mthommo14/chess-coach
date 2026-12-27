"""A stand-in for the part of Supabase the hosted copy calls: private storage."""

import json

import httpx


class Supabase:
    def __init__(self):
        self.buckets: dict[str, bool] = {}  # name -> public
        self.objects: dict[str, bytes] = {}
        self.uploads: list[str] = []
        self.downloads: list[str] = []
        self.away = False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.away:
            raise httpx.ConnectError("away")
        assert request.headers["apikey"] == "sb_secret_test"
        path, body = request.url.path, request.content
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
            self.downloads.append(name)
            return httpx.Response(200, content=self.objects[name]) if name in self.objects else self._missing()
        if path.startswith("object/list/"):
            prefix = json.loads(body)["prefix"]
            folder = f"{prefix}/" if prefix else ""  # one folder is listed, by the names of the files and folders in it
            inside = {n.removeprefix(folder).split("/")[0] for n in self.objects if n.startswith(folder)}
            return httpx.Response(200, json=[{"name": name} for name in sorted(inside)])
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
