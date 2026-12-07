import { useState } from 'react';
import type { SentenceEnrichment, SentenceNode, SuggestionTone } from '@/types/schema';

const toneLabels: Record<SuggestionTone, string> = {
  faithful: 'وفادارِ دقیق به ساختار مبدأ', fluent_literary: 'وفادارِ روان و خوش‌آهنگ', concise: 'ساده‌نویسیِ شفاف و بی‌تکلف',
  technical: 'آکادمیک و کتاب درسی', idiomatic: 'بومی‌سازیِ فرهنگی و بازآفرینی آزاد',
  precision_faithful: 'وفادارِ دقیق به ساختار مبدأ', academic_formal: 'آکادمیک و کتاب درسی', smooth_faithful: 'وفادارِ روان و خوش‌آهنگ',
  engaging_lecture: 'کرسیِ درسِ زنده و دلنشین', refined_nonfiction: 'نثرِ علمیِ خوش‌خوان و پالوده', pedagogical_clarity: 'شفافِ آموزشی و خوش‌ساخت',
  modern_popular_science: 'علمی-ترویجی مدرن', intellectual_essayist: 'جستارنویسیِ هوشمند و ظریف', plain_language: 'ساده‌نویسیِ شفاف و بی‌تکلف',
  journalistic_analytical: 'روزنامه‌نگاری و تحلیلی', warm_conversational: 'محاوره‌ایِ مؤدبانه و صمیمی', cultural_transcreation: 'بومی‌سازیِ فرهنگی و بازآفرینی آزاد',
};

export function SuggestionsInspector({ sentence, suggestions, targets, blocked, apply, error, importSuggestions }: {
  sentence?: SentenceNode; suggestions?: SentenceEnrichment; targets: SentenceNode[]; blocked: boolean; error: string;
  apply: (translation: string, targetId?: string) => Promise<boolean>;
  importSuggestions: () => void;
}) {
  const [chosen, setChosen] = useState('');
  const [feedback, setFeedback] = useState('');
  const targetId = targets.length === 1 ? targets[0].id : chosen;
  return <section className="phase3-panel" aria-label="Translation suggestions">
    {!sentence ? <p>Select an English sentence to see its suggestions.</p> : <blockquote lang="en" dir="ltr">{sentence.text}</blockquote>}
    {error ? <p role="alert">{error}</p> : sentence && !suggestions && <p>No suggestions for this sentence. <button className="text-button" onClick={importSuggestions}>Import suggestions</button></p>}
    {suggestions && <>
      {suggestions.note && <p className="suggestion-note" dir="rtl" lang="fa">{suggestions.note}</p>}
      {targets.length === 1 && <div className="suggestion-target"><span>Persian sentence to replace</span><p lang="fa" dir="rtl" className="fa-copy">{targets[0].text}</p></div>}
      {!targets.length && <p>Apply a suggestion by inserting it as a new Persian sentence.</p>}
      {targets.length > 1 && <label>Persian sentence <select className="editorial-input" value={chosen} onChange={(event) => setChosen(event.target.value)}>
        <option value="">Choose an aligned sentence</option>
        {targets.map(({ id, text }) => <option dir="rtl" key={id} value={id}>{text}</option>)}
      </select></label>}
      <ul className="editorial-items">{suggestions.alternatives.map(({ tone, translation, note }, index) => <li key={`${tone}:${index}`}>
        <div className="suggestion-copy" dir="rtl" lang="fa">
          <strong>{toneLabels[tone]}</strong>
          <p className="fa-copy suggestion-translation">{translation}</p>
          {note && <p className="suggestion-translation-note">{note}</p>}
        </div>
        <div className="editorial-bar"><button className="text-button" onClick={async () => {
          try { await navigator.clipboard.writeText(translation); setFeedback('Copied.'); }
          catch { setFeedback('Clipboard unavailable. Select and copy the suggestion manually.'); }
        }}>Copy</button><button className="button" disabled={blocked || (targets.length > 1 && !targetId)} onClick={async () => {
          if (await apply(translation, targetId || undefined)) setFeedback('Suggestion applied.');
        }}>{targets.length ? 'Replace Sentence' : 'Insert Sentence'}</button></div>
      </li>)}</ul>
      <p role="status">{feedback}</p>
    </>}
  </section>;
}
