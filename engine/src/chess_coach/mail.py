"""The one email this project sends: the sign-in code of the hosted copy, through Resend.

https://resend.com/docs/api-reference/emails/send-email
"""

import contextlib
import logging
import os
import re
import uuid
from functools import lru_cache

import httpx

log = logging.getLogger("chess_coach.mail")

# Resend's shared sender, which only reaches the address the Resend account was made with. With a domain of one's own,
# CHESS_COACH_MAIL_FROM names an address on it, and then an email can go to anyone.
SENDER = "ChessBrain <onboarding@resend.dev>"
# Where an answer to the email goes, because the privacy page tells people to write one. It is never the owner's address
# unless they say so: everyone who asks for a code sees it.
ANSWERS = "CHESS_COACH_MAIL_REPLY_TO"
LASTS_MINUTES = 15

TEXT = f"""Your ChessBrain code is {{code}}

Type it on the page where you asked for it.
It works once, within {LASTS_MINUTES} minutes of being sent.
If you asked for another one there, only the newest works.

If you did not ask for this, you can ignore it. Nobody can sign in with your address without this code, so do not pass it on.
"""  # noqa: E501 - a paragraph of an email is one line
HTML = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<title>Your ChessBrain code</title>
</head>
<body style="margin:0;padding:24px;font:16px/24px -apple-system,'Segoe UI',Roboto,Arial,sans-serif">
<div style="max-width:480px">
<p style="margin:0 0 8px">Your ChessBrain code is</p>
<p style="margin:0 0 16px;font-size:36px;line-height:44px;font-weight:700;letter-spacing:2px;white-space:nowrap">{{code}}</p>
<p style="margin:0 0 16px">Type it on the page where you asked for it. It works once, within {LASTS_MINUTES} minutes of
being sent. If you asked for another one there, only the newest works.</p>
<p style="margin:0">If you did not ask for this, you can ignore it. Nobody can sign in with your address without this
code, so do not pass it on.</p>
</div>
</body>
</html>
"""  # noqa: E501


@lru_cache(maxsize=1)
def client() -> httpx.Client:
    key = os.environ["RESEND_API_KEY"].strip()
    return httpx.Client(base_url="https://api.resend.com", headers={"Authorization": f"Bearer {key}"}, timeout=5)


def send_code(to: str, code: str) -> bool:
    """Whether Resend took the email. The log says why not, without the code or Resend's words, which can repeat it."""
    shown = f"{code[:4]} {code[4:]}"
    email = {
        "from": os.environ.get("CHESS_COACH_MAIL_FROM", "").strip() or SENDER, "to": [to],
        "subject": f"{shown} is your ChessBrain code",
        "html": HTML.format(code=shown), "text": TEXT.format(code=shown),
    }  # fmt: skip
    answers = os.environ.get(ANSWERS, "").strip()
    if "@" in answers:  # the deploy script sends "none" where nobody has set it
        email["reply_to"] = answers
    once = {"Idempotency-Key": str(uuid.uuid4())}  # so that trying again never sends it twice
    for _ in range(2):
        try:
            reply = client().post("/emails", json=email, headers=once)
        except httpx.TransportError as err:
            log.warning("Resend could not be reached: %s", type(err).__name__)
            continue
        if reply.is_success:
            return True
        log.warning("Resend did not take the sign-in email: %s %s", reply.status_code, _name(reply))
        if reply.status_code < 500:
            break
    return False


def _name(reply: httpx.Response) -> str:
    """Resend's own word for what went wrong, such as `validation_error`."""
    with contextlib.suppress(ValueError, AttributeError):
        name = str(reply.json().get("name"))
        if re.fullmatch("[a-z_]{1,60}", name):
            return name
    return "without a reason"
