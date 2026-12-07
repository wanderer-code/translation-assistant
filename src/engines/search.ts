function normalize(text: string, persian: boolean) {
  let value = '';
  const offsets: { from: number; to: number }[] = [];
  let from = 0;
  for (const character of text) {
    const to = from + character.length;
    let token = character.normalize('NFKC').toLowerCase();
    if (persian) token = token.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c\u0640\p{M}]/gu, '');
    value += token;
    for (let index = 0; index < token.length; index++) offsets.push({ from, to });
    from = to;
  }
  return { value, offsets };
}

export const normalizeText = (text: string, persian: boolean) => normalize(text, persian).value;

export function findText(text: string, query: string, persian: boolean) {
  const { value, offsets } = normalize(text, persian);
  const needle = normalize(query.trim(), persian).value;
  const matches: { from: number; to: number }[] = [];
  if (!needle) return matches;
  for (let index = value.indexOf(needle); index >= 0; index = value.indexOf(needle, index + needle.length)) {
    const from = offsets[index].from;
    const end = offsets[index + needle.length - 1].to;
    const trailingMarks = persian ? text.slice(end).match(/^\p{M}+/u)?.[0].length ?? 0 : 0;
    const to = end + trailingMarks;
    if (matches.at(-1)?.to !== to || matches.at(-1)?.from !== from) matches.push({ from, to });
  }
  return matches;
}
