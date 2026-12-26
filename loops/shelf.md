+++
goal = "The library that the coach reads from answers more of what people ask, with entries that are proven and mislead nobody."
may = [
  "engine/src/chess_coach/knowledge/**",
  "engine/src/chess_coach/shelf/**",
  "engine/tests/test_knowledge.py",
  "engine/tests/test_note_facts.py",
  "engine/tests/test_known.py",
  "engine/tests/test_encyclopedia.py",
  "engine/tests/test_shelf_*.py",
  "engine/tests/data/questions.tsv",
]
measure = "shelf"
words_free = true
+++

# Loop: the shelf

The coach is a library assistant: somebody asks for a book, and it hands over the right page.
This loop looks after the books.

## What one entry is, and what "1,500" means

One entry is what somebody can look up and read by itself:

- a **note**, one idea in `knowledge/<topic>/<note>.md`, with its boards;
- a **question with its checked answer** under `## Asked` in a note, because the coach gives it word for word;
- a **passage** chosen from an old book or from Wikipedia, in `shelf/chosen.json`.

On 26 December 2026 there were 394 notes, 726 answers and 231 passages: 1,351 entries.
An entry **counts** when nothing in it is wrong, what a board cannot show is proven, it says what no other entry says, and somebody would ask for it.
**960 of the 1,351 counted.**
The goal is 1,500 that count, so 540 more.
278 of the 391 that do not count only lack a proof, so half of the way is to prove what is there, and not to write more.

## What better means

| Number | What it is |
|---|---|
| questions answered, open | Of 517 questions that people ask, the share with an entry among the first five of the search that answers it |
| questions answered, held out | The same for 230 more that no round ever sees |
| entries that count | As above |
| answers, less a tenth for each trap | Over all 1,187 questions: 1 when an answer is among the first five, less 0.1 for each entry there that looks like the answer and is not. In research such an entry costs a small model 7 to 14 answers in 100, even with the right one beside it |
| questions harmed | Questions that had an answer, and lost it or found something new beside it that only looks like one. Those that a new entry answers do not count as harmed |
| known passages among the first 5, 20 and 40 | Of the 440 questions of `engine/evals/finding.jsonl`, how many find the passage that a person said is right |

The first four are goals, and one of them has to get better.
None may get worse, and at most 11 questions may be harmed, which is one in a hundred.
A good batch of notes harms a few as well, because the words of new notes come up elsewhere: round 0 did it to 11 and gave 21 others an answer.

## How it is measured

`measures/shelf.py` looks at both checkouts, each with its own code, and asks no paid model.

- Code proves the boards with the rules, Stockfish or a tablebase, and the facts in `knowledge/facts.jsonl` by reading the page again and finding the words there.
- Code finds doubles, and 12 words in a row that a note has from the page that proves it.
- Claude, on this computer's login, says of every entry whether it is true, proven, asked for and no double, and of every entry that the search finds whether it answers the question. It does not know what is new.
- Each mark is kept in `.scratch_loops/state/shelf/marks.jsonl` by the words it is about, and never asked for twice.

**What it leaves out.** The search goes by words only, because the numbers for the meaning cost money.
In the app the meaning helps as well, and Jev then picks one or two passages out of the first 28, or none.
So the real coach finds a little more than this says, and a trap here is a chance to be wrong and not yet a wrong answer.
What the coach says in the end is measured by the loop `coach`.

The questions are titles from Chess Stack Exchange with 3,000 views and more, reworded the way people type, with the views each had, and the tags of the Lichess puzzles and the openings in the app.
The held-out part is packed in `measures/shelf_held_out.txt`: do not open it.
Marks and questions belong to the judge, so a round does not change them.
A person adds questions, best from what players ask the coach without getting an answer.

## One round

1. `python -m loops.measures.shelf gaps <your checkout>`, from the checkout of the branch `loops`, says what is asked without an answer, by views, what does not count and why, and which entries are traps. It writes a file and says where.
2. Take **one gap**: 8 to 15 notes on it, or 20 to 40 facts for notes that lack a proof, or the mends of one folder. Look first whether an entry already says it: then mend that one, or give it the words that people use.
3. Read the sources before you write. For a rule that is the text of the rule, for a person or a date a page that says it.
4. Write each note the way its folder does: one idea, short sentences, in your own words, nothing that you cannot prove. Two to four questions under `## Asked`, each with an answer that stands alone, 60 words at most.
5. **Boards wherever the idea can be seen.** People learn here by looking and moving, not by reading. A tactic, a mate, an ending or an opening always has one, with moves to find, `themes` for its puzzles, and `## Practise`.
6. Write a line in `knowledge/facts.jsonl` for each statement that no board shows: a rule of a federation or a site, a date, a name, a number. A source is a public page that a program can read, with 3 to 60 words copied exactly.
7. `chess-coach knowledge <the beginning of the id>` proves the boards. Then the tests of the engine. They hold questions that the list of the measure does not have: in round 0 "I can't use a mouse" found the new note on mouse slips, and not the page about the keys.
8. `python -m loops.measures.shelf try <your checkout>` compares it with the branch `loops`, without the held-out part, in two to four minutes. It says by name what is answered now, what is harmed and which new entries do not count, and why. Mend what it is right about: a wrong statement first, then words that call an entry up for questions it does not answer.
9. Open two of the notes in the app and look at them.

## What to try, the most promising first

`ideas/shelf.jsonl` has these with their numbers.

1. Prove what is there: 278 entries only lack a proof, most of them on people, tournaments, computers and famous games.
2. Mend the 68 entries that are not quite true. Each is named with the words that are wrong.
3. The puzzle themes without a note: kingside attack, advanced pawn, exposed king, defensive move, quiet move and five mates. They are boards to play, and the puzzles are there.
4. Openings by wish and not by name: something aggressive, something for one-minute games, the same set-up with both colours.
5. The odd rules: check with a pawn, castling and why, fair games between unequal friends.
6. Curiosities, history and people: 54 questions with 793,000 views, and 2 of them answered.
7. Traps: entries that come up for ten questions and answer none of them, because of their keywords.
8. Entries that nobody asks for: take them away.

## Out of bounds

- **No fact from memory.** Neither yours nor a model's. Without a proof it does not go in.
- **No text of others.** Notes are your own words. Only public domain and CC BY-SA texts go on the shelf as passages, through `sources.json`. The repository is public and AGPL.
- **Do not write for the list.** A question on it stands for many like it. Copying its words into a note or its keywords lifts the open number and not the held-out one, and the look at the end takes it for what it is.
- **No padding.** An answer cut in three is one entry, and Claude says so.
- **No new topic folder without a person.** The topics stand in `knowledge.py`, and the app shows them in that order.
- `finding.jsonl`, the bank, the marks and the measures belong to the judge.
- Nothing about a real player who is not a public person, and nothing from anybody's own games.
