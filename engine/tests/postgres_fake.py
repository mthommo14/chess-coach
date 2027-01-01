"""A stand-in for a Postgres that freezes: it still takes connections and questions, and answers nothing until it is
awake again. Awake, it says yes to everything and has no rows. It can also lose the connections that are open, without a
word to whoever holds them, and it takes new ones as before."""

import socketserver
import struct
import threading

OK = b"R" + struct.pack("!II", 8, 0)  # whoever connects is let in


class _Connection(socketserver.StreamRequestHandler):
    def handle(self) -> None:
        self.server.open.append(self)
        self._body()  # who connects, and to which database
        if not self.server.lets_in:
            self.server.awake.wait()
        state = b"I"  # no transaction is open
        self.wfile.write(OK + _ready(state))
        while (kind := self.rfile.read(1)) and kind != b"X":
            question = self._body().rstrip(b"\0").decode()
            self.server.awake.wait()
            if self in self.server.lost:
                continue
            word = question.split(" ")[0]
            state = {"BEGIN": b"T", "COMMIT": b"I", "ROLLBACK": b"I"}.get(word, state)
            done = b"C" + struct.pack("!I", 5 + len(word)) + word.encode() + b"\0"
            if word == "SELECT":
                self.wfile.write(b"T" + struct.pack("!Ih", 6, 0))  # the names of no columns
            self.wfile.write((done if word else b"I" + struct.pack("!I", 4)) + _ready(state))

    def finish(self) -> None:
        self.server.open.remove(self)
        super().finish()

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
        self.lets_in = False  # whoever connects while it is frozen, who then gets no answer to their first question
        self.open: list[_Connection] = []
        self.lost: list[_Connection] = []
        host, port = self.server_address
        self.settings = {"host": host, "port": port, "user": "test", "dbname": "test"}
        self.settings |= {"sslmode": "disable", "gssencmode": "disable"}

    def lose_connections(self) -> None:
        self.lost = list(self.open)
