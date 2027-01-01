"""A stand-in for a Postgres that freezes: it still takes connections and questions, and answers nothing until it is
awake again. Awake, it says yes to everything and has no rows."""

import socketserver
import struct
import threading

OK = b"R" + struct.pack("!II", 8, 0)  # whoever connects is let in


class _Connection(socketserver.StreamRequestHandler):
    def handle(self) -> None:
        self._body()  # who connects, and to which database
        self.server.awake.wait()
        state = b"I"  # no transaction is open
        self.wfile.write(OK + _ready(state))
        while (kind := self.rfile.read(1)) and kind != b"X":
            question = self._body().rstrip(b"\0").decode()
            self.server.waiting.append(question)
            self.server.awake.wait()
            self.server.waiting.remove(question)
            word = question.split(" ")[0]
            state = {"BEGIN": b"T", "COMMIT": b"I", "ROLLBACK": b"I"}.get(word, state)
            done = b"C" + struct.pack("!I", 5 + len(word)) + word.encode() + b"\0"
            self.wfile.write((done if word else b"I" + struct.pack("!I", 4)) + _ready(state))

    def _body(self) -> bytes:
        (length,) = struct.unpack("!I", self.rfile.read(4))
        return self.rfile.read(length - 4)


def _ready(state: bytes) -> bytes:
    return b"Z" + struct.pack("!I", 5) + state


class Postgres(socketserver.ThreadingTCPServer):
    daemon_threads = True

    def __init__(self):
        super().__init__(("127.0.0.1", 0), _Connection)
        self.awake = threading.Event()
        self.awake.set()
        self.waiting: list[str] = []  # the questions that have no answer yet
        host, port = self.server_address
        self.settings = {"host": host, "port": port, "user": "test", "dbname": "test"}
        self.settings |= {"sslmode": "disable", "gssencmode": "disable"}
