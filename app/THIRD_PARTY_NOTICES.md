# Third-party notices

Chess Coach is an independent project.
It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. or any other project named below.

## T3 Code

The chat screen's design and behaviour were adapted from the mobile app in T3 Code (`apps/mobile` in `https://github.com/pingdotgg/t3code`), which is MIT licensed.
No source files were copied whole.
The colour tokens, type scale, spacing, radii, animation timings and interaction behaviour of the thread feed, work log, composer, floating working control, cards and basic UI components were re-implemented for Expo Go, as listed in `app/docs/t3-port-notes.md`.
The workspace's layout was adapted from T3 Code's web and mobile apps (`apps/web` and `apps/mobile`): the side panel's widths and drag rule, the pane divider and the segmented control, also listed in `app/docs/t3-port-notes.md`.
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

The phone's pieces, and the “Classic” set on the desktop, are the standard SVG set by Colin M.L. Burnett (Wikimedia Commons user Cburnett), from `https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces`.
The original files are kept unchanged in `app/assets/pieces/cburnett/` (`Chess_klt45.svg` and the other eleven), and `app/dev/build-pieces.mjs` converts them into `app/src/features/board/pieceSvgs.ts`, turning inline styles into attributes and changing nothing else.

The licence was checked at the source on 2026-12-20.
Every one of the twelve file pages carries the licence template `{{self|GFDL|migration=relicense|BSD|GPL}}`: the author offers the files under the GFDL, the BSD licence, or the GPL, at the user's choice.
Wikimedia Commons' `BSD` template defaults to the 3-clause BSD licence.
Chess Coach uses the files under that BSD option.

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

## Source Sans 3 and Source Serif 4

The desktop web app uses two typefaces, each licensed under the SIL Open Font License, Version 1.1.

- Source Sans 3, copyright 2010-2020 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'.
- Source Serif 4, copyright 2014 The Source Serif 4 Project Authors (https://github.com/adobe-fonts/source-serif).

The font files are the originals, compressed to WOFF2 and changed in no other way.
They are in `public/fonts/` with the full licence of each.
