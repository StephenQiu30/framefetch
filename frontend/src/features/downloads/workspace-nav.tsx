import { Search, SquarePlus, Upload } from 'lucide-react';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

export function WorkspaceNav({
  allowImport = false,
}: {
  allowImport?: boolean;
}) {
  return (
    <TabsList
      aria-label="工作台导航"
      variant="line"
      data-import={allowImport}
      className="gap-1 p-0 group-data-horizontal/tabs:h-14 max-md:w-full max-md:justify-start max-md:gap-1 max-md:group-data-horizontal/tabs:h-11 max-[500px]:data-[import=true]:[&_svg]:hidden"
    >
      <TabsTrigger
        value="create"
        className="gap-1.5 rounded-none px-3 text-sm after:hidden data-active:font-semibold max-md:min-h-11 max-md:px-2.5"
      >
        <SquarePlus data-icon="inline-start" className="max-[360px]:hidden" />
        新建下载
      </TabsTrigger>
      <TabsTrigger
        value="lookup"
        className="gap-1.5 rounded-none px-3 text-sm after:hidden data-active:font-semibold max-md:min-h-11 max-md:px-2.5"
      >
        <Search data-icon="inline-start" className="max-[360px]:hidden" />
        查询任务
      </TabsTrigger>
      {allowImport && (
        <TabsTrigger
          value="import"
          className="gap-1.5 rounded-none px-3 text-sm after:hidden data-active:font-semibold max-md:min-h-11 max-md:px-2.5"
        >
          <Upload data-icon="inline-start" />
          导入视频
        </TabsTrigger>
      )}
    </TabsList>
  );
}
