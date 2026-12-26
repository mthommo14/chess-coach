+++
goal = "The code and its tests get smaller, simpler and quicker, and nothing that a player sees changes"
may = ["app/**", "engine/src/**", "engine/tests/**", "!app/package.json", "!app/package-lock.json", "!app/tsconfig.json", "!app/eslint.config.js", "!app/metro.config.js", "!app/jest.*", "!app/public/**", "!engine/src/chess_coach/harness/**", "!engine/src/chess_coach/knowledge/**"]
measure = "tidy"
most_lines = 400
gone = 0.2
fewer_tests = true
+++

Every other loop adds.
This one takes away: a test that checks what another one checks, a copy, a name nobody uses, a function that nobody can read to its end, a test that takes seconds for what takes a moment.

There are about 2,900 tests of the engine and 2,465 of the app, and more words of tests in the app than of the engine's whole code.
Fewer is only better when they still find what they found.

## What is counted

| Goal | It counts from |
|---|---|
| Tests, a case of `parametrize` or `test.each` each | 5 fewer |
| Words, twice where they are a copy or too many in one function | 300 fewer |
| Names that nobody uses, and `export` on what only its own file uses | 5 fewer |
| Tests that fail in one order or another | 1 fewer |
| Seconds that all tests use of the processor | 5% fewer |

A word is a name, a number, a sign or a text.
Comments and line breaks are none, so taking a comment out gains nothing, and neither does writing two lines as one.
A function is big from 350 words on, and what is beyond counts twice.
A copy is 45 words in a row that are there before.

## What must not get worse

- Every line that a test ran still runs in a test.
- 60 small faults are planted: half of them in what your tests name, the others in what they reached, most where few other tests are left. A comparison is turned round, a number is off by one, a branch, an answer, a step or a text is left out, a pattern lets more through. What the tests found before they find now.
- A table of cases still asks for each kind of answer it asked for. When every case that had to be a no is gone, nobody sees that everything became a yes.
- When you change code: the faults in the new lines are found as often as those in the old ones, about 270 answers of the engine and of the coach's tools are the same to the letter, and 17 pages look the same, wide and light and as a phone in the dark.
- No rule of the linters or the types is switched off, and no test holds more than 12 checks because others went into it.
- Tests that are skipped on this computer, such as those that need Postgres, stay: nobody here can see what they hold.

## How to go about it

1. Find out what each test holds before you take one away. `python -m loops.measures.tidy_runs <your checkout> engine` (or `app`) writes down which tests run the same lines, which are slow and which fail in another order, and says where.
2. Tests that run the same lines are not yet the same test: five words that mean "yes" run one line, and each can break by itself. Keep the cases that differ in what they ask of the code, and let go of those that only differ in their numbers.
3. Read the code that they check. What a type already holds, or what the test of the function below holds, needs no test above it.
4. For a table of cases of the engine, `python -m loops.measures.tidy_spare <your checkout> <how the names of the cases begin> 40` plants 40 faults and says which cases find one that no other finds. It takes about ten minutes. A case that has to be a no seldom finds any, so read those yourself.
5. Take away in one place. A round that thins out one file of tests with care is worth more than one that takes a little everywhere.
6. Code goes the same way as it came: look for who uses it, in texts too, because the API, the coach's tools and the styles are named there. `docs/api.md` is a promise: what it names stays.
7. Try the measure by yourself before you ask for the judge: `python -m loops.measures.tidy <the checkout of loops> <yours> <your work folder>`. It writes `tidy/told.md` there, with each line that lost its test and each fault that is missed.

## Out of bounds

- Merging tests into one long one, taking checks out of a test that stays, or loosening what one asks for.
- Tests that say why a fault may not come back, unless another one holds the same.
- Renaming, moving and rewriting for taste. If no number moves, it was not worth a round.
- What a player sees, the words of the coach, the notes, the settings of the tools and the packages.

## What the measure does not see

- What the phone app looks like, and what happens on a page after more than a few presses.
- Tests with a real Postgres.
- Tests that only wait. The clock says nothing on a computer that other agents use too, so work is timed and waiting is not.
- Whether the code is easier to read. Say in the commit what became simpler, for the one who looks at it.
