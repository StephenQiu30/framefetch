import { Search, SquarePlus } from 'lucide-react';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

export function WorkspaceNav() {
  return (
    <TabsList
      aria-label="工作台导航"
      variant="line"
      className="gap-3 p-0 group-data-horizontal/tabs:h-14 max-sm:w-full max-sm:group-data-horizontal/tabs:h-12"
    >
      <TabsTrigger value="create" className="gap-2 px-3">
        <SquarePlus />
        新建下载
      </TabsTrigger>
      <TabsTrigger value="lookup" className="gap-2 px-3">
        <Search />
        查询任务
      </TabsTrigger>
    </TabsList>
  );
}
