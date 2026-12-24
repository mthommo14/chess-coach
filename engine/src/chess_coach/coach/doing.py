"""The coach's tools that do something with the player: teach on the board, start a game, offer answers to press.

Each returns `says`, words that are right as they stand, because every part of them was worked out from the board. A
strong model puts them in its own voice, a cheap one is not asked at all, and a pressed button needs no model.

A field under `app` is only for the app, which has a board and buttons, and one under `text` only for a chat without
them. `tools.run` keeps the one that belongs to the chat.
"""

import chess

from chess_coach import config, knowledge, lessons, level, path, play, queries, state, training
from chess_coach.coach import board as practice
from chess_coach.coach import ideas, plan, setups, walks
from chess_coach.words import numbered

WAYS = (("Walk through it together", "together"), ("Let me play the moves", "you_play"), ("Play it for me", "watch"))
WRONG = ("Mistake", "Blunder")  # labels that a move of the player's side in a lesson must not have
# What the coach can do when a position it names is not one it was given, in a sentence.
TEACH_INSTEAD = (
    "Teach an opening or a note by its name, give the moves from the start of a game, "
    "or use a FEN that a tool gave you."
)
PLAY_INSTEAD = (
    "Use game_id with ply, an endgame, a FEN that a tool gave you, or leave the position out for a whole game."
)
LEVELS = {  # what the coach says when it hears how well somebody plays
    "new": "Then we take it from the start. I will use plain words and explain each one.",
    "beginner": "Good. I will keep it simple and stay with what decides your games.",
    "club": "Good. I will explain the idea and leave out what you know.",
    "strong": "Good. I will give you the lines and keep the words short.",
    "master": "Good. You get the lines and the numbers, and few words.",
}


def _rated(rating: int, site: str | None) -> dict:
    """A rating they say they have. The one that rests on enough games of theirs stays the better measure."""
    counts, now = level.say_rating(rating, site), level.current()
    if counts:
        about = f", which is about {now.rating} on Chess.com" if level.scale_of(site) == config.LICHESS else ""
        says = f"Noted: {rating}{about}. I choose your puzzles and how strong Stockfish plays by that."
    else:
        known = queries.rating() or {}
        games = queries.rated_games(known["time_class"])
        says = (f"Noted. Your {games} rated games here say {known['value']}, though, and I go by them. "
                "Tell me if you want it harder all the same.")  # fmt: skip
    return {"now": now.name, "says": says, "app": {"level": now.as_dict()}, "summary": "Noted how you play"}


# ---------- lessons on the board ----------


def teach(args: dict, session_id: str | None) -> dict:
    """A lesson at its first step, or the ways of taking it to choose from when `how` is left out."""
    if args.get("fen") and not args.get("moves"):
        raise plan.PlanError("A position is only taken with the moves that are taught from it. Leave `fen` out here.")
    made = plan.of_boards(path.step(args["step"])) if args.get("step") else _plan(args, session_id)
    told = {"moves": _labelled(made)} if args.get("moves") and not args.get("step") else {}
    if how := args.get("how"):
        return _step(walks.start(made, how, session_id)) | told
    says = f"{_about(made)} How would you like it?"
    options = [{"label": label, "message": f"{label}.", "do": {"tool": "teach", "args": args | {"how": way}}}
               for label, way in WAYS]  # fmt: skip
    if left := walks.left_half_way(made):
        label, on = "Go on where you were", {"walk_id": left, "to": "again"}
        options.append({"label": label, "message": f"{label}.", "do": {"tool": "lesson_step", "args": on}})
    return {
        "title": made["title"], "says": says, "summary": f"Found {made['title']}",
        "app": {"choices": {"prompt": None, "options": options}},
        "text": {"then": "Ask which of these they want and call teach again with it as `how`: together (you play the "
                 "moves and stop where they should find one), you_play (they play every move) or watch."},
    } | told  # fmt: skip


