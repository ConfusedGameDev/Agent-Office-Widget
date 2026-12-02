import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endsWithQuestion } from './question.ts';

test('question detection', () => {
  const yes = [
    'Which one?',
    'Should I push to `main`?',
    'Want me to continue?\n',
    '**Which namespace?**',
    'Do you want A or B? Let me know.',
  ];
  const no = [
    '',
    'Done.',
    'All tests pass. Is that surprising? No, it is expected after the fix.',
    'Fixed the `?` handling in the parser.',
    'Here is the query:\n```sql\nselect ?\n```',
  ];
  for (const m of yes) assert.equal(endsWithQuestion(m), true, m);
  for (const m of no) assert.equal(endsWithQuestion(m), false, m);
});
