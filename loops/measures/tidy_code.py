"""What `tidy` counts in the code itself, and where a fault can be planted in it. Nothing here runs the code.

Size is counted in words: every name, number, sign and text is one. Comments, lines for documentation and the way the
lines are broken do not count, so nothing is gained by taking a comment out or by writing two lines as one.
The app is read by TypeScript's own parser (`tidy_app.js`), which hands over the same things in the same form.
"""

import ast
import io
import json
import re
import subprocess
import tokenize
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

from loops import places

SAME = 45  # words in a row that are the same count as a copy: about six lines
BIG = 350  # words in one function, from which on it is a big one: about fifty lines
CROWDED = 12  # checks in one test, from which on it is several tests in one
SKIPPED = {tokenize.COMMENT, tokenize.NL, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.ENCODING,
           tokenize.ENDMARKER}  # fmt: skip
TURNED = {"<": ">=", "<=": ">", ">": "<=", ">=": "<", "==": "!=", "!=": "==", "in": "not in", "not in": "in",
          "is": "is not", "is not": "is"}  # fmt: skip
# A planted fault in code that ends programs or deletes files could reach what is not the test's.
# One of several ways to say something, as the patterns have them that read what a player writes: `|and then` before
# another one or a bracket.
ONE_OF = re.compile(r"(?<!\\)\|\w[\w' ?*+.\\-]*(?=[|)])")
# What keeps a pattern from saying yes to more: `(?!...)`, and the last end of a word or of the text on a line.
KEEPS_OUT = re.compile(r"\(\?<?!(?:[^()\\]|\\.)*\)|\\b(?!.*\\b)|(?<!\\)\$(?=[\"'])")
WIDER = {"fullmatch": "match", "match": "search"}
UNTOUCHED = re.compile(r"kill|terminate|rmtree|rmdir|unlink|rmSync|Popen|subprocess|spawn|execFile|child_process")


@dataclass(frozen=True)
class Fault:
    file: str
    line: int
    kind: str
    start: int  # the place in the text of the line, and its end there
    end: int
    new: str
    inside: str = ""  # the function it is in, or the name at the top of the file that it gives a value

    def text(self, source: str) -> str:
        """The file with the fault in it."""
        lines = source.split("\n")
        line = lines[self.line - 1]
        lines[self.line - 1] = line[: self.start] + self.new + line[self.end :]
        return "\n".join(lines)


@dataclass
class Code:
    """One file, read."""

    name: str
    words: list[str] = field(default_factory=list)
    lines: list[int] = field(default_factory=list)  # the line of each word
    functions: list[tuple[str, int, int]] = field(default_factory=list)  # name, line, words
    faults: list[Fault] = field(default_factory=list)
    runs: set[int] = field(default_factory=set)  # the lines on which something can run
    made: list[tuple[str, int]] = field(default_factory=list)  # what it gives others: name, line
    used: Counter = field(default_factory=Counter)  # every name in it, and every word of its texts
    crowds: int = 0  # checks beyond CROWDED, over all its tests
    off: int = 0  # how often it switches off a rule of the linters or the types

    def words_of(self, function: tuple[str, int, int]) -> list[str]:
        start = bisect_left(self.lines, function[1])
        return self.words[start : start + function[2]]

    def lines_of(self, function: tuple[str, int, int]) -> set[int]:
        start = bisect_left(self.lines, function[1])
        return set(self.lines[start : start + function[2]])


# ---------- Python ----------


def python(name: str, source: str) -> Code:
    code, tree = Code(name), ast.parse(source)
    source_lines = source.split("\n")
    told = {(n.body[0].lineno, n.body[0].col_offset) for n in ast.walk(tree)
            if isinstance(n, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef) and n.body
            and isinstance(n.body[0], ast.Expr) and isinstance(n.body[0].value, ast.Constant)
            and isinstance(n.body[0].value.value, str)}  # fmt: skip
    for word in tokenize.generate_tokens(io.StringIO(source).readline):
        if word.type in SKIPPED or (word.type == tokenize.STRING and word.start in told):
            continue
        code.words.append(word.string)
        code.lines.append(word.start[0])
        if word.type == tokenize.NAME:
            code.used[word.string] += 1
        elif word.type in (tokenize.STRING, tokenize.FSTRING_MIDDLE):
            code.used.update(re.findall(r"[A-Za-z_]\w*", word.string))
    code.runs = _runs(compile(source, name, "exec", dont_inherit=True))
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            size = bisect_right(code.lines, node.end_lineno) - bisect_left(code.lines, node.lineno)
            code.functions.append((node.name, node.lineno, size))
            checks = sum(isinstance(n, ast.Assert) for n in ast.walk(node))
            code.crowds += max(0, checks - CROWDED) if node.name.startswith("test_") else 0
    code.made = [m for m in _made(tree) if not m[0].startswith("__")]
    code.faults = [f for f in _python_faults(name, tree, source_lines) if f.end <= len(source_lines[f.line - 1])]
    return code


