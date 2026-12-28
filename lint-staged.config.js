export default {
  '*': [
    'node --max-old-space-size=8192 node_modules/eslint/bin/eslint.js --fix --max-warnings 0 --no-warn-ignored',
    'prettier --write --ignore-unknown',
  ],
};
