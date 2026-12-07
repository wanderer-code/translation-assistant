import DiffMatchPatch from 'diff-match-patch';

export function persianDiff(before: string, after: string) {
  const tokenizer = /[\p{L}\p{M}\p{N}\u200c\u200d]+|\s+|[^\p{L}\p{M}\p{N}\u200c\u200d\s]/gu;
  const dictionary = new Map<string, string>();
  const reverse = new Map<string, string>();
  const encode = (text: string) => Array.from(text.matchAll(tokenizer), ([word]) => {
    let code = dictionary.get(word);
    if (!code) {
      const index = dictionary.size + 1;
      if (index >= 0xf7ff) throw new RangeError('Too many distinct tokens');
      code = String.fromCharCode(index >= 0xd800 ? index + 0x800 : index);
      dictionary.set(word, code);
      reverse.set(code, word);
    }
    return code;
  }).join('');
  const diff = new DiffMatchPatch();
  try {
    const changes = diff.diff_main(encode(before), encode(after), false);
    diff.diff_cleanupSemantic(changes);
    return changes.map(([operation, tokens]) => ({ operation, text: Array.from(tokens, (code) => reverse.get(code)).join('') }));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return [{ operation: -1, text: before }, { operation: 1, text: after }];
  }
}
