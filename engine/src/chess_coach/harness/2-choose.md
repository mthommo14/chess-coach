---
model: typesafe/jev-1.16     # named with its version: for another one, how sure it must be has to be measured again
patience: 1                  # seconds, twice what Jev usually takes; the slowest of 230 trials took 1.23
passages searched for: 300   # so many, because a search in one topic only finds its notes far down
passages looked at: 28       # by Jev, of those that the search found
words of a passage: 120      # that Jev reads
sure of a passage: 0.5       # how likely it must be that a passage answers, for it to go in
passages let in: 2           # at the most; a third was useless as often as not
sure of the checked answer: 0.9   # how likely it must be that a checked answer is the one, for the player to get it as it stands
no checked answer: 0.3   # when even the likeliest is below this, there is none
a plain yes: 0.5   # to what is asked about the message itself: whether it is English, and whether it is clear by itself
notes with checked answers: 15   # of the search by words, whose questions Jev goes through; the right one is in 10 for 94 of 100 questions, in 15 for 96
---
# 2. Choose

Say of each passage whether it answers, and let in only those that do.
A passage that is near and does not answer does more harm than none, so an empty hand is a good result.

**Gets:** the list from step 1, what the player wrote, and the question and the answer before it.

**Does:** asks Jev, a small model that writes nothing and only says how likely a yes is.
Everything goes in one request, with one short question for each passage: does it answer?
Jev is never asked whether something about chess is true.

A general question may have a checked answer, which the player then gets word for word.
Jev looks through the questions that have one, with two questions for each: does this answer it, and do they ask the same?
What counts is the middle of the two.
Where it is sure, that settles it, and where it is not, two calls to a slower model do.
A message that only makes sense after the one before it always goes to the slower model.

**Hands on:** one or two passages, the surest first, or word that nothing was found.

**You see that it worked** in `chess-coach traces <n>`: every passage stands there with how sure Jev was, and those that went in have a plus.
A right passage that Jev was not sure of, or a wrong one that it was, is the fault of this step.

**When it cannot work:** nobody waits long for Jev.
Without its answer the best passages of step 1 go in, and the coach is told that nobody chose them.
Which checked answer it is, the slower model then says.

**Where the numbers for passages come from:** 46 questions with 28 passages each, marked before Jev saw them.
Of the 41 questions that have an answer, the two best passages were right for 38, and 6 of the 76 that went in were useless.
The two best of the search alone were right for 33, and 31 of 92 were useless.
Other wordings and a second question gained nothing.

## Words: does the passage answer

Asked of every passage. The passage goes with it, with its title.

```
Does this passage answer the player's question?
```

## Words: does the checked answer fit

Asked of every checked answer. `answer` and `answers_the_question` go with it.

```
Does `answer` answer what the player wrote?
```

## Words: is it the known question

Asked of the same ones. `known_question` goes with it.

```
Is the player asking what `known_question` asks?
```

## Words: is it English

The checked answers are in English. Somebody who writes in another language gets the coach's own words.

```
Is `player_wrote` written in English?
```

## Words: is it clear by itself

Asked when something was said before.

```
Can `player_wrote` be understood by itself, by somebody who has not read `player_wrote_before` and `coach_said`?
```

## Still in the code

- `coach.known._RULES`: the words that ask a slower model which checked answer it is
- `coach.known.COVERS`: the words that ask it whether that answer says what was asked
- `coach.known.PATIENCE`: how many seconds each of those two may take
- `coach.known.MOST`: how many checked answers one message can get
- `coach.known.LONGEST`: how many words a message may have to be taken for a plain question