def bodies(source: str) -> dict[str, str]:
    """What each test of a file says, by its name, without its cases, which are tests of their own. Everything beside
    the tests is under an empty name."""
    tree, out = ast.parse(source), {}

    class Tests(ast.NodeTransformer):
        def visit_FunctionDef(self, node):
            if not node.name.startswith("test_"):
                return node
            node.decorator_list = []
            out[node.name] = out.get(node.name, "") + ast.dump(node)
            return None

        visit_AsyncFunctionDef = visit_FunctionDef

    out[""] = ast.dump(Tests().visit(tree))
    return out


def outcomes(source: str) -> dict[str, list[set[str]]]:
    """For each test with a table of cases, what stands in each column that holds few things again and again, such as
    whether the answer is yes. Numbers are none: there a few cases can stand for all."""
    out: dict[str, list[set[str]]] = defaultdict(list)
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            continue
        for how in node.decorator_list:
            if not (isinstance(how, ast.Call) and "'parametrize'" in ast.dump(how.func) and len(how.args) > 1):
                continue
            table = how.args[1].elts if isinstance(how.args[1], ast.List | ast.Tuple) else []
            rows = [row.args if isinstance(row, ast.Call) else getattr(row, "elts", [row]) for row in table]
            for column in zip(*rows, strict=False):
                kinds = {ast.unparse(cell) for cell in column if not _is_number(cell)}
                out[node.name].append(kinds if len(kinds) <= len(rows) / 2 else set())
    return out


def _is_number(node: ast.AST) -> bool:
    return isinstance(node, ast.Constant) and type(node.value) in (int, float)


def near(tests: Iterable[tuple[Code, list[str]]], codes: dict[str, Code]) -> dict[str, set[int]]:
    """The lines of what these words of tests name in the files that the tests name, and of what that names in turn. A
    test of a table may run half of the engine before it comes to what it is about."""
    out: dict[str, set[int]] = defaultdict(set)
    asked = [(set(words), test.used.keys(), "") for test, words in tests]
    for _ in range(2):
        found = [(code, f) for code in codes.values() for f in code.functions
                 if any(f[0] in words and (code.name == own or Path(code.name).stem in files)
                        for words, files, own in asked)]  # fmt: skip
        for code, f in found:
            out[code.name] |= code.lines_of(f)
        asked = [(words := set(code.words_of(f)), words | code.used.keys() if code.name[-3:] != ".py" else words,
                  code.name) for code, f in found]  # fmt: skip
    return out


def fixtures(source: str) -> dict[str, str]:
    """What each fixture of a conftest.py says, by its name, with the imports that it uses. What every test meets, such
    as a fixture that nobody has to ask for, is under an empty name."""
    out, imports, every = {}, {}, []
    for node in ast.parse(source).body:
        if isinstance(node, ast.Import | ast.ImportFrom):
            said = ast.dump(node)
            imports |= {(alias.asname or alias.name).split(".")[0]: said for alias in node.names}
        elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef) and any(
            "'fixture'" in (made := ast.dump(d)) and "autouse" not in made for d in node.decorator_list
        ):
            out[node.name] = node
        else:
            every.append(node)

    def said(*nodes: ast.AST) -> str:
        used = sorted({n.id for node in nodes for n in ast.walk(node) if isinstance(n, ast.Name)} & imports.keys())
        return "\n".join([*map(ast.dump, nodes), *(imports[name] for name in used)])

    return {name: said(node) for name, node in out.items()} | {"": said(*every)}


def _runs(code) -> set[int]:
    """Every line that Python can stop at, in this code and in what it holds."""
    out = {line for _, _, line in code.co_lines() if line}
    for inner in code.co_consts:
        if hasattr(inner, "co_code"):
            out |= _runs(inner)
    return out


def _made(tree: ast.Module) -> list[tuple[str, int]]:
    """The names a file makes at its top, and the methods of its classes. What has a decorator is used by whoever
    decorates it, such as the address of the API."""
    out = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef) and not node.decorator_list:
            out.append((node.name, node.lineno))
        if isinstance(node, ast.ClassDef) and not node.bases:  # or the base may be what calls them
            out += [(n.name, n.lineno) for n in node.body
                    if isinstance(n, ast.FunctionDef | ast.AsyncFunctionDef) and not n.decorator_list]  # fmt: skip
        if isinstance(node, ast.Assign | ast.AnnAssign):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            out += [(t.id, node.lineno) for t in targets if isinstance(t, ast.Name)]
    return out


