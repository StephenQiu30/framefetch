'use client';

import { useState } from 'react';
import { publicQuestions } from '@/components/intake/public-home-content';
import { JsonLd } from '@/components/seo/json-ld';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { absoluteUrl } from '@/lib/site';

export function PublicHomeFaq() {
  const locale = useLocale();
  const t = useT();
  const questions = publicQuestions(locale);
  const [open, setOpen] = useState(() => questions.map((item) => item.id));
  const expanded = open.length === questions.length;
  const en = locale === 'en-US';

  return (
    <section
      aria-labelledby="questions-title"
      className="flex flex-col gap-4 scroll-mt-4"
      id="questions"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          className="text-xl font-semibold tracking-tight sm:text-2xl"
          id="questions-title"
        >
          {t('home.faqTitle')}
        </h2>
        <Button
          variant="ghost"
          onClick={() =>
            setOpen(expanded ? [] : questions.map((item) => item.id))
          }
        >
          {en
            ? expanded
              ? 'Collapse all'
              : 'Expand all'
            : expanded
              ? '全部收起'
              : '全部展开'}
        </Button>
      </div>
      <Accordion type="multiple" value={open} onValueChange={setOpen}>
        {questions.map(({ id, question, answer }) => (
          <AccordionItem id={id} key={id} value={id}>
            <AccordionTrigger>{question}</AccordionTrigger>
            <AccordionContent>{answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          '@id': absoluteUrl('/guide/#questions'),
          mainEntity: questions.map(({ id, question, answer }) => ({
            '@type': 'Question',
            '@id': absoluteUrl(`/guide/#${id}`),
            name: question,
            acceptedAnswer: { '@type': 'Answer', text: answer },
          })),
        }}
      />
    </section>
  );
}
