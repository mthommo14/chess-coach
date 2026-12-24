# What was tried on the coach

One row for each change to a word or a number of the coach that was measured, whether it was kept or not, so that nobody tries it twice.
`evals/loop.py` reads this file before it proposes a change, and adds a row for every change it tried.
Add a row at the end when you try one by hand.

- **Before** and **After** are the marks of the last thing that was asked, on the same questions.
- The choosing measure gives a question 1 when a passage that answers it goes in, or none when none does, and takes 0.25 off for each useless one.
- A conversation, or only its first message, is marked from 0 to 1 as [README.md](README.md) says.
- Two marks that are close may be the same: what luck alone gives stands in the last column where it was known.

| Date | Where | What was tried | Before | After | Asked | Who answered | Kept |
|---|---|---|---|---|---|---|---|
| 2026-12-24 | 2-choose.md, `does the passage answer` | "Does this passage answer the player's question?" became 'Would the player have what they asked for, if they read only `passage`?' | 0.859 | 0.837 | 46 questions of the choosing measure | typesafe/jev-1.16 | no: the answer of three questions less, and both questions without an answer left empty that were not before |
| 2026-12-24 | 2-choose.md, `does the passage answer` | "Does this passage answer the player's question?" got a sentence for yes, 'It says what they want to know, for their case', and one for no, 'It is on the same subject or shares words, and leaves open what they ask' | 0.859 | 0.799 | 46 questions of the choosing measure | typesafe/jev-1.16 | no: the answer of five questions less |
| 2026-12-24 | 2-choose.md, `does the passage answer` | "Does this passage answer the player's question?" became "Does this passage give a part of the answer to the player's question?" | 0.859 | 0.870 | 46 questions of the choosing measure | typesafe/jev-1.16 | no: one question more, and two useless passages more |
| 2026-12-24 | 2-choose.md, `does the passage answer` | "Does this passage answer the player's question?" became 'Would this note help a chess coach answer what the player just wrote?', with a sentence for yes and one for no | 0.859 | 0.891 | 46 questions of the choosing measure | typesafe/jev-1.16 | no: two questions more and two useless passages more; it could be luck, and it is longer |
| 2026-12-24 | 2-choose.md, `sure of a passage` | '0.5' became '0.6' | 0.859 | 0.859 | 46 questions of the choosing measure | typesafe/jev-1.16 | no: the answer of one question less, and one more of those without an answer left empty |
| 2026-12-24 | 2-choose.md, `passages let in` | '2' became '3' | 0.859 | 0.837 | 46 questions of the choosing measure | typesafe/jev-1.16 | no: one question more, and 14 useless passages in the place of 6 |
| 2026-12-24 | 2-choose.md, `passages let in` | '2' became '1' | 0.859 | 0.837 | 46 questions of the choosing measure | typesafe/jev-1.16 | no: the answer of two questions less |
| 2026-12-24 | playbook/rules/voice.md and 3-streams.md, together | New rules: answer this point of the talk, say the thing itself and not its name, a warm sentence first for somebody who is upset, and "build your answer from them" at the passages | 0.787 | 0.786 | 51 conversations | Claude, marked by Jev | no: the same, and luck alone is 0.022; marked by Claude 0.804 and 0.802 |
| 2026-12-24 | playbook/rules/voice.md, shorter as a whole | Fewer words for the same rules, with "give the reason with the answer" | 0.787 | 0.764 | 51 conversations | Claude, marked by Jev | no: no better, and luck alone is 0.028; the search by meaning came too late 55 times in this run, so it may be a little unfair to it |
