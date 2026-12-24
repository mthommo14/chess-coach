"""The one email this project sends: the sign-in code of the hosted copy, through Resend.

https://resend.com/docs/api-reference/emails/send-email
"""

import logging
import os
import uuid
from functools import lru_cache

import httpx

log = logging.getLogger("chess_coach.mail")

# Resend's shared sender. It only reaches the address the Resend account was made with, which is all that is needed.
SENDER = "ChessBrain <onboarding@resend.dev>"
LASTS = "one hour"  # Supabase's default for a code

TEXT = f"""Your ChessBrain code is {{code}}

Type it on the page where you asked for it. It works once, for {LASTS}, and only the newest code works.

If you did not ask for this, ignore it.
"""
HTML = f"""<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;font:16px/24px -apple-system,'Segoe UI',Roboto,Arial,sans-serif">
<p style="margin:0 0 8px">Your ChessBrain code is</p>
<p style="margin:0 0 16px;font-size:36px;line-height:44px;font-weight:700;letter-spacing:4px">{{code}}</p>
<p style="margin:0 0 16px">Type it on the page where you asked for it. It works once, for {LASTS}, and only the newest
code works.</p>
<p style="margin:0">If you did not ask for this, ignore it.</p>
</body>
</html>
"""


@lru_cache(maxsize=1)
def client() -> httpx.Client:
    key = os.environ["RESEND_API_KEY"].strip()
    return httpx.Client(base_url="https://api.resend.com", headers={"Authorization": f"Bearer {key}"}, timeout=5)


def send_code(to: str, code: str) -> bool:
    """Whether Resend took the email. The log says why not, without the code or Resend's words, which can repeat it."""
    email = {
        "from": SENDER, "to": [to], "subject": f"{code} is your ChessBrain code",
        "html": HTML.format(code=code), "text": TEXT.format(code=code),
    }  # fmt: skip
    once = {"Idempotency-Key": str(uuid.uuid4())}  # so that trying again never sends it twice
    for _ in range(2):
        try:
            reply = client().post("/emails", json=email, headers=once)
        except httpx.TransportError as err:
            log.warning("Resend could not be reached: %s", type(err).__name__)
            continue
        if reply.is_success:
            return True
        log.warning("Resend did not take the sign-in email: %s", reply.status_code)
        if reply.status_code < 500:
            break
    return False
