import { Search, SquarePlus } from 'lucide-react';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

export function WorkspaceNav() {
  return (
    <TabsList
      aria-label="工作台导航"
      variant="line"
      className="gap-3 p-0 group-data-horizontal/tabs:h-14 max-sm:group-data-horizontal/tabs:h-12 max-sm:gap-1"
    >
      <TabsTrigger value="create" className="gap-2 px-3 max-sm:px-1.5">
        <SquarePlus data-icon="inline-start" className="max-[360px]:hidden" />
        新建下载
      </TabsTrigger>
      <TabsTrigger value="lookup" className="gap-2 px-3 max-sm:px-1.5">
        <Search data-icon="inline-start" className="max-[360px]:hidden" />
        查询任务
      </TabsTrigger>
    </TabsList>
  );
}
