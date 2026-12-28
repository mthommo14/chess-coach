"""Somebody pastes a position whose FEN has a w where a b belongs: it is White's move, and the black king is in check.
The board takes it, and lets the rook take the king. Then all of ChessBrain stops: "ChessBrain stopped working" stands
on every page, also after "Load it again", because the board is kept and is read again each time. Only "Start fresh"
helps, and the game against Stockfish that was going on is gone with every other open board. The page "Set up a
position" refuses this position (problemOf in setup.ts: "Black is in check, so Black has to be the one to move"), and
pasteBoard in actions.ts never asks it. Two kings side by side get in the same way, and while such a board is there
Stockfish can stop on all the others too: "Stockfish did not start"."""

KIND = "lost work"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.moves("e2e4")
    player.waits(2)
    player.must_read("Against Stockfish")
    player.presses("Add a game or a position")
    player.presses("Paste a game or a position")
    player.types("4k3/8/8/8/8/8/4R3/4K3 w - - 0 1")
    player.presses("Put it on the board")
    player.waits(2)
    if player.position().startswith("4k3/8/8/8/8/8/4R3/4K3 w"):
        player.moves("e2e8")
        player.waits(2)
    for way_out in ("Cancel", "Load it again", "Start fresh"):
        if way_out in player.names():
            player.presses(way_out)
            player.waits(4)
    there = any(name.startswith("Against Stockfish") for name in player.names())
    player.must(there, "The game against Stockfish is gone after the king was taken on another board.")
