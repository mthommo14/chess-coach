"""The API behind the desktop screens: games, reviews, background jobs, training sets and progress.

Every route is a thin layer over the module the MCP tools use too, so the app and a connected Claude always say the
same thing about the same game. The shapes are in docs/api.md.
"""

import contextlib
from typing import Annotated, Literal

import chess
from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field

from chess_coach import (
    aigame,
    arena,
    brilliant,
    brilliant_section,
    brilliant_why,
    classify,
    config,
    db,
    jobs,
    pasted,
    pictures,
    practice,
    progress,
    retry,
    review,
    so_far,
    starts,
    state,
    steps,
    strength,
    training,
    verdict,
    work_queue,
)
from chess_coach.config import player_name

GROUP = classify.MIN_GAMES  # games on each side of a comparison
LATELY = (10, 20, 30)  # the last so many games that the page of progress can count alone
BrilliantKind = Literal["any", *brilliant.KINDS]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class JobIn(Body):
    kind: Literal["refresh", "game", "first"]
    days: int | None = Field(None, ge=1, le=jobs.MAX_DAYS)
    game: str | None = Field(None, min_length=1, max_length=300)


class PointInAiGame(Body):
    id: str = Field(min_length=1, max_length=80)
    ply: int = Field(ge=0, le=2000)


class AiGameIn(Body):
    white: str = Field(max_length=40)
    black: str = Field(max_length=40)
    effort: Literal[aigame.EFFORTS] = "medium"
    max_moves: int = Field(aigame.MAX_MOVES, ge=1, le=200)
    max_minutes: int = Field(aigame.MAX_MINUTES, ge=1, le=180)
    fen: str | None = Field(None, max_length=120)
    origin: PointInAiGame | None = Field(None, alias="from")


class MoveOfGame(Body):
    game_id: str = Field(min_length=1, max_length=40)
    ply: int = Field(ge=1, le=1000)


class TrainingSetIn(Body):
    count: int = Field(10, ge=1, le=training.MAX_SET)
    title: str | None = Field(None, min_length=1, max_length=80)
    pattern: str | None = Field(None, max_length=60)
    theme: str | None = Field(None, max_length=60)
    mixed: bool = False  # only half of it has the theme
    opening: str | None = Field(None, max_length=120)
    source: Literal["mix", "mine", "library"] = "mix"
    harder: int = Field(0, ge=-2, le=2)
    level: Literal[tuple(training.LEVELS)] | None = None
    brilliant: BrilliantKind | None = None
    again: bool = False
    game_id: str | None = Field(None, max_length=40)  # that game's puzzles, or with `ply` that move's
    ply: int | None = Field(None, ge=1, le=1000)
    just_seen: MoveOfGame | None = None
    first: str | None = Field(None, max_length=120)
    endless: bool = False
    go_on: bool = False


class MorePuzzlesIn(Body):
    have: int = Field(ge=0, le=100_000)


class AiGameMoveIn(Body):
    move: str = Field(min_length=2, max_length=10)
    seen: int | None = Field(None, ge=0, le=2000)


class TryIn(Body):
    ply: int = Field(ge=1, le=1000)
    move: str = Field(min_length=2, max_length=10)


class AskedMoveIn(Body):
    fen: str = Field(max_length=120)
    move: str = Field(min_length=2, max_length=10)
    lead_in: str | None = Field(None, min_length=4, max_length=5)
    fen_before_lead_in: str | None = Field(None, max_length=120)


class PastedIn(Body):
    text: str = Field(max_length=pasted.LONGEST)
    whose: str | None = Field(None, max_length=200)


class KeptGameIn(Body):
    pgn: str = Field(max_length=pasted.LONGEST)
    side: Literal["white", "black"]
    yours: bool
    result: Literal["1-0", "0-1", "1/2-1/2"] | None = None


