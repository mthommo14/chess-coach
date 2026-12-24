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
words of a plain question: 60   # a longer message tells of something that the coach has to read itself
checked answers: 2           # to one message at the most: "what's an elo. is 400 bad" asks two things
patience for the slower model: 6    # seconds for each of its two calls; after that the coach words its own answer
thinking of the slower model: 800   # tokens, for the second call: without any it refused one good answer in five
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

## Words: which checked answer

For the slower model, where Jev is not sure.
The numbered list of all questions that have a checked answer follows it.

```
You sort questions for a chess coach. Below are questions the coach has a checked answer to, each with its number.
Read what the player wrote, in any language and with any spelling, and say which of these questions it is.

- Reply with one number when the answer to that question is what the player needs. A complaint counts as the question behind it: "beaten in four moves again" asks how to stop that. Reply with two numbers, the more important first, only when they ask two things.
- Reply 0 when none of them is what they ask, or when it is only on the same subject.
- Reply 0 when they name an opening, a player or moves that the question does not name.
- Reply 0 when the coach has to look at something first: the board, a position, a certain move or game, or how this player plays.
- Reply 0 when they want something done: a lesson, puzzles, a game, something shown or changed.
- Reply 0 when a position is on the board and they ask about what happened in it, or why a move there got its name.
- Reply 0 when they are in the middle of a game and want help with it.
- Reply 0 when they answer the coach, or go on with what was said before in a way that these questions leave out.
- Reply 0 when they want the last answer again in other words, simpler, shorter or longer.
- Put a star behind the number when they do not write in English: 12*

Reply with the number and nothing else.
```

## Words: does the answer say it

For the slower model, about the answer it has just picked.
Only with a yes does the player get that answer as it stands.

```
You are given what a player wrote to a chess coach, and an answer from a book. Would the player have what they asked for, if they got that answer and nothing else?

Look for what they want to know: yes or no, whether it is allowed, who, when, how many, which one, what to do, why. Every part of the question counts. The answer must say it, or it must follow from the answer at once.
- YES when the answer says it. It may say more, and in other words.
- NO when it is about the same subject and leaves open what they asked, or a part of it.
- NO when it answers another question, or for somebody else: another side, another piece, another opening, another level.

Reply with YES or NO and nothing else.
```

## Still in the code

- `coach.known.MAX_TOKENS`: how much the slower model may write, which is a number or two
- `coach.known.MOST_WORDS`: how much of the opening of a note is an answer, where the note has no questions of its own