def _labelled(made: dict) -> list[dict]:
    """Stockfish's label for each move of a line that the coach gave, as `show_line` has them. The moves of the
    player's side become what the lesson asks for, so none of them may be a mistake."""
    part = made["parts"][0]
    first, found = chess.Board(part["fen"]).turn, practice.labelled(part["fen"], part["moves"])
    for i, told in enumerate(found):
        mine = (first == (i % 2 == 0)) == (part["side"] == "white")
        if mine and told.get("label") in WRONG:
            raise plan.PlanError(
                f"Stockfish calls {told['move']} a {told['label'].lower()}, so a lesson cannot ask the player for it. "
                "Take the line from analyse_position, or show this one with show_line and say what is wrong with it."
            )
    return found


def _plan(args: dict, session_id: str | None) -> dict:
    named = [k for k in ("opening", "note", "moves") if args.get(k)]
    if len(named) != 1:
        raise plan.PlanError("Say what to teach in exactly one way: opening, note, or moves with a title.")
    side = args.get("side")
    if named == ["opening"]:
        return plan.of_opening(plan.find_opening(args["opening"]), side)
    if named == ["note"]:
        note = knowledge.notes().get(args["note"])
        if note is None:
            raise plan.PlanError(f"There is no note {args['note']}. Use an id from search_knowledge.")
        return plan.of_note(note, side)
    title = " ".join(str(args.get("title") or "The line").split())[:80]
    if args.get("fen"):
        practice.given_position(args["fen"], session_id, TEACH_INSTEAD)
    return plan.of_line(args.get("fen") or chess.STARTING_FEN, args["moves"], title, side)


def _about(made: dict) -> str:
    """What it is, in a sentence or two: the note's own words, or the moves and what the last one is for."""
    note = knowledge.notes().get(made["note"] or "")
    if note:
        return note.about
    first = made["parts"][0]
    me = chess.WHITE if first["side"] == "white" else chess.BLACK
    last = ideas.line(first["fen"], first["moves"], me)[-1]
    return f"{made['title']} goes {numbered(first['fen'], first['moves'])}. {last.says}"


def _step(walk: dict) -> dict:
    """A step for the coach: what to say, and the board for whoever is looking."""
    shown, choices = walk["board"], walk["choices"]
    part = next(p["name"] for p in walk["parts"] if p["id"] == walk["part"])
    moves = (shown["lead"] or shown)["moves"]
    at = chess.Board((shown["lead"] or shown)["fen"])
    for m in moves:
        at.push_uci(m["uci"])
    return {
        "walk_id": walk["id"], "title": walk["title"], "part": part, "step": f"{walk['step']} of {walk['steps']}",
        "how": walk["how"], "status": walk["status"], "says": walk["says"],
        "asks_for_a_move": shown["kind"] == "find_move", "summary": f"{walk['title']}, step {walk['step']}",
        "app": {"board": shown} | ({"choices": choices} if choices else {}),
        "text": {"board_text": training.text_board(at.fen(), walk["side"])}
        | ({"could_come_next": [o["label"] for o in choices["options"]]} if choices else {}),
    }  # fmt: skip


def lesson_step(args: dict, session_id: str | None) -> dict:
    """Somewhere else in the lesson, a try at the move it asks for, a clue, or the answer."""
    walk_id, to = args.get("walk_id") or _latest(session_id), args.get("to")
    if args.get("move"):
        return _step(walks.in_words(walk_id, args["move"]))
    if to == "clue":
        clue = walks.help(walk_id)
        return {"walk_id": walk_id, "says": clue["says"], "summary": "Gave a clue"}
    if to == "answer":
        return _step(walks.in_words(walk_id))
    return _step(walks.go(walk_id, to, args.get("part"), args.get("how")))


def _latest(session_id: str | None) -> str:
    """The lesson this conversation had last."""
    found = next((w for w in state.list_walks(walks.MOST_LISTED) if w["session_id"] == session_id), None)
    if found is None:
        raise walks.WalkError("There is no lesson on the board. Start one with teach.")
    return found["id"]


# ---------- games and puzzles ----------


def from_the_coach(args: dict, session_id: str | None) -> dict:
    """What `play_on` is asked for, once the position among it is one that the coach was given. A step of the path
    and an endgame bring their own, which need no such look."""
    if args.get("fen"):
        practice.given_position(args["fen"], session_id, PLAY_INSTEAD)
    return args


