import type { Messages } from '@/i18n/en';
import styles from './legal.module.css';

interface LegalDoc {
  title: string;
  intro: string;
  sections: Record<string, { heading: string; body: string }>;
}

/** Renders one draft legal document: a clear draft banner, then headed sections (paragraphs and "- " lists). */
export function LegalPage({ t, doc }: { t: Messages['legal']; doc: LegalDoc }) {
  return (
    <div className="page">
      <article className={styles.article}>
        <p className={styles.badge}>{t.draftBadge}</p>
        <h1 className="title">{doc.title}</h1>
        <p className={styles.intro}>{doc.intro}</p>
        <p className="small muted">
          {t.updatedLabel}: {t.updatedValue}
        </p>
        <div className={styles.draftNotice} role="note">
          <p>{t.draftNotice}</p>
        </div>
        {Object.values(doc.sections).map((section) => (
          <section key={section.heading} className={styles.section} aria-label={section.heading}>
            <h2 className="heading">{section.heading}</h2>
            <Body text={section.body} />
          </section>
        ))}
      </article>
    </div>
  );
}

/** Plain-text body: blank lines separate paragraphs; consecutive "- " lines become a list. */
function Body({ text }: { text: string }) {
  const blocks: Array<{ kind: 'p'; text: string } | { kind: 'ul'; items: string[] }> = [];
  for (const paragraph of text.split('\n\n')) {
    const lines = paragraph.split('\n');
    let list: string[] = [];
    const flush = () => {
      if (list.length) blocks.push({ kind: 'ul', items: list });
      list = [];
    };
    for (const line of lines) {
      if (line.startsWith('- ')) list.push(line.slice(2));
      else {
        flush();
        if (line.trim()) blocks.push({ kind: 'p', text: line });
      }
    }
    flush();
  }
  return (
    <>
      {blocks.map((block, i) =>
        block.kind === 'p' ? (
          <p key={i}>{block.text}</p>
        ) : (
          <ul key={i} className={styles.list}>
            {block.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ),
      )}
    </>
  );
}
