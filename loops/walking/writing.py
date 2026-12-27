"""Writes a finding as a script that a fresh browser runs again (`proving.py`), in words that a person can read."""

import json
import re
import textwrap

from loops.walking.checks import Fault
from loops.walking.steps import Finding


def slug(fault: Fault) -> str:
    words = re.sub(r"[^a-z0-9]+", "-", f"{fault.kind} {re.sub(r'[0-9]+', '', fault.at)}".lower()).strip("-")
    return words[:60].strip("-")


def _said(value) -> str:
    return json.dumps(value, ensure_ascii=False) if isinstance(value, str) else repr(value)


def script(finding: Finding) -> str:
    lines = [f"player.{s.verb}({', '.join(map(_said, s.args))})" for s in finding.steps]
    lines.append(f"player.must_have_met_no({_said(finding.fault.kind)}, {_said(finding.fault.at)})")
    return told(finding.fault.says, finding.fault.kind, finding.device, finding.dark, lines)


def told(says: str, kind: str, device: str, dark: bool, lines: list[str]) -> str:
    """The whole file, as `listed.py` describes it."""
    words = textwrap.fill(says.replace("\\", "").replace('"', ""), 116)
    head = [f'"""{words}"""', "", f"KIND = {_said(kind)}", f"DEVICE = {_said(device)}", f"DARK = {dark!r}"]
    return "\n".join([*head, "", "", "def proof(player):", *(f"    {line}" for line in lines), ""])
