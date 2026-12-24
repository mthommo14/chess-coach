---
---
# 2. Choose

Say of each passage whether it answers, and let in only those that do.
A passage that is near and does not answer does more harm than none, so an empty hand is a good result.

**Gets:** the list from step 1, what the player wrote, and the question and the answer before it.

**Does:** asks Jev, a small model that writes nothing and only says how likely a yes is.
Everything goes in one request, with one short question for each passage: does it answer?
Jev is never asked whether something about chess is true.

**Hands on:** one or two passages, the surest first, or word that nothing was found.

**You see that it worked** in `chess-coach traces <n>`: every passage stands there with how sure Jev was, and those that went in have a plus.
A right passage that Jev was not sure of, or a wrong one that it was, is the fault of this step.

**When it cannot work:** nobody waits long for Jev.
Without its answer the best passages of step 1 go in, and the coach is told that nobody chose them.

## Still in the code

- `coach.streams.ANSWERS`: the question for Jev
- `coach.streams.SURE`: how sure it must be before a passage goes in
- `coach.streams.CANDIDATES`: how many passages it looks at
- `coach.streams.WORDS`: how many words of each it reads
- `coach.streams.MOST`: how many passages go in
- `coach.jev.MODEL`: which Jev; for another one, how sure it must be has to be measured again
- `coach.jev.PATIENCE`: how many seconds it may take
- `coach.known._RULES`: the words that ask a slower model which checked answer it is
- `coach.known.COVERS`: the words that ask it whether that answer says what was asked
- `coach.known.PATIENCE`: how many seconds each of those two may take
- `coach.known.MOST`: how many checked answers one message can get
- `coach.known.LONGEST`: how many words a message may have to be taken for a plain question
