// Reads the files of the app with TypeScript's own parser, and says what stands in them, for `tidy_code.py`:
//
//   node tidy_app.js < {"folder", "files", "crowded"}
const fs = require('node:fs');
const path = require('node:path');

const TURNED = { '<': '>=', '<=': '>', '>': '<=', '>=': '<', '===': '!==', '!==': '===', '==': '!=', '!=': '==' };
const ONE_OF = /(?<!\\)\|\w[\w' ?*+.\\-]*(?=[|)])/g; // as in tidy_code.py
const UNTOUCHED = /kill|rmSync|unlink|spawn|execFile|child_process|writeFile/;

function read({ folder, files, crowded }) {
  const ts = require(require.resolve('typescript', { paths: [path.join(folder, 'app')] }));
  const K = ts.SyntaxKind;
  const out = {};
  for (const name of files) {
    const text = fs.readFileSync(path.join(folder, name), 'utf8').replaceAll('\r\n', '\n');
    const tree = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, /x$/.test(name) ? ts.ScriptKind.TSX : undefined);
    const lineOf = (at) => tree.getLineAndCharacterOfPosition(at).line + 1;
    const code = { words: [], lines: [], functions: [], faults: [], runs: [], made: [], used: {}, crowds: 0 };
    const runs = new Set();
    const use = (word) => (code.used[word] = Object.hasOwn(code.used, word) ? code.used[word] + 1 : 1);
    const starts = tree.getLineStarts();
    const plant = (kind, from, to, put, inside) => {
      const line = lineOf(from);
      if (lineOf(to) !== line) return;
      code.faults.push({ line, kind, start: from - starts[line - 1], end: to - starts[line - 1], new: put, inside });
    };
    const isFunction = (node) => ts.isFunctionLike(node) && node.body !== undefined;
    const nameOf = (node) => node.name?.getText(tree) ?? (node.parent && ts.isVariableDeclaration(node.parent) ? node.parent.name.getText(tree) : '');

    /** The words of this node, each counted once; returns how many there are and how many of them check something. */
    const walk = (node, inside, untouched) => {
      if (node.kind >= K.FirstJSDocNode && node.kind <= K.LastJSDocNode) return [0, 0];
      const kids = node.getChildren(tree);
      if (kids.length === 0) {
        const word = node.getText(tree);
        if (!word.trim()) return [0, 0];
        code.words.push(word);
        code.lines.push(lineOf(node.getStart(tree)));
        if (ts.isIdentifier(node) || ts.isPrivateIdentifier?.(node) || node.kind === K.JsxText) use(word.trim());
        else if (/^['"`}]/.test(word)) for (const one of word.match(/[A-Za-z_][\w-]*/g) ?? []) use(one);
        if (!untouched) faultsOf(node, inside);
        return [1, word === 'expect' && ts.isIdentifier(node) ? 1 : 0];
      }
      let own = inside;
      let off = untouched;
      if (isFunction(node)) {
        own = nameOf(node) || inside;
        off ||= UNTOUCHED.test(node.getText(tree));
      }
      if (ts.isStatement(node) && !ts.isBlock(node) && !ts.isTypeAliasDeclaration(node) && !ts.isInterfaceDeclaration(node) && !ts.isImportDeclaration(node)) runs.add(lineOf(node.getStart(tree)));
      if (!off) faultsOf(node, own);
      let words = 0;
      let checks = 0;
      for (const kid of kids) {
        const [w, c] = walk(kid, own, off);
        words += w;
        checks += c;
      }
      if (isFunction(node)) code.functions.push([own, lineOf(node.getStart(tree)), words]);
      if (ts.isCallExpression(node) && /^(test|it)\b/.test(node.expression.getText(tree)) && ts.isExpressionStatement(node.parent)) code.crowds += Math.max(0, checks - crowded);
      return [words, checks];
    };

    const faultsOf = (node, inside) => {
      if (ts.isTypeNode(node)) return;
      if (ts.isBinaryExpression(node)) {
        const sign = node.operatorToken.getText(tree);
        const [from, to] = [node.operatorToken.getStart(tree), node.operatorToken.getEnd()];
        if (TURNED[sign]) plant('a comparison turned round', from, to, TURNED[sign], inside);
        // `a && b || c` would need brackets to stay the same sum, so only a pair on its own is changed.
        const alone = ![node.parent, node.left, node.right].some((n) => ts.isBinaryExpression(n) && [K.AmpersandAmpersandToken, K.BarBarToken, K.QuestionQuestionToken].includes(n.operatorToken.kind));
        if (alone && sign === '&&') plant('and for or', from, to, '||', inside);
        if (alone && sign === '||') plant('and for or', from, to, '&&', inside);
      } else if (ts.isNumericLiteral(node) && node.parent.name !== node) {
        plant('a number off by one', node.getStart(tree), node.getEnd(), `(${node.getText(tree)} + 1)`, inside);
      } else if ((ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) && / /.test(node.getText(tree)) && node.parent.name?.getText(tree) !== 'className') {
        plant('a text left out', node.getStart(tree), node.getEnd(), "''", inside); // words for a person
      } else if (ts.isJsxText(node) && / /.test(node.getText(tree).trim())) {
        plant('a text left out', node.getStart(tree), node.getStart(tree) + node.getText(tree).trimEnd().length, "{''}", inside);
      } else if (node.kind === K.RegularExpressionLiteral) {
        for (const one of node.getText(tree).matchAll(ONE_OF)) {
          const from = node.getStart(tree) + one.index;
          plant('one of several words left out', from, from + one[0].length, '', inside);
        }
      } else if (ts.isIfStatement(node)) {
        plant('a branch left out', node.expression.getStart(tree), node.expression.getEnd(), 'false', inside);
      } else if (ts.isConditionalExpression(node)) {
        plant('a branch left out', node.condition.getStart(tree), node.condition.getEnd(), 'false', inside);
      } else if (ts.isReturnStatement(node) && node.expression && !ts.isLiteralExpression(node.expression)) {
        plant('an answer left out', node.expression.getStart(tree), node.expression.getEnd(), 'undefined', inside);
      } else if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && inside) {
        plant('a step left out', node.expression.getStart(tree), node.expression.getEnd(), 'void 0', inside);
      }
    };

    walk(tree, '', false);
    for (const node of tree.statements) {
      if (!node.modifiers?.some((m) => m.kind === K.ExportKeyword) || node.modifiers.some((m) => m.kind === K.DefaultKeyword)) continue;
      const line = lineOf(node.getStart(tree));
      if (ts.isVariableStatement(node)) for (const one of node.declarationList.declarations) code.made.push([one.name.getText(tree), line]);
      else if (node.name) code.made.push([node.name.getText(tree), line]);
    }
    code.runs = [...runs];
    out[name] = code;
  }
  return out;
}

process.stdout.write(JSON.stringify(read(JSON.parse(fs.readFileSync(0, 'utf8')))));