def _puzzles_by_ply(game_id: str) -> dict[int, list[str]]:
    ids = []
    with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
        ids = [r[0] for r in con.execute("SELECT id FROM puzzles WHERE game_id = ? ORDER BY id", [game_id]).fetchall()]
    out: dict[int, list[str]] = {}
    for puzzle_id in ids:
        out.setdefault(int(puzzle_id.split(":")[2]), []).append(puzzle_id)
    return out


def _after(fen: str, uci: str) -> str:
    b = chess.Board(fen)
    b.push_uci(uci)
    return b.fen()


def _trend(pattern: str, title: str) -> dict:
    """How many of the last GROUP games had this mistake, next to the GROUP before them, once both exist."""
    with db.connect() as con:
        rows = con.execute(
            "SELECT list_contains(patterns, ?) FROM game_reports WHERE time_class = ? ORDER BY end_time DESC",
            [pattern, config.time_class()],
        ).fetchall()
    hits = [bool(r[0]) for r in rows]
    recent = {"games": GROUP, "affected": sum(hits[:GROUP])} if len(hits) >= GROUP else None
    before = {"games": GROUP, "affected": sum(hits[GROUP : 2 * GROUP])} if len(hits) >= 2 * GROUP else None
    return {"pattern": pattern, "title": title, "games_needed": GROUP, "analysed": len(hits), "recent": recent,
            "previous": before}  # fmt: skip


def _lately(analysed: int) -> list[dict]:
    """The same count of mistakes over the last few games alone, for each number of games that leaves some out."""
    kept = ("pattern", "count", "games", "points_lost", "share_of_loss")
    return [
        {"games": last, "mistakes": [{k: r[k] for k in kept} for r in review.mistakes(last=last)["patterns"]]}
        for last in LATELY if last < analysed
    ]  # fmt: skip


def _progress() -> dict:
    found = review.mistakes()
    top, newest = found["patterns"][0] if found["patterns"] else None, pictures.of_mistakes()
    return {
        "analysed_games": found["analysed_games"],
        "games_needed": GROUP,
        "mistakes": [{k: r[k] for k in ("pattern", "title", "meaning", "count", "games", "points_lost", "share_of_loss",
                                        "often")} | newest[r["pattern"]] for r in found["patterns"]],
        "lately": _lately(found["analysed_games"]),
        "trend": _trend(top["pattern"], top["title"]) if top else None,
    } | progress.report(top["pattern"] if top else None)  # fmt: skip


