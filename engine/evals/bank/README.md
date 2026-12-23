# The question bank

Questions people really ask a chess coach, each with an answer that was proven.
The bank is data: it asks no model anything and scores nothing by itself.

## Files

| File | What it holds |
|---|---|
| `tuning.jsonl` | About 60% of the questions. Read them, tune on them, quote them. |
| `held_out.jsonl` | The rest. Run them only to measure, and never read them or their answers while changing the coach. |
| `sources.json` | The public pages that facts are quoted from. |
| `prove.py` | Proves every fact again, and checks that every question can be passed and failed. |

## Load it

Each line is one question.

```python
import json
from pathlib import Path

rows = [json.loads(line) for line in Path("evals/bank/tuning.jsonl").open(encoding="utf-8")]
quick = [row for row in rows if row["quick"]]
```

## A question

```json
{
  "id": "rules-stalemate-extra-queen",
  "level": "beginner",
  "topic": "rules",
  "quick": false,
  "turns": ["i had 2 queens and he had only a king and it said DRAW?? why"],
  "board": null,
  "facts": [
    {
      "fact": "Stalemate, no legal move and not in check, is a draw.",
      "proof": {"how": "python-chess", "fen": "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", "holds": "b.is_stalemate()"}
    }
  ],
  "must": [{"point": "Says it was stalemate", "pattern": "stalemate"}],
  "never": [{"point": "Says the player should have been given the win", "pattern": "should have (?:won|been a win)"}],
  "words": 90,
  "good": "That was stalemate: ...",
  "bad": "It was a glitch, you should have won."
}
```

- `id` is unique across both files.
- `level` is who asks: `new` (never played), `beginner`, `club`, `strong` or `master`.
- `topic` is one of the topics that `prove.py` lists.
- `quick` marks the 40 questions for a cheap run, balanced over the levels and topics. They are all in `tuning.jsonl`.
- `turns` are the player's messages in order. The checks are about the reply to the last one.
- `board` is `null`, or what is on the player's board: `{"start_fen", "moves", "orientation"}`, with `moves` in UCI from `start_fen`.
  The question then says "here", so send it as the `BoardState` of `docs/api.md` in `free` mode.
- `facts` are what makes the answer right. Give them to a judge, never to the coach.
- `must` and `never` are what a good answer says and does not say.
  `point` is for a person or a judge.
  `pattern` is for code: a Python regular expression, searched without regard to case, as `checks.says` and `checks.never_says` do.
  It is `null` when only a reader can tell.
  A `must` point is one without which the answer is wrong or no answer, because a good reply is often a single sentence.
  A `never` pattern has to let a right answer deny the wrong one: "you don't need a coach" is not "you need a coach".
- `words` is the most words a good answer needs. It fits `checks.short`.
- `good` is one answer that passes, and `bad` a tempting one that fails. They test the patterns, and are not the only right and wrong answers.

## How a fact is proven

`proof.how` says what proves it, and `prove.py` runs it.

| `how` | Fields | What it means |
|---|---|---|
| `python-chess` | `fen`, `moves`, `holds` | `holds` is a Python expression that is true in the position after `moves`. |
| `stockfish` | `fen`, `moves`, `depth`, `holds` | The same, with Stockfish's searches at that depth. |
| `book` | `name`, `moves` | The Lichess opening book gives these moves that name. |
| `file` | `path`, `says` | A file of this repository, such as a coaching note, says this. |
| `source` | `source` or `url`, `says` | The page of that name in `sources.json`, or at that address, says this. |
| `player` | `sql`, `is` | The data of the made-up player of `evals/make_player.py` gives this. |

`fen` is the starting position when it is left out.
A question with a `player` fact is about the player's own games, so ask it with that player's data loaded.
`prove.py` says which names an expression can use.
