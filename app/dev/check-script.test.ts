import { faultsOfPackages, filesIn, namesInScript, withoutMap } from './check-script';

const RIGHT = ['__prelude__', '/index.web.tsx', '/src/features/desktop/ui.tsx', ...['chess.js/chess.js', 'marked/marked.js', 'react/index.js', 'react-dom/client.js', 'scheduler/index.js', '@babel/runtime/helpers/x.js'].map((path) => `/node_modules/${path}`)];

test('a browser is given the packages of the workspace, and what they and Expo bring', () => {
  expect(faultsOfPackages(RIGHT)).toEqual([]);
  // A package can lie within another one, or in a store of all of them.
  expect(faultsOfPackages([...RIGHT, '/node_modules/react-dom/node_modules/scheduler/index.js', '/node_modules/.pnpm/react@19.0.0/node_modules/react/index.js'])).toEqual([]);
});

test('a package of the phone app is found, by its whole name', () => {
  const phone = ['/node_modules/react-native-web/dist/View.js', '/node_modules/react-native-web/dist/Text.js', '/node_modules/expo/node_modules/@expo/ui/index.js'];
  expect(faultsOfPackages([...RIGHT, ...phone])).toEqual([
    'The script has react-native-web in it, which is not for a browser: /node_modules/react-native-web/dist/View.js and 1 more.',
    'The script has @expo/ui in it, which is not for a browser: /node_modules/expo/node_modules/@expo/ui/index.js.',
  ]);
});

test('a map that says nothing is no proof', () => {
  expect(faultsOfPackages([])).toHaveLength(4);
  expect(faultsOfPackages(RIGHT.filter((file) => !file.includes('marked')))).toEqual([expect.stringContaining('The script has no marked in it.')]);
});

test('the files are those of every part of the map', () => {
  expect(filesIn({ version: 3, sources: ['/a.js'] })).toEqual(['/a.js']);
  expect(filesIn({ version: 3, sections: [{ map: { sources: ['/a.js'] } }, { map: { sections: [{ map: { sources: ['/b.js'] } }] } }] })).toEqual(['/a.js', '/b.js']);
});

test('without its map the script ends where it ended before', () => {
  expect(withoutMap('run("//# sourceMappingURL=no");\n//# sourceMappingURL=/a.js.map\n//# debugId=1')).toBe('run("//# sourceMappingURL=no");');
  expect(() => withoutMap('run();')).toThrow('source map');
});

test('a script gives a name of the styles a value, or asks for it', () => {
  const { gives, asks } = namesInScript(`
    jsx("div",{style:{"--cell":a+"px",width:"calc("+b+"px + var(--gap))"}});
    node.style.setProperty("--more",c);
    ms(node,slow?"--slide":"--fly");style.getPropertyValue("--safe");
    node.style.height=\`calc(\${d}px + var(--tall))\`;
    color(\`--deep-\${grade}\`);log("--",'-->',/--no/)/* "--gone" */`);
  expect(gives).toEqual(['--cell', '--more']);
  expect(asks.sort()).toEqual(['--fly', '--gap', '--safe', '--slide', '--tall']);
});