def _python_faults(name: str, tree: ast.Module, lines: list[str]) -> Iterable[Fault]:
    def at(node_line: int, byte: int) -> int:
        return len(lines[node_line - 1].encode()[:byte].decode())

    def fault(kind: str, first, last, new: str, inside: str, start=None, end=None) -> Iterable[Fault]:
        if first.lineno != last.end_lineno or first.end_lineno != first.lineno:
            return  # over several lines: then the lines after it would move
        begins = at(first.lineno, first.col_offset) if start is None else start
        ends = at(last.lineno, last.end_col_offset) if end is None else end
        yield Fault(name, first.lineno, kind, begins, ends, new, inside)

    def words(node, inside: str) -> Iterable[Fault]:
        for n in range(node.lineno, node.end_lineno + 1):
            line = lines[n - 1]
            begins = at(n, node.col_offset) if n == node.lineno else 0
            ends = at(n, node.end_col_offset) if n == node.end_lineno else len(line)
            for m in ONE_OF.finditer(line, begins, ends):
                yield Fault(name, n, "one of several words left out", m.start(), m.end(), "", inside)
            for m in KEEPS_OUT.finditer(line, begins, ends):
                yield Fault(name, n, "a pattern that lets more through", m.start(), m.end(), "", inside)

    def walk(node, inside: str) -> Iterable[Fault]:
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
            return  # a line of documentation
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            inside = node.name
            if UNTOUCHED.search("\n".join(lines[node.lineno - 1 : node.end_lineno])):
                return
        if isinstance(node, ast.JoinedStr) or (isinstance(node, ast.Constant) and isinstance(node.value, str)):
            yield from words(node, inside)
        match node:
            case ast.Compare(left=left, ops=[_], comparators=[right]) if left.end_lineno == right.lineno:
                start, end = at(left.end_lineno, left.end_col_offset), at(right.lineno, right.col_offset)
                between = lines[right.lineno - 1][start:end]
                if (sign := " ".join(between.split())) in TURNED:
                    yield from fault("a comparison turned round", left if left.lineno == left.end_lineno else right,
                                     right, f" {TURNED[sign]} ", inside, start, end)  # fmt: skip
            case ast.Constant(value=int() | float() as number) if not isinstance(number, bool):
                yield from fault("a number off by one", node, node, repr(number + 1), inside)
            case ast.Constant(value=str() as text) if " " in text:  # words for a person
                yield from fault("a text left out", node, node, "''", inside)
            case ast.JoinedStr(values=parts) if any(isinstance(p, ast.Constant) and " " in p.value for p in parts):
                yield from fault("a text left out", node, node, "''", inside)
            case ast.If(test=test) | ast.IfExp(test=test) if not isinstance(test, ast.Constant):
                yield from fault("a branch left out", test, test, "False", inside)
            case ast.BoolOp(op=op, values=[left, right, *_]) if left.end_lineno == right.lineno:
                start, end = at(left.end_lineno, left.end_col_offset), at(right.lineno, right.col_offset)
                if lines[right.lineno - 1][start:end].strip() in ("and", "or"):
                    new = " or " if isinstance(op, ast.And) else " and "
                    yield from fault("and for or", left if left.lineno == left.end_lineno else right, right, new,
                                     inside, start, end)  # fmt: skip
            case ast.Call(func=ast.Attribute(attr=how) as func) if how in WIDER:
                end = at(func.end_lineno, func.end_col_offset)
                if func.lineno == func.end_lineno:
                    yield from fault("a pattern that lets more through", func, func, WIDER[how], inside, end - len(how),
                                     end)  # fmt: skip
            case ast.Return(value=value) if value is not None and not isinstance(value, ast.Constant):
                yield from fault("an answer left out", value, value, "None", inside)
            case ast.Expr(value=ast.Call()):
                yield from fault("a step left out", node, node, "pass", inside)
        for child in ast.iter_child_nodes(node):
            if isinstance(node, ast.JoinedStr) and isinstance(child, ast.Constant):
                continue
            if isinstance(child, ast.expr | ast.stmt | ast.ExceptHandler | ast.comprehension | ast.match_case
                          | ast.withitem | ast.keyword):  # fmt: skip
                yield from walk(child, inside)

    for node in tree.body:
        if isinstance(node, ast.Assign | ast.AnnAssign) and node.value is not None:
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            named = next((t.id for t in targets if isinstance(t, ast.Name)), "")
            yield from walk(node.value, f"={named}" if named else "")
        elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            yield from walk(node, "")


# ---------- the app ----------


