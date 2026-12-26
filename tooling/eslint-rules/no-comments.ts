import { CSSSourceCode } from '@eslint/css';
import type { Rule } from 'eslint';

export const noComments: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow every comment' },
    messages: { forbidden: 'Comments are not allowed. Express the intent in code.' },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    const comments =
      sourceCode instanceof CSSSourceCode
        ? (sourceCode.comments ?? [])
        : sourceCode.getAllComments();
    const reportComments = () => {
      for (const { loc } of comments) {
        if (loc) {
          context.report({ loc, messageId: 'forbidden' });
        }
      }
    };
    return { Program: reportComments, StyleSheet: reportComments };
  },
};