def router() -> APIRouter:
    from chess_coach.api import ApiError

    r = APIRouter()

    def attempt(run, *args, **kwargs):
        """Turn the modules' own refusals, which are written for the player, into the contract's errors."""
        try:
            return run(*args, **kwargs)
        except arena.MovedOnError as err:
            raise ApiError(409, "moved_on", str(err)) from err
        except arena.BusyError as err:
            raise ApiError(409, "conflict", str(err)) from err
        except (jobs.UnknownJobError, review.UnknownGameError, arena.UnknownAiGameError) as err:
            raise ApiError(404, "not_found", str(err)) from err
        except (jobs.NoJobsHereError, arena.NotHereError, brilliant_section.NoLibraryError) as err:
            raise ApiError(503, "unavailable", str(err)) from err
        except work_queue.QueueFullError:  # which has a time at which to try again
            raise
        except (jobs.JobError, arena.ArenaError, retry.RetryError, training.TrainingError,
                verdict.VerdictError, brilliant_why.WhyError) as err:  # fmt: skip
            raise ApiError(400, "bad_request", str(err)) from err

    @r.get("/ai-players")
    def ai_players() -> dict:
        return arena.setup()

    @r.get("/ai-games")
    def ai_games() -> dict:
        return arena.listed()

    @r.post("/ai-games")
    def ai_game_start(body: AiGameIn) -> dict:
        origin = body.origin.model_dump() if body.origin else None
        return attempt(arena.start, body.white, body.black, body.effort, body.max_moves, body.max_minutes, body.fen,
                       origin)  # fmt: skip

    @r.get("/ai-games/{game_id}")
    def ai_game(game_id: str) -> dict:
        return attempt(arena.get, game_id)

    @r.post("/ai-games/{game_id}/pause")
    def ai_game_pause(game_id: str) -> dict:
        return attempt(arena.pause, game_id)

    @r.post("/ai-games/{game_id}/resume")
    def ai_game_resume(game_id: str) -> dict:
        return attempt(arena.resume, game_id)

    @r.post("/ai-games/{game_id}/stop")
    def ai_game_stop(game_id: str) -> dict:
        return attempt(arena.stop, game_id)

    @r.post("/ai-games/{game_id}/moves")
    def ai_game_move(game_id: str, body: AiGameMoveIn) -> dict:
        return attempt(arena.move, game_id, body.move, body.seen)

    @r.get("/games")
    def games(
        outcome: Literal["won", "lost", "drew"] | None = None,
        time_class: Literal["rapid", "blitz", "bullet", "daily", "all"] | None = None,
        q: Annotated[str, Query(max_length=100)] = "",
        yours: bool = True,
        analysed: bool | None = None,
        sort: Literal[tuple(review.SORTS)] = "played",
        order: Literal["asc", "desc"] = "desc",
        limit: int = 20,
        offset: int = 0,
    ) -> dict:
        if not (1 <= limit <= 100 and 0 <= offset <= 1_000_000):
            raise ApiError(400, "bad_request", "limit is 1 to 100 and offset is 0 to 1,000,000.")
        kind = time_class or ("all" if q.strip() or not yours else config.time_class())
        with db.connect():  # opening the file is most of the work, and while it is open the others share it
            found, total = review.list_games(limit, offset, None if kind == "all" else kind, analysed, outcome, q,
                                             yours, sort, order == "asc")  # fmt: skip
            ids = [g["id"] for g in found]
            fresh, boards, graphs = review.freshness(), pictures.of_games(ids), review.graphs(ids)
        found = [g | {"board": boards[g["id"]], "graph": graphs.get(g["id"])} for g in found]
        return {"games": found, "total": total, "player": player_name(), "newest_game": fresh["newest_game"],
                "waiting": fresh["rapid_games_waiting"], "fetched_at": fresh["fetched_at"]}  # fmt: skip

    @r.post("/games/read")
    def read_pasted(body: PastedIn) -> dict:
        return pasted.read(body.text, body.whose)

    @r.post("/games")
    def keep_pasted(body: KeptGameIn) -> dict:
        game_id = pasted.keep(body.pgn, body.side, body.yours, body.result)
        return {"id": game_id, "job": jobs.shown(attempt(jobs.start, "game", {"game_id": game_id}))}

    @r.get("/games/{game_id}")
    def game(game_id: str) -> dict:
        found = attempt(review.review, game_id)
        by_ply, you = _puzzles_by_ply(game_id), found["color"] == "white" if found["players"] is None else None

        def told(fen: str, line: list[dict], start: str) -> list[dict]:
            return verdict.told(fen, [x["uci"] for x in line], you, start)

        moves = [
            m
            | {
                "puzzles": by_ply.get(m["ply"], []),
                "best_line": told(m["fen_before"], m["best_line"], m["fen_before"]),
                "reply_line": told(_after(m["fen_before"], m["uci"]), m["reply_line"], m["fen_before"]),
            }
            for m in found["moves"]
        ]
        played = found["line"] or moves
        turned = found["report"] and found["report"]["turning_ply"]
        board = pictures.after(found["start_fen"], [m["uci"] for m in played[:turned]], found["color"])
        return found | {"moves": moves, "opening_played": review.opening_played(found["start_fen"], played),
                        "board": board, "player": player_name()}  # fmt: skip

    @r.post("/games/{game_id}/try")
    def try_move(game_id: str, body: TryIn) -> dict:
        found = attempt(retry.try_move, game_id, body.ply, body.move)
        # It is the other side's turn now: the player made the move, unless the game is one of others.
        you = None if review.of_others(game_id) else found["fen"].split()[1] == "b"
        return found | {"reply_line": verdict.told(found["fen"], [m["uci"] for m in found["reply_line"]], you)}

    @r.post("/wrong-move")
    def wrong_move(body: AskedMoveIn) -> dict:
        return attempt(verdict.runs_into, body.fen, body.move, body.lead_in, body.fen_before_lead_in)

    @r.get("/jobs")
    def job_list() -> dict:
        return {"jobs": [jobs.shown(j) for j in jobs.active()]}

    @r.post("/jobs")
    def job_start(body: JobIn) -> dict:
        if body.kind == "game":
            if not body.game:
                raise ApiError(400, "bad_request", "Say which game to analyse.")
            args = {"game_id": attempt(review.game_id_from, body.game)}
        else:
            args = {"days": body.days}
        return jobs.shown(attempt(jobs.start, body.kind, args))

    @r.get("/jobs/{job_id}")
    def job(job_id: str) -> dict:
        return jobs.shown(attempt(jobs.get, job_id))

    @r.post("/training-sets")
    def training_set(body: TrainingSetIn) -> dict:
        if body.game_id is None and body.ply is not None:
            raise ApiError(400, "bad_request", "Give game_id with ply.")
        if body.game_id is not None:
            by_ply = _puzzles_by_ply(body.game_id)
            wanted = by_ply if body.ply is None else [body.ply]
            ids = [puzzle for ply in sorted(wanted) for puzzle in by_ply.get(ply, [])]
            if not ids:
                raise ApiError(404, "not_found", "There is no puzzle for that game or move.")
            return attempt(training.from_game, ids, whole=body.ply is None)
        if body.endless:
            return attempt(practice.start, theme=body.theme, source=body.source, level=body.level,
                           brilliant=body.brilliant)  # fmt: skip
        built = attempt(
            training.build,
            body.count,
            title=body.title,
            pattern=body.pattern,
            themes=[body.theme] if body.theme else None,
            mixed=body.mixed,
            opening=body.opening,
            source=body.source,
            harder=body.harder,
            level=body.level,
            brilliant=body.brilliant,
            again=body.again,
            seen_move=(body.just_seen.game_id, body.just_seen.ply) if body.just_seen else None,
            first=body.first,
            go_on=body.go_on,
        )
        return state.get_set_summary(built["id"])

    @r.post("/puzzle-sets/{set_id}/more")
    def more_puzzles(set_id: str, body: MorePuzzlesIn) -> dict:
        found = attempt(practice.more, set_id, body.have)
        if found is None:
            raise ApiError(404, "not_found", "There is no practice of that name that goes on.")
        return {"puzzles": so_far.with_games(found)}

    @r.get("/progress")
    def progress_report() -> dict:
        with db.connect():  # as for the games
            return _progress()

    @r.get("/strength")
    def player_strength() -> dict:
        return strength.player()

    @r.get("/steps")
    def opponent_steps() -> dict:
        return {"steps": steps.table()}

    @r.get("/training-options")
    def training_options() -> dict:
        patterns = [{"pattern": p, "title": t, "meaning": m} for p, (t, m, _) in classify.PATTERNS.items()]
        return {"patterns": patterns, "again": training.coming_back()}

    @r.get("/training-starts")
    def training_starts(level: Literal[tuple(training.LEVELS)] | None = None) -> dict:
        return starts.starts(level)

    @r.get("/brilliant")
    def brilliant_moves() -> dict:
        return brilliant_section.section()

    @r.post("/brilliant/today")
    def brilliant_today() -> dict:
        return attempt(brilliant_section.start_today)

    @r.post("/brilliant/why")
    def brilliant_explained(body: AskedMoveIn) -> dict:
        return attempt(brilliant_why.why, body.fen, body.move, body.lead_in, body.fen_before_lead_in)

    return r
