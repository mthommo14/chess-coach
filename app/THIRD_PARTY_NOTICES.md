# Third-party notices

ChessBrain is an independent project.
It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. or any other project named below.

## T3 Code

The chat screen's design and behaviour were adapted from the mobile app in T3 Code (`apps/mobile` in `https://github.com/pingdotgg/t3code`), which is MIT licensed.
No source files were copied whole.
The colour tokens, type scale, spacing, radii, animation timings and interaction behaviour of the thread feed, work log, composer, floating working control, cards and basic UI components were re-implemented for Expo Go, as listed in `app/docs/t3-port-notes.md`.
The workspace's layout was adapted from T3 Code's web and mobile apps (`apps/web` and `apps/mobile`): the side panel's widths and drag rule, the pane divider and the segmented control, also listed in `app/docs/t3-port-notes.md`.
The web workspace follows its web app in the sizes and radii of controls, the neutral greys and the timing of menus and tips, written anew as plain CSS.
No T3 names, logos, wordmarks or icons are used, in line with T3 Code's `TRADEMARK.md`.

Licence text:

```
MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Chess pieces: Colin M.L. Burnett (Cburnett)

The phone app's pieces are the standard SVG set by Colin M.L. Burnett (Wikimedia Commons user Cburnett), from `https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces`.
The original files are kept unchanged in `app/assets/pieces/cburnett/` (`Chess_klt45.svg` and the other eleven), and `app/dev/build-pieces.mjs` converts them into `app/src/features/board/pieceSvgs.ts`, turning inline styles into attributes and changing nothing else.

The “Classic” set in the browser, and the little pieces that stand in for letters in a written move, are drawn from the same shapes with thinner lines and other colours.
`app/dev/build-pieces.mjs` draws them into `app/src/features/desktop/board/pieceArt.ts`.

The licence was checked at the source on 2026-12-20.
Every one of the twelve file pages carries the licence template `{{self|GFDL|migration=relicense|BSD|GPL}}`: the author offers the files under the GFDL, the BSD licence, or the GPL, at the user's choice.
Wikimedia Commons' `BSD` template defaults to the 3-clause BSD licence.
ChessBrain uses the files under that BSD option.

Licence text:

```
Copyright (c) 2006, Colin M.L. Burnett
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Chess pieces: Celtic, Fantasy and Spatial

These three sets were drawn by Maurizio Monge and are used under the MIT licence.
They are unchanged from Lichess's repository (`https://github.com/lichess-org/lila`, commit `63d3e5025b18497003f2590959d7f00e48ebbd89`, `public/piece/`), where `COPYING.md` names their author and licence.
They are in `app/public/pieces/`, each with the full licence beside it.

## Chess pieces: Chessnut

This set was drawn by Alexis Luengas and is used under the Apache License 2.0.
It is unchanged from the same commit of Lichess's repository.
It is in `app/public/pieces/chessnut/` with the full licence beside it.

## Stockfish

Stockfish, copyright T. Romstad, M. Costalba, J. Kiiski, G. Linscott and other contributors, is licensed under the GNU General Public License, version 3.
The browser runs it as a program of its own, in a worker, and talks to it only in the text protocol that chess programs share.
It is the single-threaded lite build of Stockfish 19 in the npm package `stockfish` 19.0.1, copyright 2026 Chess.com, LLC, by Nathan Rugg, unchanged.
Its net is by Chris Bao (sscg13).
Its source is at `https://github.com/nmrugg/stockfish.js` under the tag of that version, and Stockfish's own at `https://github.com/official-stockfish/Stockfish`.
It is in `app/public/engine/19.0.1/` with the full licence, `COPYING.txt`, beside it.

## Packages in the web app's script

The script that a browser loads has these packages from npm in it, unchanged but for being made smaller by the build.

| Package | Copyright | Licence |
|---|---|---|
| React, react-dom and scheduler (`https://github.com/facebook/react`) | Meta Platforms, Inc. and affiliates | MIT |
| marked (`https://github.com/markedjs/marked`) | 2018+, MarkedJS; 2011-2018, Christopher Jeffrey | MIT |
| Babel's helpers, `@babel/runtime` (`https://github.com/babel/babel`) | 2014-present Sebastian McKenzie and other contributors | MIT |
| Expo's and React Native's start of a script (`https://github.com/expo/expo`, `https://github.com/facebook/react-native`) | 2015-present 650 Industries, Inc. (aka Expo); Meta Platforms, Inc. and affiliates | MIT |
| chess.js (`https://github.com/jhlywa/chess.js`) | 2025, Jeff Hlywa | BSD-2-Clause |

The MIT licence, for each of the packages above that is under it:

```
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The licence of chess.js:

```
Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
```

marked goes back to Markdown by John Gruber, whose licence it passes on:

```
Copyright © 2004, John Gruber
http://daringfireball.net/
All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright notice, this
  list of conditions and the following disclaimer in the documentation and/or
  other materials provided with the distribution.
* Neither the name “Markdown” nor the names of its contributors may be used to
  endorse or promote products derived from this software without specific prior
  written permission.

This software is provided by the copyright holders and contributors “as is” and
any express or implied warranties, including, but not limited to, the implied
warranties of merchantability and fitness for a particular purpose are
disclaimed. In no event shall the copyright owner or contributors be liable for
any direct, indirect, incidental, special, exemplary, or consequential damages
(including, but not limited to, procurement of substitute goods or services;
loss of use, data, or profits; or business interruption) however caused and on
any theory of liability, whether in contract, strict liability, or tort
(including negligence or otherwise) arising in any way out of the use of this
software, even if advised of the possibility of such damage.
```

## Commissioner

The web app's typeface is Commissioner, copyright 2019 The Commissioner Project Authors (https://github.com/kosbarts/Commissioner), licensed under the SIL Open Font License, Version 1.1.
The two files are parts of it, changed by `app/dev/build-font.py`: one has the letters of western Europe and the other those of the rest of Europe and of Vietnamese, both with only the weights and shapes the app uses, compressed to WOFF2.
They are in `app/public/fonts/` with the full licence, `commissioner-OFL.txt`.

## Lucide

The web app's icons are paths from Lucide (https://lucide.dev), copied into `app/src/features/desktop/icons.ts`.

Licence text:

```
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

The icons that come from Feather are under the MIT licence:

```
The MIT License (MIT)

Copyright (c) 2013-2022 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