def play_on(args: dict) -> dict:
    """A game against Stockfish: a whole one, or from a position or an endgame that is set up for it."""
    place, goal, title = args.get("place") or "here", args.get("goal"), args.get("title")
    where = {k: args.get(k) for k in ("fen", "game_id", "ply", "color")}
    begins = "Play on from here."
    if not any(args.get(k) for k in ("fen", "game_id", "endgame")):
        where["fen"], title, begins = chess.STARTING_FEN, title or "A game against Stockfish", "The board is set up."
    title = title or "Play on against Stockfish"
    if kind := args.get("endgame"):
        if where["fen"] or where["game_id"]:
            raise setups.SetupError("Give an endgame or a position, not both.")
        found = setups.find(kind, goal or "win")
        title, goal, where = found.title, found.goal, {"fen": found.fen, "color": found.color}
    game = play.start(level=args.get("level"), **where)
    side = game["color"].capitalize()
    aim = {"win": f"You have {side}, and it is won. Show me how you win it.",
           "draw": f"You have {side}, and it is a draw if you hold it. Show me how.",
           "queen": f"You have {side}. Whoever first brings a pawn to the last row has won."}  # fmt: skip
    return {
        "game": game, "says": aim.get(goal or "", f"You have {side}. {begins}"), "summary": title,
        "app": {"play": {"id": game["id"], "title": title, "fen": game["start_fen"], "color": game["color"],
                         "level": game["level"], "goal": goal, "place": place,
                         "clock": {"seconds": 0} | clock if (clock := args.get("clock")) else None}},
    }  # fmt: skip


def opening_puzzles(args: dict, session_id: str | None) -> dict:
    """Puzzles from games with an opening, for the button at the end of a lesson on it."""
    opening = plan.find_opening(args["opening"])
    lesson = {"opening": {"name": opening.name}, "side": args["side"]}
    library, own, tagged = lessons.puzzles_for(lesson, state.new_id("salt"))
    found = [*own[:1], *library][: lessons.LIBRARY_PUZZLES]
    if not found:
        raise training.TrainingError(f"There are no puzzles from {opening.name} here.")
    title = f"{plan.title_of(opening)}: puzzles"
    made = state.create_set(title[:80], f"From games with {tagged or opening.name}.", found, session_id)
    return {"set": made, "says": f"Here are {made['count']} puzzles from games with it.", "summary": f'Built "{title}"'}


# ---------- the conversation ----------


# The places of the app that an answer can open: its pages, and a new game or a position to set up on the page of Play.
PAGES = ("you", "play", "games", "puzzles", "lessons", "ai", "encyclopedia", "progress")
PLACES = (*PAGES, "new_game", "game_for_two", "set_up")


# The words of the buttons of `whats_next`. Under another label they are only copied, and would stand in the talk as
# what the player said: "Start day 1" was written down as "Start this step."
COPIED = ("Start this step", "Skip this one")


def _says(option: dict) -> str:
    said = option.get("message") or option["label"]
    return option["label"] if said.rstrip(".") in COPIED else said


def offer_choices(args: dict) -> dict:
    options = [{"label": o["label"], "message": _says(o), "do": None}
               | ({"open": o["open"]} if o.get("open") else {}) for o in args["options"]]  # fmt: skip
    return {"next": "The buttons are there. Write your answer now if you have not. If you have, end here in silence.",
            "app": {"choices": {"prompt": args.get("prompt"), "options": options}}, "summary": "Asked you"}  # fmt: skip


def watch_solving(args: dict) -> dict:
    on = args["on"]
    says = "I am watching. I will only speak up when it helps." if on else "I will leave you to it."
    return {"says": says, "app": {"watch": {"on": on}}, "summary": "Watching you solve" if on else "Not watching"}


def set_level(args: dict) -> dict:
    if "rating" in args:
        return _rated(args["rating"], args.get("site"))
    said = args["level"]
    level.say(None if said == "by_rating" else said)
    now = level.current()
    says = "I will go by your rating again." if said == "by_rating" else LEVELS[now.name]
    return {"now": now.name, "says": says, "app": {"level": now.as_dict()}, "summary": "Noted how you play"}
