import { CheckCircle, Key } from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type AiServiceSelectorProps = {
  busy: boolean;
  items: API.AiProviderProfileResponse[];
  selectedEngine: API.AiProviderEngine;
  onActivate: (service: API.AiProviderProfileResponse) => void;
  onSelect: (service: API.AiProviderProfileResponse) => void;
};

export function AiServiceSelector({
  busy,
  items,
  selectedEngine,
  onActivate,
  onSelect,
}: AiServiceSelectorProps) {
  return (
    <section
      aria-label="官方 AI 服务选择"
      className="grid gap-3 md:grid-cols-3"
    >
      {items.map((item) => {
        const selected = item.engine === selectedEngine;
        return (
          <Card key={item.engine} className="justify-between">
            <CardHeader>
              <CardTitle>
                <Button
                  variant={selected ? 'secondary' : 'outline'}
                  aria-pressed={selected}
                  onClick={() => onSelect(item)}
                  type="button"
                  className="w-full justify-start"
                >
                  {item.display_name}
                </Button>
              </CardTitle>
              <CardDescription className="flex flex-col gap-2 pt-2">
                <span className="break-all">{item.model}</span>
                <span>
                  {item.supports_vision
                    ? '支持视频与文档 Skill'
                    : '仅支持文本与剧本 Skill'}
                </span>
                {item.is_active ? (
                  <Badge>
                    <CheckCircle aria-hidden weight="fill" />
                    当前启用
                  </Badge>
                ) : item.credential_configured ? (
                  <Badge variant="secondary">
                    <Key aria-hidden />
                    已配置密钥
                  </Badge>
                ) : (
                  <Badge variant="outline">未配置</Badge>
                )}
              </CardDescription>
            </CardHeader>
            {item.credential_configured && !item.is_active ? (
              <CardFooter>
                <Button
                  disabled={busy}
                  onClick={() => onActivate(item)}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  设为当前启用
                </Button>
              </CardFooter>
            ) : null}
          </Card>
        );
      })}
    </section>
  );
}
