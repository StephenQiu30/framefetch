'use client';

import {
  ArrowClockwiseIcon,
  FunnelX,
  MagnifyingGlassIcon,
  ShieldCheckIcon,
} from '@phosphor-icons/react';
import { type KeyboardEvent, useMemo, useRef, useState } from 'react';
import { FeedbackNotice } from '@/components/layout/feedback-notice';
import { PageEmptyNotice } from '@/components/layout/page-empty-notice';
import { PageErrorNotice } from '@/components/layout/page-error-notice';
import {
  DEFAULT_PAGE_SIZE,
  PagePagination,
} from '@/components/layout/page-pagination';
import { ToolHeader } from '@/components/layout/tool-header';
import { isDownloadEnabled } from '@/components/providers/provider-availability';
import { ProviderStatusItem } from '@/components/providers/provider-status-item';
import { useProviderStatuses } from '@/components/providers/use-provider-statuses';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCaption,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

type StatusFilter = 'all' | 'enabled' | 'disabled';
const STATUS_FILTERS: StatusFilter[] = ['all', 'enabled', 'disabled'];
const EMPTY_PROVIDERS: API.ProviderListResponse['items'][number][] = [];

export function ProviderStatusView() {
  const state = useProviderStatuses();
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const providers = state.data?.items ?? EMPTY_PROVIDERS;
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      providers.filter(
        (item) =>
          matchesFilter(item, filter) &&
          (!needle ||
            [
              item.display_name,
              item.key,
              ...item.hosts,
              ...item.host_suffixes,
            ].some((value) => value.toLowerCase().includes(needle))),
      ),
    [filter, providers, needle],
  );

  function reset() {
    setQuery('');
    setFilter('all');
    setPage(1);
    input.current?.focus();
  }

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visibleProviders = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  return (
    <div className="tool-page flex flex-col gap-6">
      <ToolHeader
        action={
          <Button
            aria-label={state.refreshing ? '正在刷新平台状态' : '刷新状态'}
            disabled={state.refreshing}
            onClick={state.retry}
            size="sm"
            variant="outline"
          >
            {state.refreshing ? (
              <Spinner aria-hidden data-icon="inline-start" />
            ) : (
              <ArrowClockwiseIcon aria-hidden data-icon="inline-start" />
            )}
            {state.refreshing ? '刷新中…' : '刷新'}
          </Button>
        }
        title="平台状态"
        titleId="provider-status-title"
      />

      <div className="flex flex-col gap-5">
        {state.loading && !state.data ? (
          <StatusMessage label="正在加载平台状态" />
        ) : null}
        {state.error && !state.data ? (
          <PageErrorNotice
            message="我们暂时无法读取最新的平台状态，请稍后再试。"
            onRetry={state.retry}
            retryLabel="重新加载"
            title="平台状态暂时不可用"
          />
        ) : null}
        {state.error && state.data ? (
          <FeedbackNotice
            description={state.error}
            onRetry={state.retry}
            presentation="toast"
            title="平台状态刷新失败"
            tone="error"
          />
        ) : null}
        {state.data ? (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <InputGroup className="sm:max-w-sm">
                <InputGroupInput
                  aria-label="搜索平台"
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="搜索平台名称或域名"
                  ref={input}
                  type="search"
                  value={query}
                />
                <InputGroupAddon>
                  <MagnifyingGlassIcon aria-hidden />
                </InputGroupAddon>
              </InputGroup>
              <ToggleGroup
                aria-label="筛选平台状态"
                className="flex w-auto flex-wrap items-center gap-1"
                onKeyDownCapture={(event) => {
                  const nextFilter = nextStatusFilter(event);
                  if (nextFilter) {
                    setFilter(nextFilter);
                    setPage(1);
                  }
                }}
                onValueChange={(value) => {
                  if (!value) return;
                  setFilter(value as StatusFilter);
                  setPage(1);
                }}
                type="single"
                value={filter}
              >
                <ToggleGroupItem data-filter="all" value="all">
                  全部
                </ToggleGroupItem>
                <ToggleGroupItem data-filter="enabled" value="enabled">
                  已接入
                </ToggleGroupItem>
                <ToggleGroupItem data-filter="disabled" value="disabled">
                  未开放
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            {visibleProviders.length > 0 ? (
              <div className="flex min-w-0 flex-col gap-4">
                <Table>
                  <TableCaption className="sr-only">平台能力状态</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="whitespace-normal lg:w-1/5">
                        平台
                      </TableHead>
                      <TableHead className="hidden whitespace-normal lg:table-cell">
                        接入与身份
                      </TableHead>
                      <TableHead className="hidden whitespace-normal lg:table-cell lg:w-1/4">
                        能力
                      </TableHead>
                      <TableHead className="hidden whitespace-normal lg:table-cell">
                        说明
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleProviders.map((provider) => (
                      <ProviderStatusItem
                        key={provider.key}
                        provider={provider}
                      />
                    ))}
                  </TableBody>
                </Table>
                <footer className="flex justify-end">
                  <PagePagination
                    ariaLabel="平台状态分页"
                    className="w-auto justify-end"
                    onPageChange={setPage}
                    onPageSizeChange={(size) => {
                      setPageSize(size);
                      setPage(1);
                    }}
                    page={currentPage}
                    pageSize={pageSize}
                    pages={pages}
                  />
                </footer>
              </div>
            ) : (
              <Card className="p-6">
                <PageEmptyNotice
                  action={
                    providers.length ? (
                      <Button onClick={reset} size="sm" variant="secondary">
                        清除筛选
                      </Button>
                    ) : undefined
                  }
                  description={
                    providers.length
                      ? '试试其他平台名称或域名，也可以清除当前筛选。'
                      : '平台列表暂时为空，请稍后刷新。'
                  }
                  icon={<FunnelX aria-hidden />}
                  title="没有匹配的平台"
                />
              </Card>
            )}
          </>
        ) : null}

        <Card size="sm">
          <CardContent className="flex items-start gap-3">
            <ShieldCheckIcon
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-brand"
            />
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-medium text-foreground">
                平台身份来自你的 Chrome
              </p>
              <p className="text-xs text-muted-foreground">
                公开内容无需登录。Chrome 扩展提供登录态，不扩大下载权限。
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function matchesFilter(
  provider: API.ProviderListResponse['items'][number],
  filter: StatusFilter,
) {
  if (filter === 'enabled') return isDownloadEnabled(provider);
  if (filter === 'disabled') return !isDownloadEnabled(provider);
  return true;
}

function nextStatusFilter(
  event: KeyboardEvent<HTMLDivElement>,
): StatusFilter | null {
  const direction =
    event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : 0;
  const target = event.target;
  if (
    direction === 0 ||
    !(target instanceof HTMLButtonElement) ||
    target.getAttribute('role') !== 'radio'
  ) {
    return null;
  }

  const currentIndex = STATUS_FILTERS.indexOf(
    target.dataset.filter as StatusFilter,
  );
  if (currentIndex < 0) {
    return null;
  }
  const nextIndex =
    (currentIndex + direction + STATUS_FILTERS.length) % STATUS_FILTERS.length;
  return STATUS_FILTERS[nextIndex];
}

function StatusMessage({ label }: { label: string }) {
  return (
    <Card className="p-4">
      <div
        aria-label={label}
        className="flex items-center gap-3 text-sm text-muted-foreground"
        role="status"
      >
        <Spinner aria-hidden />
        <span>{label}</span>
      </div>
    </Card>
  );
}
