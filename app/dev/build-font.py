"""Makes the two files of the web app's typeface from Google's: public/fonts/commissioner.woff2 for western Europe, and
commissioner-ext.woff2 for the letters of everybody else, which a browser fetches when a name needs one.

    python dev/build-font.py "Commissioner[FLAR,VOLM,slnt,wght].ttf"

Needs fonttools and brotli. The font is https://github.com/google/fonts/tree/main/ofl/commissioner, from commit 7fbf3f7 of
https://github.com/googlefonts/Commissioner. It also prints what the stand-in in styles/tokens.css has to say, so that a
page takes the same room before the font is there.
"""
import sys
from io import BytesIO
from pathlib import Path

from fontTools.subset import Options, Subsetter, parse_unicodes
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONTS = Path(__file__).parent.parent / "public" / "fonts"
# Only what styles/tokens.css asks for: its weights, and a cut from none to that of the titles.
AXES = {"wght": (400, 430, 750), "FLAR": (0, 0, 100), "VOLM": (0, 0, 25), "slnt": 0}
FEATURES = ["kern", "mark", "mkmk", "ccmp", "locl", "lnum", "pnum", "tnum", "case", "liga"]
# The same ranges stand in tokens.css.
WEST = "0020-007E,00A0-00FF,0131,0152-0153,02BB-02BC,02C6,02DA,02DC,2010-2015,2018-201E,2020-2022,2026,2030,2032-2033,2039-203A,2044,20AC,2122,2190-2193,2212,2215,2248,2260,2264-2265,FEFF,FFFD"
OTHERS = "0100-0130,0132-0151,0154-02BA,02BD-02C5,02C7-02CC,02CE-02D9,02DB,02DD-02FF,0300-036F,0370-03FF,0400-045F,0490-0493,049A-049B,04A2-04A3,04AE-04B1,04BA-04BB,04D8-04D9,04E8-04E9,1E00-1EFF,20A0-20AB,20AD-20C0,2113,2116"


def narrowed(path: str) -> TTFont:
    """The font with those axes alone, read again, because the subsetter wants every letter to have its variations."""
    kept = BytesIO()
    instantiateVariableFont(TTFont(path), AXES).save(kept)
    return TTFont(kept)


def write(font: TTFont, unicodes: str, name: str) -> None:
    options = Options()
    options.flavor = "woff2"
    options.layout_features = FEATURES
    options.hinting = False
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14, 25]
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=parse_unicodes(unicodes))
    subsetter.subset(font)
    font.flavor = "woff2"
    font.save(FONTS / name)
    print(name, (FONTS / name).stat().st_size, "bytes,", len(font.getBestCmap()), "letters")


def stand_in(path: str, other: str) -> None:
    """How a font that every computer has takes the room of this one."""
    words = "Your knight on g5 looks at f7, and only the king guards it. White was two pawns up. Then came 20.Ne2, and the game turned round."
    ours = instantiateVariableFont(TTFont(path), {"wght": 430, "FLAR": 0, "VOLM": 0, "slnt": 0})
    theirs = TTFont(other)

    def width(font: TTFont) -> float:
        letters, widths = font.getBestCmap(), font["hmtx"]
        return sum(widths[letters[ord(letter)]][0] for letter in words) / font["head"].unitsPerEm

    size = width(ours) / width(theirs)
    metrics, em = ours["hhea"], ours["head"].unitsPerEm
    print(f"size-adjust: {size:.2%}; ascent-override: {metrics.ascent / em / size:.2%}; descent-override: {-metrics.descent / em / size:.2%}; line-gap-override: {metrics.lineGap / em / size:.2%};")


if __name__ == "__main__":
    source = sys.argv[1]
    for unicodes, name in ((WEST, "commissioner.woff2"), (OTHERS, "commissioner-ext.woff2")):
        write(narrowed(source), unicodes, name)
    if len(sys.argv) > 2:
        stand_in(source, sys.argv[2])
