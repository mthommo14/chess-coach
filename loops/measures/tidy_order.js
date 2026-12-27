// Runs files of tests in the order in which they are named, for `tidy_jest.js`: those first that are the closest to a
// planted fault. Jest would begin with the largest, which take the longest and are seldom needed.
const path = require('node:path');

module.exports = class {
  constructor({ globalConfig }) {
    this.named = globalConfig.nonFlagArgs.map((file) => path.resolve(file));
  }
  sort(tests) {
    return [...tests].sort((a, b) => this.named.indexOf(a.path) - this.named.indexOf(b.path));
  }
  cacheResults() {}
};
