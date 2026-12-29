import { CheckIcon, ClockIcon } from '@phosphor-icons/react';
import { ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Spinner } from '@/components/ui/spinner';
import { useT } from '@/lib/i18n/i18n-provider';
import { DownloadStatusCode, downloadStages } from './download-state-model';

export function DownloadExecutionSummary({
  job,
}: {
  job: API.DownloadResponse;
}) {
  const t = useT();
  const current = job.stage ? downloadStages.indexOf(job.stage) : -1;
  return (
    <section
      aria-labelledby="download-stages-title"
      className="@container flex flex-col gap-3"
    >
      <ItemTitle>
        <h3 id="download-stages-title">{t('download.stages')}</h3>
      </ItemTitle>
      <ol className="grid grid-cols-3 gap-x-3 gap-y-4 @sm:grid-cols-5">
        {downloadStages.map((stage, index) => {
          const done =
            job.status === DownloadStatusCode.Succeeded ||
            (current >= 0 && index < current);
          const isCurrent = index === current;
          return (
            <li
              key={stage}
              className="flex min-w-0 flex-col items-start gap-1"
              aria-current={isCurrent ? 'step' : undefined}
            >
              <ItemMedia variant="icon">
                {done ? (
                  <CheckIcon aria-hidden />
                ) : isCurrent && job.status === DownloadStatusCode.Running ? (
                  <Spinner aria-hidden />
                ) : (
                  <ClockIcon aria-hidden />
                )}
              </ItemMedia>
              <ItemTitle className="line-clamp-none">
                {t(`download.${stage}`)}
              </ItemTitle>
              <ItemDescription>
                {t(
                  done
                    ? 'download.done'
                    : isCurrent
                      ? 'download.current'
                      : 'download.waiting',
                )}
              </ItemDescription>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
