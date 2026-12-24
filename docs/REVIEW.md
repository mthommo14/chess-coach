# How a change is reviewed

For whoever reviews a change before it goes into `main`: a person, an agent or the [no-mistakes](https://github.com/kunchenguid/no-mistakes) gate.
A change is held against [T3 Code](https://github.com/pingdotgg/t3code), whose web chat, stores and phone app this app learned from.

## The benchmark

Clone T3 Code's main branch into a folder outside the checkout, or bring the clone up to date:

```bash
git clone --depth 1 https://github.com/pingdotgg/t3code.git
```

For each main piece of the change, find the file in T3 Code that does the comparable thing, by what it does and not by its name.
T3 Code is TypeScript; for the engine's Python the same rules on state, boundaries and copies hold.
Where [AGENTS.md](../AGENTS.md) or [DESIGN.md](DESIGN.md) disagrees with T3 Code, they win.

## What to report

Faults come first:

- a wrong result, or a wrong chess fact, move or evaluation on screen;
- a broken interaction, a race, an answer that belongs to what was open before;
- lost or mixed up data, and one person seeing another's;
- a control that the keyboard or a screen reader cannot reach, and text that cannot be read.

Then gaps against the benchmark:

- a state that the types allow and the code cannot handle;
- a request, a file, a page or a model's output that is not checked where it comes in;
- a second source of truth, or a second way of doing one thing;
- dead code, and options nobody uses;
- machinery that is worth less than it costs.

Leave out naming, wording, comments, style and wishes for more tests.
Two real findings beat twenty weak ones, and none is a fine result.

## How

- Read whole files, and the callers and callees that a change depends on.
- Read what a change removes as closely as what it adds: every way to use it, by mouse, touch, keyboard and screen reader, still has to work.
- Check what the change says of itself in comments and documents against the code.
- Prove a fault where that is cheap, and otherwise name the path that fails and say that it was only read.
- Give for each finding the file and line, who is hurt by it, the T3 Code file for a gap, and the fix.
- End with one line for each main piece: `Against T3 Code: <piece> - matches | falls short | no equivalent - <T3 Code file> - <why>`.
