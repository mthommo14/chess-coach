# The worker of the hosted copy

The hosted copy does not fetch anybody's games or analyse them itself.
A computer of the owner's does that for everyone who opens an account, with `chess-coach worker`.
The owner's own games are not its business: those still go to the site with `chess-coach publish`, from `engine/data/`.

## Start it, stop it, look at it

It needs what the engine needs (`uv sync` and `npm ci` in `engine/`), and these settings, from the environment or from the same settings file as `publish`: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_HOST`, `SUPABASE_DB_PASSWORD`, and `CHESS_COACH_BUCKET` if the site has it.

On Windows, in PowerShell:

```powershell
scripts\worker-start.ps1         # start it now, and whenever you sign in to Windows
scripts\worker-stop.ps1          # stop it until then
scripts\worker-stop.ps1 -Remove  # stop it for good
```

The first one makes a scheduled task called "ChessBrain worker", for you alone and without administrator rights.
The task starts the worker again a minute after it ended with an error.
After a new version of the program, stop it and start it again.

Anywhere else, or to watch it, run `chess-coach worker` from `engine/` in the way that the [README](../README.md#put-a-private-copy-online) runs `publish`.
Ctrl+C stops it, and so does `chess-coach worker --stop` from another window.

When it is told to stop, it gives back the job it was at.
What Stockfish had found by then is kept, and the job goes on from there.

- `engine/data-site/worker.log` says which jobs it took and how long they were, with the ids of the players and nothing else of them.
- `engine/data-site/players/<id>/work.log` has what the work on one player printed, and what went wrong with it.
- The tables `work`, `shelves` and `workers` in the schema `chess_coach` have the line itself, which version of each player's games is out, and when each worker was last heard of.
- `chess-coach accounts list` ends with when any worker was last heard of: "The computer that reads games was last heard of 3 minutes ago.", or that it never was.
  The [README](../README.md#open-it-to-others) says how to run it.

While no worker has been heard of for two minutes, the site tells people that their games wait (`asleep` in [api.md](api.md#job)).
Nothing is lost then.

## What it does

It takes one job at a time, so at most one set of Stockfish processes runs, however many people wait.

| Job | When | What |
|---|---|---|
| `first` | Somebody links an account | Their games from the day they chose, and the newest 40 analysed, in parts of 1, 3, 10, 10 and 16 |
| `game` | Somebody asks for a game | That game |
| `refresh` | Somebody opens the site after an hour or more, or asks for older games; and between 2 and 6 at night, where they live, for everyone who was there in the last 14 days | The new games, and an analysis of the newest 3 of the kind that counts for them. While fewer than 20 of that kind are analysed, the newest of the others follow, 10 in a turn, until 20 are |
| `labels` | After each of the three above, and after everybody's other work | The labels of the moves, such as Miss and Great: of the game that was asked for, or of every analysed game that has none, 5 in a turn |
| `remove` | Somebody unlinks their account or deletes it | Deletes their folder here and what they have in the bucket, and, when the account is gone, the tables they had |

- Everybody's first game comes before anybody's second part, and before the further turns of a `refresh`.
  A later part, or the work of the night, is stopped when somebody waits for a first game or for a game they asked for, and goes on afterwards.
  `labels` is stopped for any other job.
- After each part it uploads that player's files, to a folder in the bucket that only they have, and the site shows them at the next request.
- It holds a job for a minute at a time.
  When the computer is switched off in the middle, the next worker takes the same part again.
- A part that fails is tried three times, a minute and then five minutes apart.
- It works only for players of accounts, and not for one whose account was stopped or is being deleted.
- About once an hour, between two jobs, it clears away whatever is still there of people who have no account any more.
  That is only needed when something was cut short, such as the storage being away while an account was deleted.
- It never asks Claude or OpenRouter.
  The patterns in a player's mistakes get their fixed titles.
- While it works it takes all but one of the processor's cores, as a refresh of your own games does.
  For `labels` it takes two, and up to 850 MB of memory for each of them.

## Its folder

It is `engine/data-site/`, or what `CHESS_COACH_DATA_DIR` says.
The worker refuses `engine/data/` and any other folder with a player's own games in it.
Everything about one player is in `players/<id>/`.
The opening book is there too, and is fetched when it is first needed.

The folder may be deleted while the worker is stopped.
It fetches a player's tables and rating back from the bucket when it next has a job of theirs, and the games from the site they play on.
What is lost is what Stockfish had found in a part that was not finished, and `depths.sqlite`, the searches behind the labels of moves.
The labels themselves come back with the tables, and those searches are made again only for a game that is labelled anew.
Of a player with more than 5,000 games since their day only the newest 5,000 are fetched again, so older ones that had gathered since leave the site.

The empty file `whole` beside the games as the site sent them, in `raw/<name>/games/`, says that the last fetch came to its end and that the table of games was made from it.
It is taken away before every fetch.
While it is missing, a `first` or a `refresh` fetches the games again before it makes the table anew.
So a fetch that was cut short, also one into an empty folder, takes no game off the site.
Only a whole one into an empty folder can, and only those beyond the newest 5,000.

The file `shelf.version` beside a player's tables says which of the published versions they go back to.
Before each job the worker compares it with the version that is out (`shelves`).
When they are the same, it carries on with what is here, also with what was found in a part that was cut short.
When the site has another one, or the file is missing, what is here of that player makes way for what the site has, and their games are fetched again as in an empty folder.

## Another computer

Set up the engine there with the same settings, stop the worker here, and start one there.
Two can also run at the same time, each with a folder of its own: no job is given to both, and no two work on one player at once.
A folder that is older than what the other computer has published does no harm, also when you come back to the first computer after months: each player's tables are brought up to date before their next job.