def app(folder: Path, names: list[str]) -> dict[str, Code]:
    """The files of the app as TypeScript reads them. Style sheets are read here."""
    out = {}
    typed = [n for n in names if re.search(r"\.(tsx?|js|mjs)$", n)]
    asked = json.dumps({"folder": str(folder), "files": typed, "crowded": CROWDED})
    got = subprocess.run(["node", str(Path(__file__).with_name("tidy_app.js"))], input=asked, text=True,
                         encoding="utf-8", capture_output=True, check=False, creationflags=places.QUIET)  # fmt: skip
    if got.returncode:
        raise RuntimeError(f"tidy_app.js could not read the app: {got.stderr[-800:]}")
    for name, told in json.loads(got.stdout).items():
        out[name] = Code(
            name, told["words"], told["lines"], [tuple(f) for f in told["functions"]],
            [Fault(name, **f) for f in told["faults"]], set(told["runs"]), [tuple(m) for m in told["made"]],
            Counter(told["used"]), told["crowds"],
        )  # fmt: skip
    for name in names:
        if name.endswith(".css"):
            out[name] = style(name, (folder / name).read_text(encoding="utf-8"))
    return out


def style(name: str, source: str) -> Code:
    """A style sheet: its words, and the classes that it dresses."""
    text = re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", " ", m[0]), source, flags=re.S)
    code = Code(name)
    for n, line in enumerate(text.split("\n"), 1):
        words = re.findall(r"[\w.%#-]+|[^\s\w]", line)
        code.words += words
        code.lines += [n] * len(words)
    for m in re.finditer(r"([^{};]*)\{", text):
        for one in re.finditer(r"\.([A-Za-z][\w-]*)", m[1]):
            code.made.append((one[1], text.count("\n", 0, m.start(1) + one.start()) + 1))
    return code


# ---------- counts over many files ----------


def copies(codes: Iterable[Code], same: int = SAME) -> dict[tuple[str, int], list[tuple[str, int]]]:
    """Every stretch of `same` words or more that is there again, by the place where the later one starts, with all
    the places it is at. Overlapping stretches of the same copy are one."""
    seen: dict[int, tuple[str, int]] = {}
    found: dict[tuple[str, int], list[tuple[str, int]]] = {}
    for code in sorted(codes, key=lambda c: c.name):
        words, n = code.words, 0
        ids = [hash(w) for w in words]
        while n + same <= len(words):
            key = hash(tuple(ids[n : n + same]))
            first = seen.get(key)
            if first is None or (first[0] == code.name and first[1] + same > n):
                seen.setdefault(key, (code.name, n))
                n += 1
                continue
            found[code.name, n] = [first]
            for skip in range(same):  # what is inside a copy can be copied a third time
                if n + skip + same <= len(words):
                    seen.setdefault(hash(tuple(ids[n + skip : n + skip + same])), (code.name, n + skip))
            n += same
    return found


def twice(codes: Iterable[Code], same: int = SAME) -> int:
    """How many words stand in a copy of something that is there before."""
    return len(copies(codes, same)) * same


def unused(makers: Iterable[Code], users: Iterable[Code]) -> list[tuple[str, int, str]]:
    """What is made and never named again by any code but tests. A name is looked for in texts too, because the API, the
    tools of the coach and the styles are named there; so what is on this list is hardly ever used by a side door."""
    makers = list(makers)
    everywhere, made = Counter(), Counter()
    for code in users:
        everywhere.update(code.used)
    for code in makers:
        made.update(name for name, _ in set(code.made))
    out = []
    for code in makers:
        for name, line in code.made:
            if everywhere[name] <= (0 if code.name.endswith(".css") else made[name]):
                out.append((code.name, line, name))
    return sorted(set(out))


def kept_in(makers: Iterable[Code], users: Iterable[Code]) -> list[tuple[str, int, str]]:
    """What the app gives to other files, and only its own file names: the word `export` too many."""
    users, out = list(users), []
    where: dict[str, set[str]] = defaultdict(set)
    for code in users:
        for name in code.used:
            where[name].add(code.name)
    for code in makers:
        out += [
            (code.name, line, name) for name, line in code.made if where[name] == {code.name} and code.used[name] > 1
        ]
    return sorted(out)


def undressed(sheets: Iterable[Code], users: Iterable[Code]) -> list[tuple[str, int, str]]:
    """Classes of the style sheets that no code names. A name that is put together, such as `slip-` and a kind, counts
    for all that begin like it."""
    words, starts = set(), set()
    for code in users:
        for word in code.used:
            words.add(word)
            if word.endswith("-"):
                starts.add(word)
    out: dict[str, tuple[str, int, str]] = {}
    for sheet in sheets:
        for name, line in sheet.made:
            if name not in words and not any(name.startswith(s) for s in starts):
                out.setdefault(name, (sheet.name, line, name))
    return sorted(out.values())


def big(codes: Iterable[Code]) -> int:
    """The words by which functions are longer than a big one."""
    return sum(max(0, size - BIG) for code in codes for _, _, size in code.functions)


def by_file(faults: Iterable[Fault]) -> dict[str, list[Fault]]:
    out = defaultdict(list)
    for fault in faults:
        out[fault.file].append(fault)
    return out
