import type { Rule } from 'eslint';

const maximum = 600;

export const maxFileLines: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: { description: `Limit scripts and stylesheets to ${maximum} lines` },
    messages: { exceeded: `File has {{count}} lines. The maximum is ${maximum}.` },
    schema: [],
  },
  create(context) {
    const { lines } = context.sourceCode;
    const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;
    const reportLength = () => {
      if (count > maximum) {
        context.report({
          loc: { line: maximum + 1, column: 1 },
          messageId: 'exceeded',
          data: { count: String(count) },
        });
      }
    };
    return { Program: reportLength, StyleSheet: reportLength };
  },
};
